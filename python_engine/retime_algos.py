"""
One-off: switches every deployed algo's timeframe from H1 to M5, so the live
loop starts reading the faster CSV once DataExporter.mq5's input is changed
to PERIOD_M5. Run this once, not part of the regular pipeline.
"""
from algo_registry import load_all_entries, save_entry

entries = load_all_entries()
for e in entries:
    old = e.timeframe
    e.timeframe = "PERIOD_M1"
    save_entry(e)
    print(f"{e.user}_{e.algo}: {old} -> {e.timeframe}")

print(f"\nUpdated {len(entries)} entries.")