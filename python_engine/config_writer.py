import time
from dataclasses import dataclass, asdict, field
from pathlib import Path


@dataclass
class SignalConfig:
    user: str
    algo: str
    symbol: str
    signal: str  # "BUY" | "SELL" | "HOLD"
    lot: float = 0.10
    use_sl: bool = True
    sl_points: int = 300
    use_tp: bool = True
    tp_points: int = 600
    max_trades_day: int = 3
    cooldown_min: int = 1
    demo_mode: bool = True
    active: bool = True
    deleted: bool = False
    signal_time: int = field(init=False, default=0)

    def __post_init__(self):
        if self.signal not in ("BUY", "SELL", "HOLD"):
            raise ValueError(f"signal must be BUY/SELL/HOLD, got {self.signal!r}")
        self.signal_time = int(time.time())


def write_config(cfg: SignalConfig, mt5_common_path: Path) -> Path:
    filename = f"{cfg.user}_{cfg.algo}.txt"
    filepath = mt5_common_path / filename
    lines = []
    for key, value in asdict(cfg).items():
        if isinstance(value, bool):
            value = "true" if value else "false"
        lines.append(f"{key}={value}")
    filepath.write_text("\n".join(lines), encoding="ascii")
    return filepath