"""
One-command status check. Run it any time, and before the panel:   python3 check_system.py
Prints OK or FAIL for each piece, with the fix next to every FAIL.
"""
import json
import sys
import time
import urllib.request
from pathlib import Path

from algo_registry import load_all_entries
from main import MT5_COMMON_PATH
from risk_guard import price_file_age_minutes, stale_limit_minutes

LOOP_SILENT_AFTER_SECONDS = 180  # the live loop writes every 60 seconds


def check_entry(entry, mt5_path: Path, now: float):
    results = []
    age = price_file_age_minutes(entry, mt5_path, now)
    limit = stale_limit_minutes(entry.timeframe)
    if age is None:
        results.append((False, f"{entry.algo}: no price file for {entry.symbol} {entry.timeframe}. "
                               f"Attach DataExporter to a {entry.symbol} {entry.timeframe} chart."))
    elif age > limit:
        results.append((False, f"{entry.algo}: price file is {age:.0f} min old (limit {limit}). "
                               f"Is MT5 open and DataExporter running?"))
    else:
        results.append((True, f"{entry.algo}: prices fresh ({age:.0f} min old)"))

    if not entry.active:
        results.append((True, f"{entry.algo}: paused (no signals expected)"))
        return results
    cfg = mt5_path / f"{entry.user}_{entry.algo}.txt"
    if not cfg.exists():
        results.append((False, f"{entry.algo}: config file missing. Start main.py or deploy again."))
        return results
    fields = dict(line.split("=", 1) for line in cfg.read_text(errors="ignore").splitlines() if "=" in line)
    try:
        sig_age = now - int(fields.get("signal_time", "0"))
    except ValueError:
        sig_age = float("inf")
    if sig_age > LOOP_SILENT_AFTER_SECONDS:
        results.append((False, f"{entry.algo}: config not updated for {sig_age / 60:.0f} min. "
                               f"The live loop (main.py) is not running."))
    else:
        results.append((True, f"{entry.algo}: live loop writing signals (now {fields.get('signal', '?')})"))
    return results


def main() -> int:
    problems = 0

    def line(ok, text):
        nonlocal problems
        problems += 0 if ok else 1
        print(("  OK    " if ok else "  FAIL  ") + text)

    print("AlgoTrader status")
    try:
        with urllib.request.urlopen("http://localhost:8000/status", timeout=3) as r:
            data = json.load(r)
        line(True, "API running on port 8000")
        line(bool(data.get("openai_key_set")),
             "OpenAI key set in the API terminal" if data.get("openai_key_set")
             else "OpenAI key missing in the API terminal. Set OPENAI_API_KEY, then restart the API.")
    except Exception:
        line(False, "API not reachable on port 8000. Start it (start_all.command).")

    line(MT5_COMMON_PATH.exists(), "MT5 Common Files folder found" if MT5_COMMON_PATH.exists()
         else "MT5 Common Files folder not found. Open MT5 once and check the path in main.py.")

    entries = load_all_entries()
    if not entries:
        print("  --    no algos deployed yet")
    now = time.time()
    for e in entries:
        for ok, text in check_entry(e, MT5_COMMON_PATH, now):
            line(ok, text)

    print("\nStill check by eye in MT5: Algo Trading button green, smiley face on the chart.")
    print("ALL GOOD" if problems == 0 else f"{problems} problem(s). Fix the FAIL lines, then run this again.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
