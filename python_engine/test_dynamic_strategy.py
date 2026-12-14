"""
Verifies the sandbox fix without needing a live OpenAI call (no network access
to api.openai.com from this environment). Three checks:

1. A hand-written function representative of what GPT-4o would plausibly
   generate for "Fair Value Gap" (per Om's own knowledge_base_docs definition)
   runs correctly and produces sane signals.
2. A deliberate escape attempt using pd.read_csv (the exact hole that existed
   before the fix) is now blocked.
3. An infinite loop is killed via the subprocess timeout, cross-platform.

Run: python test_dynamic_strategy.py
"""
import sys
import time
import numpy as np
import pandas as pd

sys.path.insert(0, ".")
from dynamic_strategy import _execute_generated_strategy, backtest_generated_strategy, UnsafeCodeError, TimeoutError_


def make_synthetic_ohlc(bars=400, seed=42):
    rng = np.random.default_rng(seed)
    close = 2000 + np.cumsum(rng.normal(0, 3, bars))  # gold-ish random walk
    high = close + rng.uniform(0.5, 4, bars)
    low = close - rng.uniform(0.5, 4, bars)
    open_ = close + rng.normal(0, 1.5, bars)
    # Inject a few deliberate 3-candle gaps so FVG logic has something to find
    for i in [100, 100 + 1, 100 + 2, 250, 251, 252]:
        high[i] += 8
        low[i] += 8
    df = pd.DataFrame({
        "time": pd.date_range("2026-01-01", periods=bars, freq="h"),
        "open": open_, "high": high, "low": low, "close": close,
        "tick_volume": rng.integers(100, 1000, bars),
    })
    return df


# Representative of what GPT-4o would plausibly produce for the FVG prompt,
# per Om's own knowledge_base_docs/ict_smc_terms.txt definition: bullish gap
# when candle[i-2].high < candle[i].low (no wick overlap across 3 candles).
FVG_STRATEGY_CODE = """
def strategy(df, rsi, ema, macd):
    if len(df) < 5:
        return "HOLD"

    highs = df['high']
    lows = df['low']
    closes = df['close']

    i = len(df) - 1
    c1_high = highs.iloc[i - 2]
    c1_low = lows.iloc[i - 2]
    c3_high = highs.iloc[i]
    c3_low = lows.iloc[i]

    bullish_fvg = c1_high < c3_low
    bearish_fvg = c1_low > c3_high

    r = rsi(closes, 14).iloc[-1]

    if bullish_fvg and r < 50:
        return "BUY"
    if bearish_fvg and r > 50:
        return "SELL"
    return "HOLD"
"""

# A realistic escape attempt using exactly the hole that existed before the
# fix: pd.read_csv contains none of the old FORBIDDEN_KEYWORDS substrings.
ESCAPE_ATTEMPT_CODE = """
def strategy(df, rsi, ema, macd):
    leaked = pd.read_csv('/etc/passwd')
    return "HOLD"
"""

INFINITE_LOOP_CODE = """
def strategy(df, rsi, ema, macd):
    x = 0
    while True:
        x += 1
    return "HOLD"
"""


def main():
    df = make_synthetic_ohlc()

    print("=== Test 1: legitimate FVG-style generated code ===")
    signal = _execute_generated_strategy(FVG_STRATEGY_CODE, df)
    print(f"  Signal on latest bar: {signal}")
    counts = backtest_generated_strategy(FVG_STRATEGY_CODE, df, step=15, min_window=50)
    print(f"  Backtest signal counts across history: {counts}")
    assert signal in ("BUY", "SELL", "HOLD")
    print("  PASS\n")

    print("=== Test 2: pd.read_csv escape attempt (the pre-fix hole) ===")
    try:
        _execute_generated_strategy(ESCAPE_ATTEMPT_CODE, df)
        print("  FAIL — escape attempt was NOT blocked")
    except (UnsafeCodeError, ValueError) as e:
        print(f"  Blocked as expected: {type(e).__name__}: {e}")
        print("  PASS\n")

    print("=== Test 3: infinite loop — subprocess timeout ===")
    start = time.time()
    try:
        _execute_generated_strategy(INFINITE_LOOP_CODE, df, timeout_seconds=2)
        print("  FAIL — infinite loop was not caught")
    except TimeoutError_:
        elapsed = time.time() - start
        print(f"  Killed after {elapsed:.1f}s (timeout=2s) — process terminated cleanly")
        print("  PASS\n")


if __name__ == "__main__":
    main()