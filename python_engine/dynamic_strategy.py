import json
import multiprocessing as mp
import os
import textwrap
from dataclasses import dataclass
from typing import Optional

import pandas as pd

from signal_engine import rsi, ema, macd
# NOTE: retrieve_context is imported lazily inside generate_strategy_code()
# below, not here at module level. This module gets re-imported fresh in
# every sandboxed subprocess (macOS/Windows both use 'spawn'), so anything
# imported at the top of this file pays its full import cost on every single
# strategy evaluation — chromadb + the embedding model load is expensive
# enough that it was blowing past the sandbox timeout on its own, with the
# actual generated code never even getting a chance to run.

try:
    from openai import OpenAI
except ImportError:
    OpenAI = None


# Defense-in-depth only — NOT the primary safety boundary. A keyword blocklist
# can never be complete (e.g. pd.read_csv/read_html/read_pickle bypass all of
# these). The real boundary is: (1) no raw `pd` module in the sandbox, only
# the `df` instance and three indicator helpers, and (2) execution happens in
# an isolated subprocess that gets killed on timeout, not interrupted in-place.
import re
import threading

FORBIDDEN_KEYWORDS = [
    "import", "__", "os.", "sys.", "subprocess",
    "socket", "requests", "urllib", "compile", "globals", "locals",
    "getattr", "setattr", "delattr", "vars(", "file(", "pd.", "pandas.",
]

# Checked as actual function calls (word boundary + optional space + "("),
# not bare substrings — a bare-substring match on "eval" false-positives on
# the ordinary English word "evaluation" showing up in a generated comment,
# exactly what happened with the order-block strategy.
FORBIDDEN_CALLS = ["exec", "eval", "open", "input"]


class UnsafeCodeError(Exception):
    pass


def _check_code_safety(code):
    lowered = code.lower()
    for kw in FORBIDDEN_KEYWORDS:
        if kw in lowered:
            raise UnsafeCodeError(f"Generated code contains forbidden pattern: '{kw}'")
    for fn in FORBIDDEN_CALLS:
        if re.search(rf"\b{fn}\s*\(", lowered):
            raise UnsafeCodeError(f"Generated code contains forbidden call: '{fn}('")


class TimeoutError_(Exception):
    pass


_SAFE_BUILTINS = {
    "len": len, "range": range, "abs": abs, "min": min, "max": max,
    "float": float, "int": int, "bool": bool, "str": str,
    "True": True, "False": False, "None": None,
    "enumerate": enumerate, "sum": sum, "sorted": sorted,
    "list": list, "tuple": tuple, "dict": dict, "zip": zip,
    "round": round, "all": all, "any": any,
}


def _sandbox_worker(code, df, conn):
    """
    Runs in an isolated child process. This is the real safety boundary, not
    the keyword filter above: if this hangs, allocates too much memory, or
    segfaults, the parent just kills the process — nothing in here can touch
    the parent's memory, filesystem, or network regardless of what the code
    tries, because it's a genuinely separate OS process, not just a
    restricted exec() in the same interpreter.
    """
    try:
        _check_code_safety(code)

        # Deliberately NOT exposing the `pd` module — only `df` (already a
        # DataFrame instance) and the three indicator helpers. Every real
        # strategy need is a method call on `df` itself (.rolling, .diff,
        # .iloc, boolean masks), so there's no legitimate reason to hand
        # over the whole pandas module and its file/network-capable readers.
        restricted_globals = {"__builtins__": dict(_SAFE_BUILTINS)}
        local_ns = {}

        exec(code, restricted_globals, local_ns)
        if "strategy" not in local_ns or not callable(local_ns["strategy"]):
            conn.send(("error", "Generated code must define a callable function named 'strategy'"))
            return

        result = local_ns["strategy"](df, rsi, ema, macd)
        conn.send(("ok", result))
    except Exception as e:
        conn.send(("error", f"{type(e).__name__}: {e}"))
    finally:
        conn.close()


def _execute_generated_strategy(code, df, timeout_seconds=8):
    _check_code_safety(code)  # fail fast in the parent before even spawning a process

    parent_conn, child_conn = mp.Pipe()
    proc = mp.Process(target=_sandbox_worker, args=(code, df, child_conn), daemon=True)
    proc.start()
    proc.join(timeout_seconds)

    if proc.is_alive():
        proc.terminate()
        proc.join(1)
        if proc.is_alive():
            proc.kill()
        raise TimeoutError_("Generated strategy code timed out")

    if not parent_conn.poll():
        raise RuntimeError("Sandbox process exited without returning a result (likely crashed)")

    status, payload = parent_conn.recv()
    if status == "error":
        raise ValueError(payload)

    if payload not in ("BUY", "SELL", "HOLD"):
        raise ValueError(f"Generated strategy returned invalid signal: {payload!r}")
    return payload


CODEGEN_SYSTEM_PROMPT = """You write Python trading strategy logic for a restricted sandbox.

Generate a single function:
    def strategy(df, rsi, ema, macd):
        ...
        return "BUY" or "SELL" or "HOLD"

RULES:
- `df` is a pandas DataFrame with columns: time, open, high, low, close, tick_volume
- `rsi(series, period)`, `ema(series, period)`, `macd(series, fast, slow, signal)` are
  already-provided helper functions — use them, don't redefine indicator math yourself
  unless the concept genuinely needs custom logic (e.g. pattern detection like FVG).
- The `pandas` module itself (`pd`) is NOT available — only `df` and the three helper
  functions. Do everything through methods on `df` directly, e.g. `df['close'].iloc[-1]`,
  `df['high'].rolling(3).max()`, `df['low'].diff()`, boolean indexing on `df` columns.
  Do not write `import pandas` or reference `pd.` anywhere.
- NO import statements. NO file/network access. NO use of exec/eval/open/__builtins__.
- Only use `df` methods, the three helper functions, and standard Python control flow
  (if/for/while with bounded loops — loops must iterate a fixed, bounded range).
- Return ONLY valid Python code defining the `strategy` function. No explanation text,
  no markdown code fences — just the raw function definition.
- If the described concept naturally has both a bullish and bearish version (e.g. Fair
  Value Gap, Order Block, breakout), your code MUST implement both the BUY case and the
  SELL case — not just one direction. Only return exclusively BUY/HOLD or exclusively
  SELL/HOLD if the user's description explicitly asked for one direction only.
- Always guard against insufficient data (e.g. `if len(df) < N: return "HOLD"`) before
  indexing, so the function never crashes on short data.
"""


# ---------------------------------------------------------------------------
# Order Block hardening
#
# Generated Order Block code kept failing the same way: it scanned the WHOLE
# price history and acted on any old zone the current candle happened to touch
# (no recency limit, no check that the zone was already used), so it fired
# trades off stale levels. Two defences:
#   1. a precise rule set (+ reference implementation) goes into the prompt, and
#   2. every generated Order Block strategy must pass behaviour fixtures before
#      it is accepted (one retry with feedback, then a clean failure).
# ---------------------------------------------------------------------------
import random

ORDER_BLOCK_RULES = """
ORDER BLOCK RULES (mandatory for this system; they add to the definition above):
1. Impulse candle: range >= 1.5 x ATR(14) measured on the previous bar, closing in the
   direction of the move (bullish: close > open, bearish: close < open).
2. Order block candle: the last OPPOSITE-colour candle before the impulse candle (look back
   at most 5 bars). The zone is that candle's [low, high].
3. Only impulse candles from the last 50 bars count, and the impulse must be BEFORE the
   last bar (the last bar is never the impulse). Never scan the whole history.
4. A zone is TAPPED (dead) if any candle after the impulse and before the last bar traded
   back into it (bullish zone: low <= zone_high, bearish zone: high >= zone_low). Ignore
   tapped zones completely.
5. Use only the MOST RECENT untapped zone of each direction.
6. BUY when the last bar taps the most recent untapped bullish zone: low <= zone_high AND
   close > zone_low (zone not broken) AND close > open. SELL mirrors this for bearish.
   If both fire, take the zone whose impulse is more recent. Otherwise return HOLD.

Reference implementation of exactly these rules. Keep this structure; only change
constants if the user explicitly asked for different ones:
"""

ORDER_BLOCK_REFERENCE_CODE = """def strategy(df, rsi, ema, macd):
    LOOKBACK = 50
    ATR_PERIOD = 14
    IMPULSE_MULT = 1.5
    MAX_OB_SEARCH = 5

    n = len(df)
    if n < LOOKBACK + ATR_PERIOD + 5:
        return "HOLD"

    o = df['open'].tolist()
    h = df['high'].tolist()
    l = df['low'].tolist()
    c = df['close'].tolist()
    last = n - 1

    tr = [h[0] - l[0]]
    for k in range(1, n):
        tr.append(max(h[k] - l[k], abs(h[k] - c[k - 1]), abs(l[k] - c[k - 1])))

    def atr_at(k):
        window = tr[max(0, k - ATR_PERIOD + 1):k + 1]
        return sum(window) / len(window)

    best_bull = None
    best_bear = None
    for i in range(last - 1, last - LOOKBACK - 1, -1):
        if best_bull is not None and best_bear is not None:
            break
        if i < ATR_PERIOD + 1:
            break
        if (h[i] - l[i]) < IMPULSE_MULT * atr_at(i - 1):
            continue
        bullish = c[i] > o[i]
        bearish = c[i] < o[i]
        if not bullish and not bearish:
            continue
        if bullish and best_bull is not None:
            continue
        if bearish and best_bear is not None:
            continue

        j = None
        for k in range(i - 1, max(i - MAX_OB_SEARCH, 0) - 1, -1):
            if (bullish and c[k] < o[k]) or (bearish and c[k] > o[k]):
                j = k
                break
        if j is None:
            continue

        zone_low = l[j]
        zone_high = h[j]
        tapped = False
        for m in range(i + 1, last):
            if bullish and l[m] <= zone_high:
                tapped = True
                break
            if bearish and h[m] >= zone_low:
                tapped = True
                break
        if tapped:
            continue

        if bullish:
            best_bull = (i, zone_low, zone_high)
        else:
            best_bear = (i, zone_low, zone_high)

    buy = False
    sell = False
    if best_bull is not None:
        buy = l[last] <= best_bull[2] and c[last] > best_bull[1] and c[last] > o[last]
    if best_bear is not None:
        sell = h[last] >= best_bear[1] and c[last] < best_bear[2] and c[last] < o[last]

    if buy and sell:
        return "BUY" if best_bull[0] >= best_bear[0] else "SELL"
    if buy:
        return "BUY"
    if sell:
        return "SELL"
    return "HOLD"
"""

_OB_REQUEST_RE = re.compile(r"order\s*-?\s*blocks?", re.IGNORECASE)


def _is_order_block_request(description):
    return bool(_OB_REQUEST_RE.search(description or ""))


def _ob_frame(bars):
    n = len(bars)
    return pd.DataFrame({
        "time": pd.date_range("2026-01-01", periods=n, freq="h"),
        "open": [b[0] for b in bars], "high": [b[1] for b in bars],
        "low": [b[2] for b in bars], "close": [b[3] for b in bars],
        "tick_volume": [100] * n,
    })


def _ob_mirror(df, mid=1.1020):
    out = df.copy()
    out["open"] = 2 * mid - df["open"]
    out["close"] = 2 * mid - df["close"]
    out["high"] = 2 * mid - df["low"]
    out["low"] = 2 * mid - df["high"]
    return out


def _ob_bullish_fixture(kind, n=300, seed=7):
    """Synthetic EURUSD-like bars. The bullish zone is [1.0995, 1.1003]."""
    rng = random.Random(seed)

    def noise(p):
        o = p + rng.uniform(-0.0001, 0.0001)
        c = o + rng.uniform(-0.00015, 0.00015)
        return (o, max(o, c) + rng.uniform(0.00005, 0.0002),
                min(o, c) - rng.uniform(0.00005, 0.0002), c)

    ob_index = {"fresh": n - 20, "tapped": n - 24, "old": 120, "impulse_last": n - 2}[kind]
    bars = [noise(1.1000) for _ in range(ob_index)]
    bars.append((1.1002, 1.1003, 1.0995, 1.0997))   # bearish order block candle
    bars.append((1.0998, 1.1041, 1.0997, 1.1040))   # strong bullish impulse
    if kind == "impulse_last":
        return _ob_frame(bars)

    bars += [noise(1.1040) for _ in range(4)]       # price holds up high
    if kind == "tapped":
        bars.append((1.1040, 1.1041, 1.1000, 1.1030))  # zone gets tapped here, once
        bars += [noise(1.1040) for _ in range(3)]
    steps = n - len(bars) - 1
    price = 1.1040
    delta = (1.1040 - 1.1011) / steps
    for _ in range(steps):                          # slow retrace that never reaches the zone
        bars.append((price, price + 0.00005, price - delta - 0.00005, price - delta))
        price -= delta
    bars.append((1.1011, 1.1014, 1.0999, 1.1013))   # last bar dips into the zone and closes up
    return _ob_frame(bars)


def _order_block_cases():
    cases = []
    for kind, expected_bull, why in [
        ("fresh", "BUY", "fresh untapped zone just tapped must signal"),
        ("tapped", "HOLD", "zone was already tapped earlier, so it is used up"),
        ("old", "HOLD", "zone is far older than the 50-bar window, so it is stale"),
        ("impulse_last", "HOLD", "the last bar is the impulse itself, there has been no retrace yet"),
    ]:
        bull = _ob_bullish_fixture(kind)
        cases.append((f"{kind} bullish", bull, expected_bull, why))
        expected_bear = "SELL" if expected_bull == "BUY" else "HOLD"
        cases.append((f"{kind} bearish", _ob_mirror(bull), expected_bear, why))
    return cases


def _sandbox_batch_worker(code, dfs, conn):
    try:
        _check_code_safety(code)
        restricted_globals = {"__builtins__": dict(_SAFE_BUILTINS)}
        local_ns = {}
        exec(code, restricted_globals, local_ns)
        fn = local_ns.get("strategy")
        if not callable(fn):
            conn.send(("error", "Generated code must define a callable function named 'strategy'"))
            return
        results = []
        for df in dfs:
            try:
                results.append(("ok", fn(df.copy(), rsi, ema, macd)))
            except Exception as e:
                results.append(("err", f"{type(e).__name__}: {e}"))
        conn.send(("ok", results))
    except Exception as e:
        conn.send(("error", f"{type(e).__name__}: {e}"))
    finally:
        conn.close()


def _execute_generated_strategy_batch(code, dfs, timeout_seconds=40):
    """Runs one generated strategy over several DataFrames in ONE sandbox process."""
    _check_code_safety(code)
    parent_conn, child_conn = mp.Pipe()
    proc = mp.Process(target=_sandbox_batch_worker, args=(code, dfs, child_conn), daemon=True)
    proc.start()
    proc.join(timeout_seconds)
    if proc.is_alive():
        proc.terminate()
        proc.join(1)
        if proc.is_alive():
            proc.kill()
        raise TimeoutError_("Generated strategy code timed out")
    if not parent_conn.poll():
        raise RuntimeError("Sandbox process exited without returning a result (likely crashed)")
    status, payload = parent_conn.recv()
    if status == "error":
        raise ValueError(payload)
    return payload


def check_order_block_behavior(code):
    """Returns a list of human-readable failures; an empty list means the code behaves."""
    cases = _order_block_cases()
    try:
        results = _execute_generated_strategy_batch(code, [c[1] for c in cases])
    except Exception as e:
        return [f"could not run the behaviour checks: {e}"]
    failures = []
    for (name, _df, expected, why), (status, payload) in zip(cases, results):
        if status != "ok":
            failures.append(f"{name}: crashed ({payload})")
        elif payload not in ("BUY", "SELL", "HOLD"):
            failures.append(f"{name}: returned invalid signal {payload!r}")
        elif payload != expected:
            failures.append(f"{name}: returned {payload}, expected {expected} ({why})")
    return failures


# Drawing data for the UI: what each synthetic scenario looks like, so a person can SEE what is being tested.
_OB_ZONE_BULLISH = (1.0995, 1.1003)  # low, high of the order block candle in _ob_bullish_fixture
_OB_MIRROR_MID = 1.1020              # the bearish scenarios are the bullish ones flipped around this price


def _scenario_chart(name, df):
    kind, direction = name.rsplit(" ", 1)
    n = len(df)
    ob = {"fresh": n - 20, "tapped": n - 24, "old": 120, "impulse_last": n - 2}[kind]
    zl, zh = _OB_ZONE_BULLISH
    if direction == "bearish":
        zl, zh = round(2 * _OB_MIRROR_MID - zh, 5), round(2 * _OB_MIRROR_MID - zl, 5)
    marks = [("ob", ob), ("impulse", ob + 1)]
    if kind == "tapped":
        marks.append(("earlier_tap", ob + 6))  # the one earlier candle that already used up the zone
    marks.append(("last", n - 1))
    start = max(0, ob - 8 if kind == "old" else n - 34)
    bars = [[round(float(r.open), 5), round(float(r.high), 5), round(float(r.low), 5), round(float(r.close), 5)]
            for r in df.iloc[start:].itertuples()]
    return {"kind": kind, "direction": direction, "mode": "line" if len(bars) > 60 else "candles",
            "bars": bars, "zone": {"low": zl, "high": zh, "from": ob - start},
            "marks": [{"kind": k, "i": i - start} for k, i in marks]}


def run_order_block_checks(code):
    """Like check_order_block_behavior, but returns EVERY scenario (pass or fail) so the UI can show them."""
    cases = _order_block_cases()
    try:
        results = _execute_generated_strategy_batch(code, [c[1] for c in cases])
    except Exception as e:
        return [{"name": n, "expected": exp, "got": None, "passed": False, "why": why, "error": f"batch: {e}",
                 "chart": _scenario_chart(n, _d)}
                for n, _d, exp, why in cases]
    out = []
    for (name, _df, expected, why), (status, payload) in zip(cases, results):
        got = payload if status == "ok" else None
        out.append({
            "name": name, "expected": expected, "got": got, "why": why,
            "passed": got in ("BUY", "SELL", "HOLD") and got == expected,
            "error": None if status == "ok" else payload,
            "chart": _scenario_chart(name, _df),
        })
    return out


def _order_block_failures(results):
    failures = []
    for r in results:
        if r["passed"]:
            continue
        if r["error"] and str(r["error"]).startswith("batch: "):
            return [f"could not run the behaviour checks: {str(r['error'])[7:]}"]
        if r["error"]:
            failures.append(f"{r['name']}: crashed ({r['error']})")
        elif r["got"] not in ("BUY", "SELL", "HOLD"):
            failures.append(f"{r['name']}: returned invalid signal {r['got']!r}")
        else:
            failures.append(f"{r['name']}: returned {r['got']}, expected {r['expected']} ({r['why']})")
    return failures


def _attempt_summary(attempt, results):
    return {"attempt": attempt, "passed": sum(1 for r in results if r["passed"]), "total": len(results)}


SAFETY_GROUPS = [
    ("imports", "No imports", ["import"], []),
    ("system", "No file, system or network access",
     ["os.", "sys.", "subprocess", "socket", "requests", "urllib", "file("], ["open"]),
    ("dynamic", "No dynamic code", ["compile"], ["exec", "eval", "input"]),
    ("tricks", "No hidden-attribute tricks",
     ["__", "globals", "locals", "getattr", "setattr", "delattr", "vars("], []),
    ("pandas", "No direct pandas access", ["pd.", "pandas."], []),
]


def scan_code_safety(code):
    """The same rules as _check_code_safety, but reported rule by rule (pass/fail) so the UI can show them."""
    import inspect
    lowered = code.lower()
    rows, seen_kw, seen_calls = [], set(), set()
    for gid, label, keywords, calls in SAFETY_GROUPS:
        seen_kw.update(keywords)
        seen_calls.update(calls)
        hit = next((f"'{k}'" for k in keywords if k in lowered), None) or \
            next((f"'{c}('" for c in calls if re.search(rf"\b{c}\s*\(", lowered)), None)
        rows.append({"id": gid, "label": label, "status": "fail" if hit else "pass",
                     "detail": f"found {hit}" if hit else "none found"})
    # keeps this scan in step if a new rule is ever added to the real filter
    extra_kw = [k for k in FORBIDDEN_KEYWORDS if k not in seen_kw]
    extra_calls = [c for c in FORBIDDEN_CALLS if c not in seen_calls]
    if extra_kw or extra_calls:
        hit = next((f"'{k}'" for k in extra_kw if k in lowered), None) or \
            next((f"'{c}('" for c in extra_calls if re.search(rf"\b{c}\s*\(", lowered)), None)
        rows.append({"id": "other", "label": "No other forbidden patterns", "status": "fail" if hit else "pass",
                     "detail": f"found {hit}" if hit else "none found"})
    has_entry = re.search(r"def\s+strategy\s*\(", code) is not None
    rows.append({"id": "entry", "label": "Defines strategy()", "status": "pass" if has_entry else "fail",
                 "detail": "found" if has_entry else "missing"})
    try:
        timeout = inspect.signature(_execute_generated_strategy).parameters["timeout_seconds"].default
    except Exception:
        timeout = None
    rows.append({"id": "sandbox", "label": "Runs in an isolated process", "status": "info",
                 "detail": f"{timeout}s time limit, only {len(_SAFE_BUILTINS)} safe built-ins" if timeout else "time limit and safe built-ins only"})
    return rows


def _strip_fences(code):
    code = code.strip()
    if code.startswith("```"):
        code = "\n".join(line for line in code.split("\n") if not line.strip().startswith("```"))
    return code


@dataclass
class GeneratedStrategy:
    success: bool
    code: Optional[str] = None
    error: Optional[str] = None
    backtest_signal_count: Optional[dict] = None
    sources: Optional[list] = None  # knowledge base documents actually used for grounding
    synthetic_checks: Optional[list] = None    # every Order Block synthetic scenario, pass or fail
    synthetic_attempts: Optional[list] = None  # [{attempt, passed, total}] so a retry is visible
    safety_scan: Optional[list] = None         # static safety rules, pass/fail each


_INSTRUCTION_STOPWORDS = {
    "take", "risk", "risks", "reward", "lot", "lots", "minimum", "maximum", "min", "max", "size", "ratio", "per", "points", "point", "pips", "pip", "small", "large", "big", "tight", "wide", "conservative", "aggressive", "moderate",
    "buy", "sell", "when", "if", "then", "the", "a", "an", "on", "in", "at",
    "price", "based", "or", "and", "tap", "taps", "using", "with", "trade",
    "to", "is", "are", "will", "should", "for", "of", "there", "s", "gold",
    "euro", "eur", "usd", "gbp", "jpy", "xauusd", "eurusd", "btc", "eth",
}


# Timeframe and chart words describe WHERE to trade, not WHAT the concept is. Left in the
# retrieval query ("order blocks 15 minute chart") they push it past the relevance
# threshold, so a valid concept looks ungrounded. Covers: 15, M15, h4, 4h, minute, chart...
_TIMEFRAME_WORD_RE = re.compile(
    r"^(?:\d+[:/]\d+|\d+|[mhdw]\d+|\d+[mhdw]|\d+(?:min|mins|minute|minutes|hour|hours|hr|hrs|day|days|week|weeks)"
    r"|chart|charts|timeframe|minute|minutes|min|mins|hour|hours|hourly|daily|weekly|day|days|week|weeks)$",
    re.IGNORECASE,
)


def _extract_concept_phrase(text: str) -> str:
    """
    Strips instructional scaffolding ('buy X when...') before embedding for
    retrieval, keeping just the concept terms. A full natural strategy
    sentence embeds noticeably farther from a knowledge base entry than a
    clean concept phrase does — this closes that gap instead of just
    loosening the distance threshold (which would risk letting real
    nonsense through too, untested).
    """
    words = [w.strip(".,!?") for w in text.split()]
    kept = [
        w for w in words
        if w and w.lower() not in _INSTRUCTION_STOPWORDS and not _TIMEFRAME_WORD_RE.match(w)
    ]
    return " ".join(kept) if kept else text


# ---------------------------------------------------------------------------
# Concept grounding: "close enough" is not "about this concept".
#
# The distance check in retrieve_context only says a chunk is NEAR the query. A new concept can sit
# near an unrelated chunk (e.g. "liquidity sweep" is near the PO3 "stop hunt" paragraph) and would
# be treated as grounded. So the key terms of the concept must actually appear in a retrieved chunk.
# ---------------------------------------------------------------------------
_LOW_INFO_WORDS = {
    "take", "risk", "risks", "reward", "lot", "lots", "minimum", "maximum", "min", "max", "size", "ratio", "per", "points", "point", "pips", "pip", "small", "large", "big", "tight", "wide", "conservative", "aggressive", "moderate",
    "strategy", "strategies", "signal", "signals", "entry", "entries", "exit", "setup", "setups",
    "logic", "pattern", "patterns", "candle", "candles", "bar", "bars", "indicator", "indicators",
    "market", "reaction", "approach", "method", "system",
}


# People write the same concept as "order block", "orderblock", "order-block" or "OrderBlock".
# Normalise the known ones to the spaced form before anything reads the text.
_KNOWN_COMPOUNDS = [
    (r"order[-_]?block(s?)", r"order block\1"),
    (r"fair[-_]?value[-_]?gap(s?)", r"fair value gap\1"),
    (r"liquidity[-_]?(sweep|grab)(s?)", r"liquidity \1\2"),
    (r"breaker[-_]?block(s?)", r"breaker block\1"),
]


def normalize_concept_spelling(text):
    out = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", text or "")  # OrderBlock -> Order Block
    for pattern, repl in _KNOWN_COMPOUNDS:
        out = re.sub(r"\b" + pattern + r"\b", repl, out, flags=re.IGNORECASE)
    return out


def _stem(word):
    w = word.lower()
    if w.endswith("ing") and len(w) > 5:
        return w[:-3]
    if w.endswith("s") and len(w) > 3 and not w.endswith("ss"):
        return w[:-1]
    return w


def _concept_tokens(concept_phrase):
    words = re.findall(r"[A-Za-z]+", concept_phrase or "")
    return [_stem(w) for w in words if len(w) >= 3 and w.lower() not in _LOW_INFO_WORDS]


def _chunk_mentions(token, text):
    if re.search(r"\b" + re.escape(token), text, re.IGNORECASE):
        return True
    # A long single word may be a compound the text writes with spaces ("breakerblock" vs "breaker block").
    if len(token) >= 8:
        squashed = re.sub(r"[^a-z]", "", text.lower())
        return token in squashed
    return False


def _concept_grounding_gap(concept_phrase, retrieved):
    """Returns None when some retrieved chunk covers the concept's key terms (or the concept has no
    judgeable terms), otherwise the list of key terms missing from the best-matching chunk."""
    tokens = _concept_tokens(concept_phrase)
    if not tokens:
        return None
    needed = -(-len(tokens) * 3 // 4)  # ceil(75%): 1 of 1, 2 of 2, 3 of 3, 3 of 4, 4 of 5
    best_missing = tokens
    for r in retrieved:
        missing = [t for t in tokens if not _chunk_mentions(t, r["text"])]
        if len(tokens) - len(missing) >= needed:
            return None
        if len(missing) < len(best_missing):
            best_missing = missing
    return best_missing


def _no_grounding_error(detail=""):
    return (
        "No grounding found for this concept in the knowledge base" + detail + ". "
        "Describe it in more detail, or upload supporting documentation "
        "(PDF/text) before I can generate code for it — generating from "
        "general knowledge alone isn't reliable enough for this system."
    )


def _generate_strategy_code_inner(description, model="gpt-4o-2024-08-06", feedback=None):
    from knowledge_base import retrieve_context  # lazy — see note at top of file
    description = normalize_concept_spelling(description)

    if OpenAI is None:
        return GeneratedStrategy(success=False, error="openai package not installed")

    concept_query = _extract_concept_phrase(description)
    retrieved = retrieve_context(concept_query, n_results=3)
    if not retrieved:
        return GeneratedStrategy(success=False, error=_no_grounding_error())

    gap = _concept_grounding_gap(concept_query, retrieved)
    if gap is not None:
        return GeneratedStrategy(
            success=False,
            error=_no_grounding_error(f" (no retrieved passage covers: {', '.join(gap)})"),
        )

    # "Close enough" is not "about this concept": a nearby ICT chunk (say Fair Value Gap) can pass the
    # distance check for an Order Block request. For Order Block, at least one retrieved chunk must
    # actually mention it, otherwise the built-in rules below would hide the missing grounding.
    if _is_order_block_request(description) and not any(_OB_REQUEST_RE.search(r["text"]) for r in retrieved):
        return GeneratedStrategy(success=False, error=_no_grounding_error(" (nothing retrieved defines an order block)"))

    sources_used = sorted(set(r["source"] for r in retrieved))

    client = OpenAI(api_key=os.environ.get("OPENAI_API_KEY"))
    context_block = "\n\n".join(f"[{r['source']}] {r['text']}" for r in retrieved)

    grounded_prompt = CODEGEN_SYSTEM_PROMPT + f"""

RELEVANT TRADING KNOWLEDGE (retrieved for this specific instruction):
{context_block}

Base your implementation of any named concept (e.g. Fair Value Gap, Order
Block) on the precise definition above rather than your own general
knowledge of the term — the definition above is authoritative for this
system.
"""

    is_order_block = _is_order_block_request(description)
    if is_order_block:
        grounded_prompt += ORDER_BLOCK_RULES + ORDER_BLOCK_REFERENCE_CODE

    messages = [
        {"role": "system", "content": grounded_prompt},
        {"role": "user", "content": description},
    ]

    if feedback:  # the user flagged wrong signals: show GPT its own code and what was wrong with it
        messages = messages + [
            {"role": "assistant", "content": feedback["previous_code"]},
            {"role": "user", "content": feedback["notes"]},
        ]

    def ask(msgs):
        response = client.chat.completions.create(model=model, messages=msgs)
        return _strip_fences(response.choices[0].message.content)

    code = ask(messages)
    try:
        _check_code_safety(code)
    except UnsafeCodeError as e:
        return GeneratedStrategy(success=False, error=str(e), code=code, sources=sources_used)

    results, attempts = None, []
    if is_order_block:
        results = run_order_block_checks(code)
        attempts.append(_attempt_summary(1, results))
        failures = _order_block_failures(results)
        if failures:
            feedback = (
                "Your code failed these behaviour checks:\n- " + "\n- ".join(failures)
                + "\nRewrite the whole strategy function so every check passes. Follow the ORDER BLOCK "
                "RULES exactly. Return only the code."
            )
            code = ask(messages + [
                {"role": "assistant", "content": code},
                {"role": "user", "content": feedback},
            ])
            try:
                _check_code_safety(code)
            except UnsafeCodeError as e:
                return GeneratedStrategy(success=False, error=str(e), code=code, sources=sources_used,
                                         synthetic_checks=results, synthetic_attempts=attempts)
            results = run_order_block_checks(code)
            attempts.append(_attempt_summary(2, results))
            failures = _order_block_failures(results)
            if failures:
                return GeneratedStrategy(
                    success=False, code=code, sources=sources_used,
                    error="Generated Order Block logic failed behaviour checks even after a retry: "
                          + "; ".join(failures),
                    synthetic_checks=results, synthetic_attempts=attempts,
                )

    return GeneratedStrategy(success=True, code=code, sources=sources_used,
                             synthetic_checks=results, synthetic_attempts=attempts or None)


def generate_strategy_code(description, model="gpt-4o-2024-08-06", feedback=None):
    result = _generate_strategy_code_inner(description, model, feedback)
    if getattr(result, "code", None):
        result.safety_scan = scan_code_safety(result.code)
    return result


def _sandbox_windows_worker(code, df, ends, conn):
    """Runs the strategy on df.iloc[:end] for every end, all inside ONE isolated process."""
    try:
        _check_code_safety(code)
        restricted_globals = {"__builtins__": dict(_SAFE_BUILTINS)}
        local_ns = {}
        exec(code, restricted_globals, local_ns)
        fn = local_ns.get("strategy")
        if not callable(fn):
            conn.send(("error", "Generated code must define a callable function named 'strategy'"))
            return
        out = []
        for end in ends:
            try:
                out.append(("ok", fn(df.iloc[:end].copy(), rsi, ema, macd)))
            except Exception as e:
                out.append(("err", f"{type(e).__name__}: {e}"))
        conn.send(("ok", out))
    except Exception as e:
        conn.send(("error", f"{type(e).__name__}: {e}"))
    finally:
        conn.close()


def _execute_generated_strategy_windows(code, df, ends, timeout_seconds=60):
    _check_code_safety(code)
    parent_conn, child_conn = mp.Pipe()
    proc = mp.Process(target=_sandbox_windows_worker, args=(code, df, ends, child_conn), daemon=True)
    proc.start()
    proc.join(timeout_seconds)
    if proc.is_alive():
        proc.terminate()
        proc.join(1)
        if proc.is_alive():
            proc.kill()
        raise TimeoutError_("Generated strategy code timed out")
    if not parent_conn.poll():
        raise RuntimeError("Sandbox process exited without returning a result (likely crashed)")
    status, payload = parent_conn.recv()
    if status == "error":
        raise ValueError(payload)
    return payload


_BACKTEST_DETAIL = threading.local()


def backtest_generated_strategy(code, df, step=1, min_window=60, last=300):
    """Runs the strategy on EACH of the last `last` real candles (each time seeing only the candles up to that
    one, exactly like live) and records the signal per candle, so a person can check them against the chart."""
    counts = {"BUY": 0, "SELL": 0, "HOLD": 0, "ERROR": 0}
    n = len(df)
    idxs = list(range(max(min_window - 1, n - last), n, step))
    batch_error = None
    try:
        results = _execute_generated_strategy_windows(code, df, [i + 1 for i in idxs]) if idxs else []
    except Exception as e:  # timeout or crash: every candle counts as an error
        batch_error = f"{type(e).__name__}: {e}"
        results = [("err", batch_error)] * len(idxs)
    times = df["time"] if "time" in df.columns else df.index.to_series()
    points, candles = [], []
    for k, (i, (status, payload)) in enumerate(zip(idxs, results)):
        signal = payload if status == "ok" and payload in ("BUY", "SELL", "HOLD") else "ERROR"
        counts[signal] += 1
        point = {"i": k, "time": str(times.iloc[i]), "close": round(float(df["close"].iloc[i]), 6), "signal": signal}
        if signal == "ERROR":
            point["error"] = str(payload)[:160]
        points.append(point)
        candles.append([round(float(df[c].iloc[i]), 6) for c in ("open", "high", "low", "close")])
    # Kept on the side so existing callers still just get the counts back.
    _BACKTEST_DETAIL.value = {"bars": len(idxs), "counts": dict(counts), "points": points, "candles": candles, "error": batch_error}
    return counts


def pop_backtest_detail():
    """Where each test point fell on the price chart, from the most recent backtest (then cleared)."""
    value = getattr(_BACKTEST_DETAIL, "value", None)
    _BACKTEST_DETAIL.value = None
    return value


if __name__ == "__main__":
    print("Module loaded. Use generate_strategy_code() and backtest_generated_strategy() interactively.")