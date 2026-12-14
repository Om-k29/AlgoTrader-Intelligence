import json
from pathlib import Path
from dataclasses import dataclass, asdict

REGISTRY_DIR = Path(__file__).parent / "deployed_strategies"


@dataclass
class AlgoRegistryEntry:
    user: str
    algo: str
    symbol: str
    timeframe: str
    strategy: str
    params: dict
    lot: float
    # Only set when strategy == "dynamic" — the actual generated code to run
    # through the sandbox each evaluation cycle, instead of a STRATEGY_REGISTRY lookup.
    generated_code: str = None
    active: bool = True
    # User overrides chosen at deploy time. None = "use SignalConfig's default". They MUST live here:
    # the live loop rebuilds each config file from this entry every tick, so anything not stored
    # here is silently reset to defaults within a minute of deploying.
    sl_points: int = None
    tp_points: int = None
    max_trades_day: int = None
    cooldown_min: int = None
    # Realized loss (account currency) that stops new entries for the rest of the day. None = off.
    max_daily_loss: float = None

    def config_overrides(self) -> dict:
        """Only the overrides the user actually set, ready to pass to SignalConfig(**...)."""
        fields = {
            "sl_points": self.sl_points, "tp_points": self.tp_points,
            "max_trades_day": self.max_trades_day, "cooldown_min": self.cooldown_min,
        }
        return {k: v for k, v in fields.items() if v is not None}


def save_entry(entry: AlgoRegistryEntry) -> Path:
    REGISTRY_DIR.mkdir(exist_ok=True)
    path = REGISTRY_DIR / f"{entry.user}_{entry.algo}.json"
    path.write_text(json.dumps(asdict(entry), indent=2))
    return path


def load_all_entries() -> list:
    if not REGISTRY_DIR.exists():
        return []
    entries = []
    for f in REGISTRY_DIR.glob("*.json"):
        data = json.loads(f.read_text())
        entries.append(AlgoRegistryEntry(**data))
    return entries


def delete_entry(user: str, algo: str) -> None:
    path = REGISTRY_DIR / f"{user}_{algo}.json"
    if path.exists():
        path.unlink()