from pathlib import Path
import pandas as pd
from historical_data import get_ohlc_from_csv


def _normalize_timeframe(timeframe: str) -> str:
    """MT5's DataExporter.mq5 always writes files using MQL5's EnumToString
    format (e.g. 'PERIOD_H1'), never the bare form ('H1'). Accept either so
    callers don't have to remember which one to pass."""
    tf = timeframe.upper()
    return tf if tf.startswith("PERIOD_") else f"PERIOD_{tf}"


def ohlc_path(symbol: str, timeframe: str, mt5_common_path: Path) -> Path:
    return mt5_common_path / f"{symbol}_{_normalize_timeframe(timeframe)}_ohlc.csv"


def get_live_ohlc(symbol: str, timeframe: str, mt5_common_path: Path, bars: int = 300) -> pd.DataFrame:
    filepath = ohlc_path(symbol, timeframe, mt5_common_path)
    if not filepath.exists():
        raise FileNotFoundError(
            f"{filepath} not found. Is DataExporter.mq5 attached to a {symbol} chart in MT5 and running?"
        )
    return get_ohlc_from_csv(filepath, bars=bars)