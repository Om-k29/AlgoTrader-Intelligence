import pandas as pd
from pathlib import Path


def get_ohlc_from_csv(csv_path: Path, bars: int = 300) -> pd.DataFrame:
    df = pd.read_csv(csv_path)
    df.columns = [c.strip().lower() for c in df.columns]

    rename_map = {
        "date": "time", "datetime": "time", "timestamp": "time",
        "vol": "tick_volume", "volume": "tick_volume",
    }
    df = df.rename(columns={k: v for k, v in rename_map.items() if k in df.columns})

    required = {"time", "open", "high", "low", "close"}
    missing = required - set(df.columns)
    if missing:
        raise ValueError(f"CSV missing required columns: {missing}. Found: {list(df.columns)}")

    if "tick_volume" not in df.columns:
        df["tick_volume"] = 0

    df["time"] = pd.to_datetime(df["time"])
    df = df.sort_values("time").tail(bars).reset_index(drop=True)
    return df[["time", "open", "high", "low", "close", "tick_volume"]]