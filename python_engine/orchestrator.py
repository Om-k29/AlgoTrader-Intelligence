import re
import threading
import time

_TIMING = threading.local()

# GPT words an "unsupported concept" reply its own way, e.g. "The concept of 'order block' is not supported
# by the available strategies", so match the meaning loosely instead of one exact sentence.
_UNSUPPORTED_RE = re.compile(
    r"\b(not|isn'?t|aren'?t|can'?t be|cannot be)\s+(yet\s+)?(a\s+)?(supported|available)\b|\bunsupported\b",
    re.IGNORECASE,
)
# Concepts the built-in strategies can never do, but the Dynamic Strategy Agent can generate from documents.
_KNOWN_CONCEPT_RE = re.compile(
    r"\border[\s-]?blocks?\b|\bfair\s+value\s+gaps?\b|\bfvg\b|\bliquidity\s+(sweeps?|grabs?)\b|\bbreaker\s+blocks?\b",
    re.IGNORECASE,
)


def _timed(label, fn, *args, **kwargs):
    """Runs fn and adds the seconds it took to this request's timings under `label`."""
    start = time.perf_counter()
    try:
        return fn(*args, **kwargs)
    finally:
        store = getattr(_TIMING, "d", None)
        if store is None:
            store = _TIMING.d = {}
        store[label] = round(store.get(label, 0.0) + (time.perf_counter() - start), 3)


from pathlib import Path
from dataclasses import dataclass
from typing import Optional

import interpreter_agent
from interpreter_agent import to_strategy_call, InterpretedStrategy
from validator_agent import validate, ValidationResult
from config_writer import SignalConfig, write_config
from algo_registry import AlgoRegistryEntry, save_entry
from dynamic_strategy import generate_strategy_code, backtest_generated_strategy, normalize_concept_spelling, pop_backtest_detail
from live_data import get_live_ohlc


@dataclass
class StrategyProposal:
    approved: bool
    stage_reached: str
    message: str
    summary: Optional[str] = None
    interpreted: Optional[InterpretedStrategy] = None
    validation: Optional[ValidationResult] = None
    final_lot: Optional[float] = None
    strategy_call: Optional[dict] = None
    generated_code: Optional[str] = None
    market_context: Optional[dict] = None
    grounding_sources: Optional[list] = None
    missing_field: Optional[str] = None
    effective_timeframe: Optional[str] = None
    # New: user-overridable trading parameters, threaded through to deploy_proposal
    # so it uses what was actually validated, not SignalConfig's class defaults.
    effective_sl_points: Optional[int] = None
    effective_tp_points: Optional[int] = None
    effective_max_trades_day: Optional[int] = None
    effective_cooldown_min: Optional[int] = None
    effective_max_daily_loss: Optional[float] = None
    # What the agents actually did, for the UI to show.
    backtest: Optional[dict] = None
    synthetic_checks: Optional[list] = None
    synthetic_attempts: Optional[list] = None
    safety_scan: Optional[list] = None
    timings: Optional[dict] = None
    request: Optional[dict] = None      # what was asked, so the Dynamic agent can be re-run with corrections
    refinement: Optional[dict] = None   # the user's corrections and whether the new code fixed them


@dataclass
class PipelineResult:
    success: bool
    stage_reached: str
    message: str
    interpreted: Optional[InterpretedStrategy] = None
    validation: Optional[ValidationResult] = None
    config_path: Optional[Path] = None


def propose_strategy(
    user_text: str,
    sl_points: Optional[int] = None,
    tp_points: Optional[int] = None,
    max_trades_day: Optional[int] = None,
    cooldown_min: Optional[int] = None,
    min_risk_reward: Optional[float] = None,
    max_daily_loss: Optional[float] = None,
) -> StrategyProposal:
    if max_daily_loss is not None and max_daily_loss <= 0:
        return StrategyProposal(
            approved=False, stage_reached="validator",
            message="Max daily loss must be greater than 0 (leave it blank to turn the limit off).",
        )
    try:
        interpreted = _timed("interpreter", interpreter_agent.interpret, user_text)
    except Exception as e:
        return StrategyProposal(approved=False, stage_reached="interpreter", message=f"Interpreter failed: {e}")

    if not interpreted.is_usable():
        stage = "clarification" if interpreted.missing_field else "interpreter"
        return StrategyProposal(
            approved=False, stage_reached=stage, interpreted=interpreted,
            missing_field=interpreted.missing_field,
            message=interpreted.clarification_needed or "Low confidence interpretation — please clarify.",
        )

    call = to_strategy_call(interpreted)
    result = _timed("validator", validate,
        strategy_call=call, lot_size=interpreted.lot_size, risk_level=interpreted.risk_level,
        sl_points=sl_points, tp_points=tp_points, min_risk_reward=min_risk_reward,
    )

    if not result.approved:
        return StrategyProposal(
            approved=False, stage_reached="validator", interpreted=interpreted, validation=result,
            message="Rejected: " + "; ".join(result.reasons),
        )

    final_lot = result.adjusted_lot if result.adjusted_lot is not None else interpreted.lot_size
    adjustment_note = ""
    if result.adjusted_lot is not None:
        adjustment_note = f" (auto-adjusted from {interpreted.lot_size} to fit your {interpreted.risk_level} risk profile)"

    validator_line = "Validator: approved, no issues found." if not result.reasons else f"Validator notes: {'; '.join(result.reasons)}"

    override_lines = []
    if sl_points is not None: override_lines.append(f"SL: {sl_points} points (custom)")
    if tp_points is not None: override_lines.append(f"TP: {tp_points} points (custom)")
    if max_trades_day is not None: override_lines.append(f"Max trades/day: {max_trades_day} (custom)")
    if cooldown_min is not None: override_lines.append(f"Cooldown: {cooldown_min} min (custom)")
    if min_risk_reward is not None: override_lines.append(f"Min R:R: {min_risk_reward} (custom)")
    if max_daily_loss is not None: override_lines.append(f"Max daily loss: {max_daily_loss} (custom)")
    override_block = ("\n" + "\n".join(override_lines)) if override_lines else ""

    summary = (
        f"Strategy: {call['strategy']} on {interpreted.symbol}\n"
        f"Parameters: {call['params']}\n"
        f"Lot size: {final_lot}{adjustment_note}\n"
        f"Risk level: {interpreted.risk_level}\n"
        f"Interpreter confidence: {interpreted.confidence:.0%}\n"
        f"{validator_line}"
        f"{override_block}"
    )

    return StrategyProposal(
        approved=True, stage_reached="proposed", message="Ready to deploy — awaiting confirmation.",
        summary=summary, interpreted=interpreted, validation=result,
        final_lot=final_lot, strategy_call=call, effective_timeframe=interpreted.timeframe,
        effective_sl_points=sl_points, effective_tp_points=tp_points,
        effective_max_trades_day=max_trades_day, effective_cooldown_min=cooldown_min,
        effective_max_daily_loss=max_daily_loss,
    )


def propose_dynamic_strategy(
    user_text: str, symbol: str, mt5_common_path: Path, timeframe: str = "H1",
    lot_size: float = 0.1, risk_level: str = "moderate",
    sl_points: Optional[int] = 300, tp_points: Optional[int] = 600,
    max_trades_day: Optional[int] = None, cooldown_min: Optional[int] = None,
    min_risk_reward: Optional[float] = None,
    max_daily_loss: Optional[float] = None,
    feedback: Optional[dict] = None,
) -> StrategyProposal:
    if max_daily_loss is not None and max_daily_loss <= 0:
        return StrategyProposal(
            approved=False, stage_reached="validator",
            message="Max daily loss must be greater than 0 (leave it blank to turn the limit off).",
        )
    gen = _timed("dynamic", generate_strategy_code, user_text, **({"feedback": feedback} if feedback else {}))
    if not gen.success:
        return StrategyProposal(approved=False, stage_reached="codegen",
                                 message=f"Code generation failed: {gen.error}",
                                 safety_scan=gen.safety_scan,
                                 synthetic_checks=gen.synthetic_checks, synthetic_attempts=gen.synthetic_attempts)

    call = {"strategy": "dynamic", "symbol": symbol, "params": {}}
    result = _timed("validator", validate, strategy_call=call, lot_size=lot_size, risk_level=risk_level,
                       sl_points=sl_points, tp_points=tp_points, min_risk_reward=min_risk_reward)
    if not result.approved:
        return StrategyProposal(approved=False, stage_reached="validator", validation=result,
                                 message="Rejected: " + "; ".join(result.reasons))

    try:
        df = get_live_ohlc(symbol, timeframe, mt5_common_path, bars=900)  # enough history to test the last 300 candles
    except FileNotFoundError as e:
        return StrategyProposal(approved=False, stage_reached="backtest",
                                 message=f"Can't sanity-check without live price data: {e}")

    counts = _timed("backtest", backtest_generated_strategy, gen.code, df)
    backtest = pop_backtest_detail() or {"bars": len(df), "counts": counts}
    if counts["ERROR"] > 0:
        return StrategyProposal(approved=False, stage_reached="backtest",
                                 message=f"Generated code errored during sanity backtest: {counts}",
                                 backtest=backtest, safety_scan=gen.safety_scan,
                                 synthetic_checks=gen.synthetic_checks, synthetic_attempts=gen.synthetic_attempts)

    final_lot = result.adjusted_lot if result.adjusted_lot is not None else lot_size
    adjustment_note = f" (auto-adjusted from {lot_size} to fit your {risk_level} risk profile)" if result.adjusted_lot is not None else ""

    override_lines = []
    if max_trades_day is not None: override_lines.append(f"Max trades/day: {max_trades_day} (custom)")
    if cooldown_min is not None: override_lines.append(f"Cooldown: {cooldown_min} min (custom)")
    if min_risk_reward is not None: override_lines.append(f"Min R:R: {min_risk_reward} (custom)")
    if max_daily_loss is not None: override_lines.append(f"Max daily loss: {max_daily_loss} (custom)")
    override_block = ("\n" + "\n".join(override_lines)) if override_lines else ""

    summary = (
        f"Strategy: custom generated logic for \"{user_text}\" on {symbol}\n"
        f"Lot size: {final_lot}{adjustment_note}\n"
        f"Risk level: {risk_level}\n"
        f"SL/TP: {sl_points}/{tp_points} points\n"
        f"Grounded in: {', '.join(gen.sources) if gen.sources else 'unknown'}\n"
        f"Backtest sanity check (last {sum(counts.values())} candles): {counts}"
        f"{override_block}\n"
        f"Generated code:\n{gen.code}"
    )

    return StrategyProposal(
        approved=True, stage_reached="proposed", message="Ready to deploy — awaiting confirmation.",
        summary=summary, validation=result, final_lot=final_lot,
        strategy_call=call, generated_code=gen.code, grounding_sources=gen.sources,
        backtest=backtest, safety_scan=gen.safety_scan,
        synthetic_checks=gen.synthetic_checks, synthetic_attempts=gen.synthetic_attempts,
        effective_timeframe=timeframe,
        effective_sl_points=sl_points, effective_tp_points=tp_points,
        effective_max_trades_day=max_trades_day, effective_cooldown_min=cooldown_min,
        effective_max_daily_loss=max_daily_loss,
    )


def _attach_market_context(proposal: StrategyProposal, mt5_common_path: Path, timeframe: str = "H1") -> StrategyProposal:
    from market_context import get_market_context

    symbol = proposal.interpreted.symbol if proposal.interpreted else proposal.strategy_call["symbol"]
    try:
        df = get_live_ohlc(symbol, timeframe, mt5_common_path, bars=300)
        ctx = _timed("context", get_market_context, symbol, df)
        proposal.market_context = ctx
        sentiment, ml = ctx["sentiment"], ctx["ml_bias"]
        acc = ctx["ml_backtest_accuracy"]
        acc_str = f"{acc:.0%}" if acc is not None else f"n/a ({ctx['ml_training_note']})"
        context_block = (
            f"\n\nMarket Context (advisory only — does not block deployment):\n"
            f"  News sentiment: {sentiment['label']} (polarity {sentiment['polarity']}, {sentiment['articles_scored']} articles)\n"
            f"  ML price/volume bias: {ml['direction']} (confidence {ml['confidence']}, held-out backtest accuracy {acc_str})"
        )
        proposal.summary = (proposal.summary or "") + context_block
    except Exception as e:
        proposal.market_context = None
        proposal.summary = (proposal.summary or "") + f"\n\nMarket Context: unavailable ({type(e).__name__}: {e})"
    return proposal


def _propose_with_fallback_inner(
    user_text: str, mt5_common_path: Path, symbol: Optional[str] = None, timeframe: Optional[str] = None,
    sl_points: Optional[int] = None, tp_points: Optional[int] = None,
    max_trades_day: Optional[int] = None, cooldown_min: Optional[int] = None,
    min_risk_reward: Optional[float] = None,
    max_daily_loss: Optional[float] = None,
    **dynamic_kwargs,
) -> StrategyProposal:
    user_text = normalize_concept_spelling(user_text)
    proposal = propose_strategy(
        user_text, sl_points=sl_points, tp_points=tp_points,
        max_trades_day=max_trades_day, cooldown_min=cooldown_min, min_risk_reward=min_risk_reward,
        max_daily_loss=max_daily_loss,
    )

    if not proposal.approved:
        # GPT is told to leave missing_field empty for an unsupported concept, but it sometimes sets it anyway
        # (for example when the pair or timeframe is also missing) and words the reply its own way. Whatever it
        # did, a concept the built-in strategies cannot do goes to generation, and the pair / timeframe questions
        # below are then asked by us instead of showing GPT's wording.
        it = proposal.interpreted
        if proposal.stage_reached not in ("interpreter", "clarification") or it is None:
            return proposal
        says_unsupported = bool(it.clarification_needed and _UNSUPPORTED_RE.search(it.clarification_needed))
        concept_not_supported = (
            (proposal.stage_reached == "interpreter" and it.clarification_needed is not None)
            or says_unsupported
            or _KNOWN_CONCEPT_RE.search(user_text) is not None
        )
        if not concept_not_supported:
            return proposal

        resolved_symbol = symbol or proposal.interpreted.symbol
        if not resolved_symbol:
            return StrategyProposal(
                approved=False, stage_reached="clarification", missing_field="symbol",
                interpreted=proposal.interpreted,
                message=(
                    "Which pair would you like to trade? Mention it explicitly "
                    "(e.g. 'buy or sell euro based on fair value gaps')."
                ),
            )

        resolved_timeframe = timeframe or proposal.interpreted.timeframe
        if not resolved_timeframe:
            return StrategyProposal(
                approved=False, stage_reached="clarification", missing_field="timeframe",
                interpreted=proposal.interpreted,
                message="Which timeframe should I use? (e.g. M1, M5, M15, H1, H4)",
            )

        dynamic_request = dict(
            user_text=user_text, symbol=resolved_symbol, mt5_common_path=mt5_common_path, timeframe=resolved_timeframe,
            sl_points=sl_points if sl_points is not None else 300,
            tp_points=tp_points if tp_points is not None else 600,
            max_trades_day=max_trades_day, cooldown_min=cooldown_min, min_risk_reward=min_risk_reward,
            max_daily_loss=max_daily_loss,
        )
        proposal = propose_dynamic_strategy(**dynamic_request, **dynamic_kwargs)
        proposal.request = dynamic_request

    if proposal.approved:
        proposal = _attach_market_context(proposal, mt5_common_path, timeframe=proposal.effective_timeframe or "H1")

    return proposal


def propose_strategy_with_fallback(*args, **kwargs) -> StrategyProposal:
    """Same as before, plus: records how long each agent took so the UI can show it."""
    _TIMING.d = {}
    proposal = _propose_with_fallback_inner(*args, **kwargs)
    proposal.timings = dict(getattr(_TIMING, "d", {}))
    return proposal


_MAX_REFINE_ROUNDS = 5


def _feedback_text(old, flags):
    points, candles = old.backtest["points"], old.backtest.get("candles") or []
    lines = []
    for f in flags[:20]:
        k = f["index"]
        if not 0 <= k < len(points):
            continue
        p = points[k]
        ohlc = candles[k] if k < len(candles) else None
        shape = f" (open {ohlc[0]}, high {ohlc[1]}, low {ohlc[2]}, close {ohlc[3]})" if ohlc else ""
        lines.append(f"- candle at {p['time']}{shape}: your code returned {p['signal']}, the user says it should be {f['expected']}")
    return (
        "The user checked your strategy on real recent candles and says these signals are WRONG:\n" + "\n".join(lines)
        + "\nRewrite the whole strategy so it gives the signal the user expects on these candles, while still following "
          "every rule in the knowledge base and the system rules. Do NOT hard-code times or prices: the logic must work "
          "on any candle. Return only the code."
    )


def refine_dynamic_proposal(old, flags, mt5_common_path):
    """The user flagged candles whose signal is wrong: run the Dynamic Strategy Agent again with that feedback."""
    req = getattr(old, "request", None)
    if not req or not old.generated_code or not old.backtest or not old.backtest.get("points"):
        raise ValueError("Only generated strategies that were tested on real candles can be corrected.")
    clean = [f for f in flags if f.get("expected") in ("BUY", "SELL", "HOLD") and 0 <= f.get("index", -1) < len(old.backtest["points"])
             and old.backtest["points"][f["index"]]["signal"] != f["expected"]]
    if not clean:
        raise ValueError("Flag at least one candle with a signal different from the one it got.")
    round_no = ((getattr(old, "refinement", None) or {}).get("round", 0)) + 1
    if round_no > _MAX_REFINE_ROUNDS:
        raise ValueError(f"Stopped after {_MAX_REFINE_ROUNDS} correction rounds. Describe the strategy in more detail instead.")

    _TIMING.d = {}
    proposal = propose_dynamic_strategy(feedback={"previous_code": old.generated_code, "notes": _feedback_text(old, clean)}, **req)
    proposal.request = req

    # Writing the flagged times or prices into the code would "pass" without fixing anything.
    points = old.backtest["points"]
    if proposal.generated_code:
        for f in clean:
            p = points[f["index"]]
            if p["time"][:16] in proposal.generated_code or str(p["close"]) in proposal.generated_code:
                return StrategyProposal(approved=False, stage_reached="codegen", request=req,
                                         message="The rewritten code hard-codes a flagged candle's time or price instead of fixing the logic, so it was rejected. Flag again to retry.")
    if proposal.approved:
        proposal = _attach_market_context(proposal, mt5_common_path, timeframe=proposal.effective_timeframe or "H1")
    proposal.timings = dict(getattr(_TIMING, "d", {}))

    now = {p["time"]: p["signal"] for p in (proposal.backtest or {}).get("points", [])}
    report = []
    for f in clean:
        p = points[f["index"]]
        got = now.get(p["time"])
        report.append({"time": p["time"], "close": p["close"], "expected": f["expected"], "was": p["signal"], "now": got,
                       "fixed": None if got is None else got == f["expected"]})
    proposal.refinement = {"round": round_no, "flags": report, "fixed": sum(1 for r in report if r["fixed"]), "total": len(report)}
    return proposal


def deploy_proposal(proposal, user, algo_name, mt5_common_path, initial_signal="HOLD", timeframe="PERIOD_H1"):
    if not proposal.approved:
        return PipelineResult(success=False, stage_reached=proposal.stage_reached,
                               message="Cannot deploy an unapproved proposal: " + proposal.message)

    effective_timeframe = proposal.effective_timeframe or timeframe

    # Only override SignalConfig's own defaults when the proposal actually
    # carries a value — same pattern as effective_timeframe. Previously these
    # silently fell back to class defaults regardless of what was validated.
    signal_kwargs = {}
    if proposal.effective_sl_points is not None:
        signal_kwargs["sl_points"] = proposal.effective_sl_points
    if proposal.effective_tp_points is not None:
        signal_kwargs["tp_points"] = proposal.effective_tp_points
    if proposal.effective_max_trades_day is not None:
        signal_kwargs["max_trades_day"] = proposal.effective_max_trades_day
    if proposal.effective_cooldown_min is not None:
        signal_kwargs["cooldown_min"] = proposal.effective_cooldown_min

    # Same values go into the registry entry, because the live loop rebuilds the config from it.
    entry_overrides = dict(
        sl_points=proposal.effective_sl_points, tp_points=proposal.effective_tp_points,
        max_trades_day=proposal.effective_max_trades_day, cooldown_min=proposal.effective_cooldown_min,
        max_daily_loss=proposal.effective_max_daily_loss,
    )

    call = proposal.strategy_call
    final_lot = proposal.final_lot

    if call["strategy"] == "dynamic":
        symbol = call["symbol"]
        cfg = SignalConfig(user=user, algo=algo_name, symbol=symbol, signal=initial_signal, lot=final_lot, **signal_kwargs)
        path = write_config(cfg, mt5_common_path)

        save_entry(AlgoRegistryEntry(
            user=user, algo=algo_name, symbol=symbol, timeframe=effective_timeframe,
            strategy="dynamic", params={}, lot=final_lot,
            generated_code=proposal.generated_code, **entry_overrides,
        ))

        return PipelineResult(
            success=True, stage_reached="deployed", validation=proposal.validation, config_path=path,
            message=f"Deployed custom generated strategy on {symbol}, lot={final_lot}",
        )

    interpreted = proposal.interpreted
    cfg = SignalConfig(user=user, algo=algo_name, symbol=interpreted.symbol, signal=initial_signal, lot=final_lot, **signal_kwargs)
    path = write_config(cfg, mt5_common_path)

    save_entry(AlgoRegistryEntry(
        user=user, algo=algo_name, symbol=interpreted.symbol, timeframe=effective_timeframe,
        strategy=call["strategy"], params=call["params"], lot=final_lot, **entry_overrides,
    ))

    return PipelineResult(
        success=True, stage_reached="deployed",
        interpreted=interpreted, validation=proposal.validation, config_path=path,
        message=f"Deployed: {call['strategy']} on {interpreted.symbol}, lot={final_lot}",
    )


def run_pipeline(user_text, user, algo_name, mt5_common_path, initial_signal="HOLD", timeframe="PERIOD_H1"):
    proposal = propose_strategy(user_text)
    if not proposal.approved:
        return PipelineResult(success=False, stage_reached=proposal.stage_reached, message=proposal.message,
                               interpreted=proposal.interpreted, validation=proposal.validation)
    return deploy_proposal(proposal, user, algo_name, mt5_common_path, initial_signal, timeframe)


def _test_parameter_overrides():
    """New: max_trades_day, cooldown_min, sl_points, tp_points, min_risk_reward
    all flow from propose_strategy_with_fallback through to the actual
    deployed config file, not just sit unused."""
    import tempfile
    from unittest.mock import patch
    from interpreter_agent import InterpretedStrategy

    good = InterpretedStrategy(
        symbol="EURUSD", timeframe="M15", strategy="rsi_ema",
        params={"rsi_period": 14, "rsi_buy": 30, "rsi_sell": None, "use_trend": None,
                "ema_fast": None, "ema_slow": None, "fast": None, "slow": None,
                "signal": None, "lookback": None, "volume_confirm": None, "volume_multiplier": None},
        lot_size=0.1, risk_level="moderate", confidence=0.9, clarification_needed=None,
    )
    with patch("interpreter_agent.interpret", return_value=good), \
         patch(f"{__name__}.get_live_ohlc") as mock_ohlc, \
         patch("market_context.get_market_context", return_value={
             "sentiment": {"label": "NEUTRAL", "polarity": 0.0, "articles_scored": 0},
             "ml_bias": {"direction": "FLAT", "confidence": 0.5},
             "ml_backtest_accuracy": None, "ml_training_note": "n/a",
         }):
        with tempfile.TemporaryDirectory() as tmp:
            proposal = propose_strategy_with_fallback(
                "buy euro on M15 when rsi is oversold", Path(tmp),
                sl_points=150, tp_points=450, max_trades_day=5, cooldown_min=10, min_risk_reward=2.5,
            )
            assert proposal.approved, proposal.message
            assert "SL: 150 points (custom)" in proposal.summary
            assert "Max trades/day: 5 (custom)" in proposal.summary
            print("PASS: overrides show up in the proposal summary")

            result = deploy_proposal(proposal, user="om", algo_name="override_test", mt5_common_path=Path(tmp))
            assert result.success

            config_text = (Path(tmp) / "om_override_test.txt").read_text()
            assert "sl_points=150" in config_text
            assert "tp_points=450" in config_text
            assert "max_trades_day=5" in config_text
            assert "cooldown_min=10" in config_text
            print("PASS: overrides actually written into the deployed config file, not defaults")
            print(config_text)

    # A poorly-chosen SL/TP combo should still be rejected by the validator,
    # even with custom values — overrides don't bypass safety checks.
    with patch("interpreter_agent.interpret", return_value=good):
        with tempfile.TemporaryDirectory() as tmp:
            bad = propose_strategy_with_fallback(
                "buy euro on M15 when rsi is oversold", Path(tmp),
                sl_points=300, tp_points=200,  # RR = 0.67, below any sane minimum
            )
            assert not bad.approved and bad.stage_reached == "validator"
            print("PASS: bad custom SL/TP still correctly rejected by the validator ->", bad.message)

    # No overrides given at all -> behaves exactly as before (defaults apply)
    with patch("interpreter_agent.interpret", return_value=good), \
         patch(f"{__name__}.get_live_ohlc") as mock_ohlc2, \
         patch("market_context.get_market_context", return_value={
             "sentiment": {"label": "NEUTRAL", "polarity": 0.0, "articles_scored": 0},
             "ml_bias": {"direction": "FLAT", "confidence": 0.5},
             "ml_backtest_accuracy": None, "ml_training_note": "n/a",
         }):
        with tempfile.TemporaryDirectory() as tmp:
            proposal2 = propose_strategy_with_fallback("buy euro on M15 when rsi is oversold", Path(tmp))
            assert proposal2.approved
            result2 = deploy_proposal(proposal2, user="om", algo_name="no_override_test", mt5_common_path=Path(tmp))
            config_text2 = (Path(tmp) / "om_no_override_test.txt").read_text()
            assert "cooldown_min=1" in config_text2  # class default, untouched
            assert "max_trades_day=3" in config_text2  # class default, untouched
            print("PASS: no overrides given -> falls back to existing defaults exactly as before")


def _test_pipeline_wiring():
    import tempfile
    from unittest.mock import patch
    from interpreter_agent import InterpretedStrategy

    good_result = InterpretedStrategy(
        symbol="XAUUSD", timeframe="H1", strategy="rsi_ema",
        params={"rsi_period": 14, "rsi_buy": 30, "rsi_sell": None, "use_trend": None,
                "ema_fast": None, "ema_slow": None, "fast": None, "slow": None,
                "signal": None, "lookback": None, "volume_confirm": None, "volume_multiplier": None},
        lot_size=0.05, risk_level="conservative", confidence=0.9, clarification_needed=None,
    )

    with patch("interpreter_agent.interpret", return_value=good_result):
        proposal = propose_strategy("buy gold when RSI is oversold, tight stop, small size")
        assert proposal.approved
        print("PASS: propose_strategy produced an approved proposal with summary:")
        print(proposal.summary)
        print()

        with tempfile.TemporaryDirectory() as tmp:
            result = deploy_proposal(proposal, user="om", algo_name="gold_swing", mt5_common_path=Path(tmp))
            assert result.success
            print("PASS: deploy_proposal deployed after separate confirmation step ->", result.message)

    with tempfile.TemporaryDirectory() as tmp, patch("interpreter_agent.interpret", return_value=good_result):
        result = run_pipeline("buy gold when RSI is oversold, tight stop, small size", "om", "gold_swing2", Path(tmp))
        assert result.success
        print("PASS: run_pipeline convenience wrapper still works ->", result.message)

    unclear_result = InterpretedStrategy(
        symbol="XAUUSD", timeframe="H1", strategy="breakout", params={},
        lot_size=0.1, risk_level="moderate", confidence=0.3,
        clarification_needed="Mentioned 'order block' — not a supported strategy yet.",
    )
    with patch("interpreter_agent.interpret", return_value=unclear_result):
        proposal = propose_strategy("buy at the order block")
        assert not proposal.approved
        print("PASS: unclear instruction correctly stopped at proposal stage ->", proposal.message)

        with tempfile.TemporaryDirectory() as tmp:
            result = deploy_proposal(proposal, user="om", algo_name="test", mt5_common_path=Path(tmp))
            assert not result.success
            print("PASS: deploy_proposal correctly refuses an unapproved proposal ->", result.message)

    _test_dynamic_pipeline_wiring()


def _test_dynamic_pipeline_wiring():
    import tempfile
    from unittest.mock import patch, MagicMock
    from dynamic_strategy import GeneratedStrategy
    from interpreter_agent import InterpretedStrategy
    import pandas as pd

    fake_df = pd.DataFrame({
        "time": pd.date_range("2026-01-01", periods=60, freq="h"),
        "open": [2000.0] * 60, "high": [2005.0] * 60,
        "low": [1995.0] * 60, "close": [2002.0] * 60,
        "tick_volume": [500] * 60,
    })
    fake_generated = GeneratedStrategy(success=True, code="def strategy(df, rsi, ema, macd):\n    return 'HOLD'")

    with patch(f"{__name__}.generate_strategy_code", return_value=fake_generated), \
         patch(f"{__name__}.get_live_ohlc", return_value=fake_df), \
         patch(f"{__name__}.backtest_generated_strategy", return_value={"BUY": 3, "SELL": 2, "HOLD": 10, "ERROR": 0}):

        with tempfile.TemporaryDirectory() as tmp:
            proposal = propose_dynamic_strategy(
                "buy or sell gold based on fair value gaps", symbol="XAUUSD",
                mt5_common_path=Path(tmp), lot_size=0.05, risk_level="conservative",
            )
            assert proposal.approved, proposal.message
            assert proposal.strategy_call["strategy"] == "dynamic"
            print("PASS: propose_dynamic_strategy produced an approved proposal ->")
            print(proposal.summary)
            print()

            result = deploy_proposal(proposal, user="om", algo_name="fvg_gold", mt5_common_path=Path(tmp))
            assert result.success
            print("PASS: deploy_proposal wrote a dynamic entry ->", result.message)

            from algo_registry import load_all_entries
            entries = load_all_entries()
            saved = [e for e in entries if e.algo == "fvg_gold"]
            assert len(saved) == 1 and saved[0].strategy == "dynamic" and saved[0].generated_code
            print("PASS: registry entry stored generated_code correctly")

        with patch(f"{__name__}.generate_strategy_code", return_value=GeneratedStrategy(success=False, error="bad output")):
            with tempfile.TemporaryDirectory() as tmp:
                bad_proposal = propose_dynamic_strategy("nonsense request", "XAUUSD", Path(tmp))
                assert not bad_proposal.approved and bad_proposal.stage_reached == "codegen"
                print("PASS: codegen failure correctly stops the proposal ->", bad_proposal.message)

    unclear = InterpretedStrategy(
        symbol="XAUUSD", timeframe="H1", strategy="breakout", params={}, lot_size=0.1, risk_level="moderate",
        confidence=0.3, clarification_needed="Mentioned 'fair value gap' — not a supported strategy yet.",
    )
    with patch("interpreter_agent.interpret", return_value=unclear), \
         patch(f"{__name__}.generate_strategy_code", return_value=fake_generated), \
         patch(f"{__name__}.get_live_ohlc", return_value=fake_df), \
         patch(f"{__name__}.backtest_generated_strategy", return_value={"BUY": 1, "SELL": 1, "HOLD": 10, "ERROR": 0}):
        with tempfile.TemporaryDirectory() as tmp:
            result = propose_strategy_with_fallback("buy gold on fair value gap", Path(tmp))
            assert result.approved and result.strategy_call["strategy"] == "dynamic"
            print("PASS: fallback correctly routed an unsupported concept to dynamic generation")

    _test_market_context_attachment()

    ambiguous_but_known = InterpretedStrategy(
        symbol="XAUUSD", timeframe="H1", strategy="rsi_ema",
        params={"rsi_period": 14, "rsi_buy": 30, "rsi_sell": None, "use_trend": None,
                "ema_fast": None, "ema_slow": None, "fast": None, "slow": None,
                "signal": None, "lookback": None, "volume_confirm": None, "volume_multiplier": None},
        lot_size=0.1, risk_level="moderate", confidence=0.4, clarification_needed=None,
    )
    with patch("interpreter_agent.interpret", return_value=ambiguous_but_known), \
         patch(f"{__name__}.generate_strategy_code") as mock_gen:
        with tempfile.TemporaryDirectory() as tmp:
            result = propose_strategy_with_fallback("buy gold sometime maybe", Path(tmp))
            assert not result.approved
            mock_gen.assert_not_called()
            print("PASS: generic low confidence did NOT trigger a dynamic codegen call")

    _test_clarification_workflow()


def _test_clarification_workflow():
    import tempfile
    from unittest.mock import patch

    missing_symbol = InterpretedStrategy(
        symbol="", timeframe="H1", strategy="rsi_ema",
        params={"rsi_period": 14, "rsi_buy": 30, "rsi_sell": None, "use_trend": None,
                "ema_fast": None, "ema_slow": None, "fast": None, "slow": None,
                "signal": None, "lookback": None, "volume_confirm": None, "volume_multiplier": None},
        lot_size=0.1, risk_level="moderate", confidence=0.3,
        clarification_needed="Which pair would you like to trade?", missing_field="symbol",
    )
    with patch("interpreter_agent.interpret", return_value=missing_symbol), \
         patch(f"{__name__}.generate_strategy_code") as mock_gen:
        with tempfile.TemporaryDirectory() as tmp:
            result = propose_strategy_with_fallback("buy when rsi is oversold", Path(tmp))
            assert not result.approved
            assert result.stage_reached == "clarification"
            assert result.missing_field == "symbol"
            mock_gen.assert_not_called()
            print("PASS: missing symbol asks directly, no codegen call ->", result.message)

    missing_timeframe = InterpretedStrategy(
        symbol="EURUSD", timeframe=None, strategy="rsi_ema",
        params={"rsi_period": 14, "rsi_buy": 30, "rsi_sell": None, "use_trend": None,
                "ema_fast": None, "ema_slow": None, "fast": None, "slow": None,
                "signal": None, "lookback": None, "volume_confirm": None, "volume_multiplier": None},
        lot_size=0.1, risk_level="moderate", confidence=0.3,
        clarification_needed="Which timeframe should I use?", missing_field="timeframe",
    )
    with patch("interpreter_agent.interpret", return_value=missing_timeframe), \
         patch(f"{__name__}.generate_strategy_code") as mock_gen:
        with tempfile.TemporaryDirectory() as tmp:
            result = propose_strategy_with_fallback("buy euro when rsi is oversold", Path(tmp))
            assert not result.approved
            assert result.stage_reached == "clarification"
            assert result.missing_field == "timeframe"
            mock_gen.assert_not_called()
            print("PASS: missing timeframe asks directly, no codegen call ->", result.message)

    good = InterpretedStrategy(
        symbol="EURUSD", timeframe="M15", strategy="rsi_ema",
        params={"rsi_period": 14, "rsi_buy": 30, "rsi_sell": None, "use_trend": None,
                "ema_fast": None, "ema_slow": None, "fast": None, "slow": None,
                "signal": None, "lookback": None, "volume_confirm": None, "volume_multiplier": None},
        lot_size=0.1, risk_level="moderate", confidence=0.9, clarification_needed=None,
    )
    with patch("interpreter_agent.interpret", return_value=good), \
         patch(f"{__name__}.get_live_ohlc") as mock_ohlc, \
         patch("market_context.get_market_context", return_value={
             "sentiment": {"label": "NEUTRAL", "polarity": 0.0, "articles_scored": 0},
             "ml_bias": {"direction": "FLAT", "confidence": 0.5},
             "ml_backtest_accuracy": None, "ml_training_note": "not enough history",
         }):
        with tempfile.TemporaryDirectory() as tmp:
            proposal = propose_strategy_with_fallback("buy euro on M15 when rsi is oversold", Path(tmp))
            assert proposal.approved
            assert proposal.effective_timeframe == "M15"

            result = deploy_proposal(proposal, user="om", algo_name="m15_test", mt5_common_path=Path(tmp))
            assert result.success

            from algo_registry import load_all_entries
            saved = [e for e in load_all_entries() if e.algo == "m15_test"]
            assert saved[0].timeframe == "M15", f"expected M15, got {saved[0].timeframe}"
            print("PASS: deployed entry uses the actually-extracted timeframe (M15), not a hardcoded default")


def _test_market_context_attachment():
    import tempfile
    from unittest.mock import patch
    import pandas as pd

    fake_df = pd.DataFrame({
        "time": pd.date_range("2026-01-01", periods=400, freq="h"),
        "open": [1.08] * 400, "high": [1.081] * 400, "low": [1.079] * 400,
        "close": [1.0805] * 400, "tick_volume": [500] * 400,
    })
    fake_ctx = {
        "sentiment": {"label": "BULLISH", "polarity": 0.3, "articles_scored": 5},
        "ml_bias": {"direction": "UP", "confidence": 0.62},
        "ml_backtest_accuracy": 0.55,
        "ml_training_note": None,
    }
    good = InterpretedStrategy(symbol="EURUSD", timeframe="H1", strategy="rsi_ema", params={"rsi_period": 14, "rsi_buy": 30},
                                 lot_size=0.1, risk_level="moderate", confidence=0.9, clarification_needed=None)
    with patch("interpreter_agent.interpret", return_value=good), \
         patch(f"{__name__}.get_live_ohlc", return_value=fake_df), \
         patch("market_context.get_market_context", return_value=fake_ctx):
        with tempfile.TemporaryDirectory() as tmp:
            result = propose_strategy_with_fallback("buy euro when rsi oversold", Path(tmp))
            assert result.approved
            assert "Market Context" in result.summary and "BULLISH" in result.summary
            print("PASS: market context attached to an approved proposal ->")
            print(result.summary)

    with patch("interpreter_agent.interpret", return_value=good), \
         patch(f"{__name__}.get_live_ohlc", side_effect=FileNotFoundError("no csv")):
        with tempfile.TemporaryDirectory() as tmp:
            result = propose_strategy_with_fallback("buy euro when rsi oversold", Path(tmp))
            assert result.approved
            assert "unavailable" in result.summary
            print("PASS: market context failure does not block an approved proposal")


if __name__ == "__main__":
    _test_pipeline_wiring()
    print()
    print("=== Parameter override tests ===")
    _test_parameter_overrides()