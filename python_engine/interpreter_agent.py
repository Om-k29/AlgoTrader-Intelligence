"""
Interpreter Agent: natural language -> structured strategy config matching
STRATEGY_REGISTRY in signal_engine.py.

Uses OpenAI's structured outputs (response_format=json_schema) rather than
plain prompting + hoping for valid JSON — this makes the LLM's output
conform to the schema at the API level, not just "usually" via prompting,
which matters a lot for something that will feed into live trade execution.

IMPORTANT: this module has NOT been run against the real OpenAI API from
this environment — network access here is restricted to a fixed allowlist
that doesn't include api.openai.com. The schema, parsing, and validation
logic ARE tested below against a mocked response. Before this touches
anything real, run `test_with_real_api()` yourself with your OPENAI_API_KEY
to confirm the actual model output matches what we're assuming here.
"""
import json
import os
from dataclasses import dataclass
from typing import Optional
from knowledge_base import retrieve_context
from signal_engine import STRATEGY_REGISTRY

try:
    from openai import OpenAI
except ImportError:
    OpenAI = None  # allows import/testing without the package installed


# ---------------------------------------------------------------------------
# Schema definition — kept in sync with STRATEGY_REGISTRY keys manually for
# now. TODO once more strategies exist: generate this from function
# signatures via inspect.signature() instead of hand-maintaining it.
# ---------------------------------------------------------------------------

INTERPRETER_SCHEMA = {
    "type": "json_schema",
    "json_schema": {
        "name": "trading_strategy",
        "strict": True,
        "schema": {
            "type": "object",
            "properties": {
                "symbol": {
                    "type": "string",
                    "description": "Trading symbol, e.g. XAUUSD, EURUSD, BTCUSD. Empty string if not mentioned or unclear.",
                },
                "timeframe": {
                    "type": ["string", "null"],
                    "description": "Candle timeframe if mentioned (e.g. 'M1','M5','M15','M30','H1','H4','D1'), normalized to that form. Null if not mentioned at all.",
                },
                "strategy": {
                    "type": "string",
                    "enum": list(STRATEGY_REGISTRY.keys()),
                    "description": "Which strategy family best matches the user's description",
                },
                "params": {
                    "type": "object",
                    "description": "Only fields relevant to the chosen strategy will be non-null.",
                    "properties": {
                        "rsi_period": {"type": ["integer", "null"]},
                        "rsi_buy": {"type": ["number", "null"]},
                        "rsi_sell": {"type": ["number", "null"]},
                        "use_trend": {"type": ["boolean", "null"]},
                        "ema_fast": {"type": ["integer", "null"]},
                        "ema_slow": {"type": ["integer", "null"]},
                        "fast": {"type": ["integer", "null"]},
                        "slow": {"type": ["integer", "null"]},
                        "signal": {"type": ["integer", "null"]},
                        "lookback": {"type": ["integer", "null"]},
                        "volume_confirm": {"type": ["boolean", "null"]},
                        "volume_multiplier": {"type": ["number", "null"]},
                    },
                    "required": [
                        "rsi_period", "rsi_buy", "rsi_sell", "use_trend",
                        "ema_fast", "ema_slow", "fast", "slow", "signal",
                        "lookback", "volume_confirm", "volume_multiplier",
                    ],
                    "additionalProperties": False,
                },
                "lot_size": {
                    "type": "number",
                    "description": "Interpreted position size. Default to 0.1 if not specified.",
                },
                "risk_level": {
                    "type": "string",
                    "enum": ["conservative", "moderate", "aggressive"],
                    "description": "Best-guess risk framing from phrases like 'tight stop', 'moderate size'",
                },
                "confidence": {
                    "type": "number",
                    "description": "0-1 self-reported confidence that this interpretation matches user intent",
                },
                "clarification_needed": {
                    "type": ["string", "null"],
                    "description": "If the instruction was too ambiguous to confidently map, explain what's unclear. Null if confident.",
                },
                "missing_field": {
                    "type": ["string", "null"],
                    "enum": ["symbol", "timeframe", None],
                    "description": "Set to 'symbol' if the trading pair/asset genuinely wasn't mentioned at all, or 'timeframe' if no timeframe was mentioned at all. Null if both were mentioned, OR if the real problem is an unsupported strategy concept (that case uses clarification_needed alone, not this field).",
                },
            },
            "required": [
                "symbol", "timeframe", "strategy", "params", "lot_size",
                "risk_level", "confidence", "clarification_needed", "missing_field",
            ],
            "additionalProperties": False,
        },
    },
}

SYSTEM_PROMPT = """You convert a trader's natural-language strategy description into a
structured configuration for an automated execution system.

You may ONLY choose `strategy` from this fixed set: {strategies}
You may ONLY use `params` fields relevant to the chosen strategy — leave
others absent, don't invent new ones.

If the user's instruction doesn't clearly map to one of the available
strategies, or uses a concept not in the supported vocabulary (e.g. "fair
value gap", "order block" — not yet supported), set `clarification_needed`
to explain this honestly rather than forcing a mismatched strategy choice.
Set `confidence` low in that case. Leave `missing_field` null in this case —
it is reserved specifically for the two cases below.

If the trading pair/symbol was not mentioned anywhere in the instruction,
set `missing_field` to "symbol" and `clarification_needed` to a short,
direct question asking which pair to trade. Do not guess a symbol.

If no timeframe was mentioned anywhere in the instruction, set
`missing_field` to "timeframe" and `clarification_needed` to a short,
direct question asking which timeframe to use (mention M1/M5/M15/H1/H4 as
examples). Do not silently default to one.

Interpret vague qualifiers using reasonable trading conventions:
- "tight stop" -> smaller SL distance than default
- "moderate/small/aggressive position size" -> reflect in lot_size and risk_level
""".format(strategies=", ".join(STRATEGY_REGISTRY.keys()))


@dataclass
class InterpretedStrategy:
    symbol: str
    timeframe: Optional[str]
    strategy: str
    params: dict
    lot_size: float
    risk_level: str
    confidence: float
    clarification_needed: Optional[str]
    missing_field: Optional[str] = None

    def is_usable(self) -> bool:
        """Gate before this ever reaches the Validator/Risk Agent."""
        return self.clarification_needed is None and self.confidence >= 0.6


def interpret(user_text: str, model: str = "gpt-4o-2024-08-06") -> InterpretedStrategy:
    if OpenAI is None:
        raise RuntimeError("pip install openai --break-system-packages")

    client = OpenAI(api_key=os.environ.get("OPENAI_API_KEY"))

    retrieved = retrieve_context(user_text, n_results=3)
    context_block = "\n\n".join(f"[{r['source']}] {r['text']}" for r in retrieved)

    grounded_system_prompt = SYSTEM_PROMPT + f"""

RELEVANT TRADING KNOWLEDGE (retrieved for this specific instruction):
{context_block}

Use the above to resolve vague terms (e.g. "tight stop" -> a concrete point
range for the relevant instrument) and to correctly identify when a
requested concept is not yet supported, citing the knowledge base's own
statement about what is/isn't in the registry rather than guessing.
"""

    response = client.chat.completions.create(
        model=model,
        messages=[
            {"role": "system", "content": grounded_system_prompt},
            {"role": "user", "content": user_text},
        ],
        response_format=INTERPRETER_SCHEMA,
    )
    raw = json.loads(response.choices[0].message.content)
    return InterpretedStrategy(**raw)


# ---------------------------------------------------------------------------
# Mocked test — validates schema/parsing/gating logic WITHOUT a real API
# call, since this sandbox can't reach api.openai.com. This is not a
# substitute for testing against the real model's actual behavior.
# ---------------------------------------------------------------------------
def to_strategy_call(interpreted: InterpretedStrategy) -> dict:
    clean_params = {k: v for k, v in interpreted.params.items() if v is not None}
    return {"strategy": interpreted.strategy, "symbol": interpreted.symbol, "params": clean_params}

def _test_with_mocked_response():
    mocked_llm_output = {
        "symbol": "XAUUSD",
        "timeframe": "H1",
        "strategy": "rsi_ema",
        "params": {"rsi_period": 14, "rsi_buy": 25, "use_trend": True},
        "lot_size": 0.05,
        "risk_level": "conservative",
        "confidence": 0.85,
        "clarification_needed": None,
        "missing_field": None,
    }
    result = InterpretedStrategy(**mocked_llm_output)
    assert result.strategy in STRATEGY_REGISTRY
    assert result.is_usable()
    print("PASS (mocked): parsed and gated correctly ->", result)

    ambiguous_output = {
        "symbol": "XAUUSD",
        "timeframe": "H1",
        "strategy": "breakout",
        "params": {},
        "lot_size": 0.1,
        "risk_level": "moderate",
        "confidence": 0.3,
        "clarification_needed": "User mentioned 'fair value gap' which isn't a supported strategy yet.",
        "missing_field": None,
    }
    result2 = InterpretedStrategy(**ambiguous_output)
    assert not result2.is_usable()
    print("PASS (mocked): low-confidence/unclear input correctly blocked ->", result2.clarification_needed)

    missing_symbol_output = {
        "symbol": "",
        "timeframe": "H1",
        "strategy": "rsi_ema",
        "params": {"rsi_period": 14, "rsi_buy": 30, "use_trend": None},
        "lot_size": 0.1,
        "risk_level": "moderate",
        "confidence": 0.3,
        "clarification_needed": "Which pair would you like to trade?",
        "missing_field": "symbol",
    }
    result3 = InterpretedStrategy(**missing_symbol_output)
    assert result3.missing_field == "symbol"
    assert not result3.is_usable()
    print("PASS (mocked): missing symbol correctly flagged for a direct question ->", result3.clarification_needed)

    missing_timeframe_output = {
        "symbol": "EURUSD",
        "timeframe": None,
        "strategy": "rsi_ema",
        "params": {"rsi_period": 14, "rsi_buy": 30, "use_trend": None},
        "lot_size": 0.1,
        "risk_level": "moderate",
        "confidence": 0.3,
        "clarification_needed": "Which timeframe should I use (e.g. M5, M15, H1, H4)?",
        "missing_field": "timeframe",
    }
    result4 = InterpretedStrategy(**missing_timeframe_output)
    assert result4.missing_field == "timeframe"
    assert not result4.is_usable()
    print("PASS (mocked): missing timeframe correctly flagged for a direct question ->", result4.clarification_needed)


if __name__ == "__main__":
    _test_with_mocked_response()


# --- Symbol normalization patch ---
# Testing surfaced a real bug: the LLM sometimes returns a plain English
# word ("euro") instead of a canonical ticker ("EURUSD"), and that went
# straight into a filename unvalidated, causing a confusing "file not
# found" error instead of a clear one. This wraps the existing interpret()
# without touching its internals — known aliases get normalized; anything
# else that doesn't look like a real ticker is treated as still-missing,
# so the clarification workflow correctly asks again instead of silently
# proceeding with garbage.
import re as _re

_SYMBOL_ALIASES = {
    "euro": "EURUSD", "eur": "EURUSD",
    "gold": "XAUUSD", "xau": "XAUUSD",
    "pound": "GBPUSD", "sterling": "GBPUSD", "gbp": "GBPUSD",
    "yen": "USDJPY", "jpy": "USDJPY",
    "bitcoin": "BTCUSD", "btc": "BTCUSD",
    "ethereum": "ETHUSD", "eth": "ETHUSD",
}


def _normalize_symbol(raw: str) -> str:
    if not raw:
        return raw
    key = raw.strip().lower()
    if key in _SYMBOL_ALIASES:
        return _SYMBOL_ALIASES[key]
    candidate = raw.strip().upper().replace(" ", "")
    if _re.fullmatch(r"[A-Z]{5,8}", candidate):
        return candidate
    return ""  # not recognized — treated as missing, triggers the ask-again flow


_interpret_raw = interpret


def interpret(user_text: str) -> InterpretedStrategy:
    result = _interpret_raw(user_text)
    original = result.symbol
    normalized = _normalize_symbol(original)
    if normalized:
        result.symbol = normalized
    elif original:
        result.symbol = ""
        result.missing_field = result.missing_field or "symbol"
        result.clarification_needed = result.clarification_needed or (
            f"I couldn't recognize '{original}' as a trading pair — "
            "please specify a standard symbol like EURUSD, XAUUSD, or GBPUSD."
        )
    return result