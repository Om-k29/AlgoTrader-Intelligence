"""
Daily max-loss guard.

Reads the per-algo trade log the MT5 EA already writes (<user>_<algo>_trades.csv, with `time` and
`profit` columns, the same file the Analytics tab uses) and answers one question: has this algo
already lost its daily limit today? If so the live loop forces HOLD, so no NEW entries open until
the next day. It recomputes from the file every tick, so there is no state to reset.

Notes:
- Realized P&L only (closed trades). An open position is bounded by its own stop loss.
- "Today" is the date of the latest bar from MT5, i.e. broker/server time, the same clock that stamps
  the trade log. That avoids any timezone guessing against your Mac's clock.
"""
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Optional

import time

import pandas as pd

from live_data import ohlc_path


@dataclass
class DailyLossStatus:
    limit: Optional[float]
    pnl_today: float
    hit: bool
    warning: Optional[str] = None


def trades_path(entry, mt5_common_path: Path) -> Path:
    return mt5_common_path / f"{entry.user}_{entry.algo}_trades.csv"


def server_today(df) -> date:
    """Date of the newest bar in the live OHLC frame (MT5 server time)."""
    return pd.Timestamp(df["time"].iloc[-1]).date()


def realized_pnl_today(csv_path: Path, today: date):
    """Returns (pnl, warning). pnl is 0.0 when there is nothing to sum."""
    if not csv_path.exists():
        return 0.0, None
    try:
        df = pd.read_csv(csv_path)
    except Exception as e:  # empty file, or the EA is mid-write
        return 0.0, f"could not read {csv_path.name}: {type(e).__name__}"
    if df.empty:
        return 0.0, None
    if "time" not in df.columns or "profit" not in df.columns:
        return 0.0, f"{csv_path.name} has no time/profit columns"

    # MT5 writes dates like 2026.10.03 14:25:10; normalise the date part so pandas parses it.
    times = pd.to_datetime(df["time"].astype(str).str.replace(".", "-", n=2, regex=False), errors="coerce")
    profits = pd.to_numeric(df["profit"], errors="coerce")
    unreadable = int(times.isna().sum())
    mask = (times.dt.date == today) & profits.notna()
    warning = f"{unreadable} trade row(s) have an unreadable time" if unreadable else None
    return float(profits[mask].sum()), warning


def check_daily_loss(entry, mt5_common_path: Path, today: date) -> DailyLossStatus:
    limit = entry.max_daily_loss
    pnl, warning = realized_pnl_today(trades_path(entry, mt5_common_path), today)
    hit = bool(limit) and limit > 0 and pnl <= -limit
    return DailyLossStatus(limit=limit, pnl_today=round(pnl, 2), hit=hit, warning=warning)


# ---- Frozen price data -------------------------------------------------------------------------
# If MT5 is closed, asleep, or DataExporter stopped, the price file stops changing. The live loop must
# not keep producing fresh-looking signals from old prices, so it holds until the file moves again.
TIMEFRAME_MINUTES = {
    "M1": 1, "M2": 2, "M3": 3, "M4": 4, "M5": 5, "M6": 6, "M10": 10, "M12": 12, "M15": 15, "M20": 20,
    "M30": 30, "H1": 60, "H2": 120, "H3": 180, "H4": 240, "H6": 360, "H8": 480, "H12": 720,
    "D1": 1440, "W1": 10080, "MN1": 43200,
}


def stale_limit_minutes(timeframe) -> int:
    """Generous on purpose (two full bars, at least 10 minutes) so a quiet market is never mistaken for a freeze."""
    tf = str(timeframe).upper().replace("PERIOD_", "")
    return max(10, 2 * TIMEFRAME_MINUTES.get(tf, 60))


def price_file_age_minutes(entry, mt5_common_path: Path, now: Optional[float] = None) -> Optional[float]:
    p = ohlc_path(entry.symbol, entry.timeframe, mt5_common_path)
    if not p.exists():
        return None
    return ((now if now is not None else time.time()) - p.stat().st_mtime) / 60.0


def price_data_stale(entry, mt5_common_path: Path, now: Optional[float] = None):
    """Returns (stale, age_minutes). A missing file is not judged here: get_live_ohlc already reports it."""
    age = price_file_age_minutes(entry, mt5_common_path, now)
    if age is None:
        return False, None
    return age > stale_limit_minutes(entry.timeframe), age
