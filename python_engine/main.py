import time
from pathlib import Path

from live_data import get_live_ohlc
from signal_engine import STRATEGY_REGISTRY
from config_writer import SignalConfig, write_config
from algo_registry import load_all_entries
from dynamic_strategy import _execute_generated_strategy
from risk_guard import check_daily_loss, price_data_stale, server_today

MT5_COMMON_PATH = Path(
    "/Users/om/Library/Application Support/net.metaquotes.wine.metatrader5/"
    "drive_c/users/user/AppData/Roaming/MetaQuotes/Terminal/Common/Files/"
)

EVAL_INTERVAL_SECONDS = 60


STALE_DELETED_AFTER_SECONDS = 10


def remove_stale_deleted_configs(mt5_common_path, live_algo_files, min_age_seconds=STALE_DELETED_AFTER_SECONDS):
    """Removes config files stuck with deleted=true (the EA has had plenty of time to see the flag).
    Never touches an algo that is still in the registry, a config the EA only just received, or any
    file that is not an algo config."""
    import time
    removed = []
    for f in mt5_common_path.glob("*.txt"):
        if f.name in live_algo_files:
            continue
        try:
            if time.time() - f.stat().st_mtime < min_age_seconds:
                continue
            lines = f.read_text(encoding="ascii", errors="ignore").splitlines()
        except OSError:
            continue
        fields = dict(line.split("=", 1) for line in lines if "=" in line)
        if fields.get("deleted") == "true" and "user" in fields and "algo" in fields:
            try:
                f.unlink()
                removed.append(f.name)
            except OSError:
                pass
    return removed


def evaluate_entry(entry, df=None) -> str:
    if df is None:
        try:
            df = get_live_ohlc(entry.symbol, entry.timeframe, MT5_COMMON_PATH, bars=300)
        except FileNotFoundError as e:
            return f"ERROR: {e}"

    if entry.strategy == "dynamic":
        if not entry.generated_code:
            return "ERROR: dynamic entry has no generated_code stored"
        try:
            return _execute_generated_strategy(entry.generated_code, df)
        except Exception as e:
            # A sandboxed strategy failing at runtime (e.g. timeout) should
            # never take down the whole eval loop — treat it like any other
            # per-entry error and keep evaluating the rest.
            return f"ERROR: {type(e).__name__}: {e}"

    if entry.strategy not in STRATEGY_REGISTRY:
        return f"ERROR: unknown strategy '{entry.strategy}'"
    strategy_fn = STRATEGY_REGISTRY[entry.strategy]
    return strategy_fn(df, **entry.params)


def run_once():
    entries = load_all_entries()
    for name in remove_stale_deleted_configs(MT5_COMMON_PATH, {f"{e.user}_{e.algo}.txt" for e in entries}):
        print(f"[cleanup] removed stale deleted config {name}")
    if not entries:
        print("No deployed algos found in registry yet.")
        return
    for entry in entries:
        if not entry.active:
            print(f"[{entry.user}/{entry.algo}] skipped (paused)")
            continue
        try:
            df = get_live_ohlc(entry.symbol, entry.timeframe, MT5_COMMON_PATH, bars=300)
        except FileNotFoundError as e:
            print(f"[{entry.user}/{entry.algo}] ERROR: {e}")
            continue
        signal = evaluate_entry(entry, df)
        if signal.startswith("ERROR"):
            print(f"[{entry.user}/{entry.algo}] {signal}")
            continue

        # Frozen price file (MT5 closed or asleep, DataExporter stopped): hold instead of trading on old prices.
        note = ""
        stale, age = price_data_stale(entry, MT5_COMMON_PATH)
        if stale:
            signal = "HOLD"
            note = f"  [STALE PRICE DATA: file last updated {age:.0f} min ago, holding. Is MT5 open and DataExporter running?]"

        # Daily max-loss guard: once today's realized loss reaches the limit, no new entries until tomorrow.
        if entry.max_daily_loss:
            status = check_daily_loss(entry, MT5_COMMON_PATH, server_today(df))
            if status.warning:
                print(f"[{entry.user}/{entry.algo}] daily-loss guard warning: {status.warning}")
            if status.hit:
                signal = "HOLD"
                note += f"  [DAILY LOSS LIMIT HIT: {status.pnl_today:+.2f} <= -{status.limit:.2f}, holding until the next day]"

        # Rebuild the config WITH the user's saved overrides. Without them every tick silently reset
        # SL/TP/max-trades/cooldown to defaults.
        cfg = SignalConfig(
            user=entry.user, algo=entry.algo, symbol=entry.symbol, signal=signal, lot=entry.lot,
            **entry.config_overrides(),
        )
        path = write_config(cfg, MT5_COMMON_PATH)
        print(f"[{cfg.signal_time}] {entry.user}/{entry.algo} ({entry.symbol}, {entry.strategy}) -> {signal}  (wrote {path.name}){note}")


if __name__ == "__main__":
    print(f"Starting dynamic evaluation loop, checking every {EVAL_INTERVAL_SECONDS}s. Ctrl+C to stop.")
    while True:
        try:
            run_once()
        except Exception as e:
            print(f"ERROR in eval loop: {e}")
        time.sleep(EVAL_INTERVAL_SECONDS)