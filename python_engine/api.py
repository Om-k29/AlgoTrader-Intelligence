"""
Thin HTTP layer over orchestrator.py. Same propose -> confirm -> deploy
contract as chat_cli.py, just reachable from a browser/React frontend
instead of a terminal.

Run: uvicorn api:app --reload --port 8000
Docs (auto-generated): http://localhost:8000/docs
"""
import os
import uuid
import tempfile
from pathlib import Path
from typing import List, Optional

import pandas as pd
from fastapi import BackgroundTasks, FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from orchestrator import propose_strategy_with_fallback, deploy_proposal, refine_dynamic_proposal, StrategyProposal
from algo_registry import load_all_entries, save_entry, delete_entry
from live_data import get_live_ohlc
from risk_guard import check_daily_loss, server_today
from datetime import date as _date, timedelta
from config_writer import SignalConfig, write_config

MT5_COMMON_PATH = Path(
    "/Users/om/Library/Application Support/net.metaquotes.wine.metatrader5/"
    "drive_c/users/user/AppData/Roaming/MetaQuotes/Terminal/Common/Files/"
)
USER = "om"

app = FastAPI(title="AlgoTrader Intelligence API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_PROPOSALS: dict = {}


class ProposeRequest(BaseModel):
    text: str
    sl_points: Optional[int] = None
    tp_points: Optional[int] = None
    max_trades_day: Optional[int] = None
    cooldown_min: Optional[int] = None
    min_risk_reward: Optional[float] = None
    max_daily_loss: Optional[float] = None


class RefineFlag(BaseModel):
    index: int       # position of the candle in the test list shown in the UI
    expected: str    # what the user says the signal should have been: BUY, SELL or HOLD


class RefineRequest(BaseModel):
    proposal_id: str
    flags: List[RefineFlag]


class DeployRequest(BaseModel):
    proposal_id: str
    algo_name: str


def _backtest_for_ui(bt):
    """Candle times from MT5 are server time; show them in IST like the rest of the UI."""
    if not bt or not bt.get("points") or "candles" not in bt:
        return bt
    out = dict(bt)
    shown = _server_to_ist(pd.Series([p["time"] for p in bt["points"]]))
    out["points"] = [{**p, "time": shown.iloc[k], "timeServer": p["time"]} for k, p in enumerate(bt["points"])]
    return out


def _refinement_for_ui(r):
    if not r:
        return r
    shown = _server_to_ist(pd.Series([f["time"] for f in r["flags"]])) if r["flags"] else []
    return {**r, "flags": [{**f, "time": shown.iloc[k]} for k, f in enumerate(r["flags"])]}


def _proposal_to_dict(proposal_id: str, p: StrategyProposal) -> dict:
    return {
        "proposal_id": proposal_id,
        "approved": p.approved,
        "stage_reached": p.stage_reached,
        "message": p.message,
        "summary": p.summary,
        "final_lot": p.final_lot,
        "market_context": p.market_context,
        "grounding_sources": p.grounding_sources,
        "missing_field": p.missing_field,
        "validation": ({"approved": p.validation.approved, "adjusted_lot": p.validation.adjusted_lot,
                        "checks": getattr(p.validation, "checks", [])} if p.validation else None),
        "backtest": _backtest_for_ui(getattr(p, "backtest", None)),
        "refinement": _refinement_for_ui(getattr(p, "refinement", None)),
        "safety_scan": getattr(p, "safety_scan", None),
        "timings": getattr(p, "timings", None),
        "synthetic_checks": getattr(p, "synthetic_checks", None),
        "synthetic_attempts": getattr(p, "synthetic_attempts", None),
        "interpreted": ({"symbol": p.interpreted.symbol, "timeframe": p.interpreted.timeframe,
                         "strategy": p.interpreted.strategy, "params": p.interpreted.params,
                         "lot_size": p.interpreted.lot_size, "risk_level": p.interpreted.risk_level,
                         "confidence": p.interpreted.confidence} if p.interpreted else None),
    }


@app.post("/propose")
def propose(req: ProposeRequest):
    proposal = propose_strategy_with_fallback(
        req.text, MT5_COMMON_PATH,
        sl_points=req.sl_points, tp_points=req.tp_points,
        max_trades_day=req.max_trades_day, cooldown_min=req.cooldown_min,
        min_risk_reward=req.min_risk_reward, max_daily_loss=req.max_daily_loss,
    )
    proposal_id = str(uuid.uuid4())
    _PROPOSALS[proposal_id] = proposal
    return _proposal_to_dict(proposal_id, proposal)


@app.post("/refine")
def refine(req: RefineRequest):
    """The user flagged candles with a wrong signal: the Dynamic Strategy Agent runs again with those corrections."""
    old = _PROPOSALS.get(req.proposal_id)
    if old is None:
        raise HTTPException(status_code=404, detail="Unknown or expired proposal_id, run /propose again.")
    flags = [{"index": f.index, "expected": f.expected.upper()} for f in req.flags]
    try:
        proposal = refine_dynamic_proposal(old, flags, MT5_COMMON_PATH)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    proposal_id = str(uuid.uuid4())
    _PROPOSALS[proposal_id] = proposal
    return _proposal_to_dict(proposal_id, proposal)


@app.post("/deploy")
def deploy(req: DeployRequest):
    proposal = _PROPOSALS.get(req.proposal_id)
    if proposal is None:
        raise HTTPException(status_code=404, detail="Unknown or expired proposal_id — call /propose again.")
    if not proposal.approved:
        raise HTTPException(status_code=400, detail=f"Cannot deploy an unapproved proposal: {proposal.message}")

    result = deploy_proposal(proposal, user=USER, algo_name=req.algo_name, mt5_common_path=MT5_COMMON_PATH)
    del _PROPOSALS[req.proposal_id]
    return {"success": result.success, "stage_reached": result.stage_reached, "message": result.message}


@app.get("/algos")
def list_algos():
    entries = load_all_entries()
    return [
        {"user": e.user, "algo": e.algo, "symbol": e.symbol, "strategy": e.strategy, "lot": e.lot, "active": e.active,
         "maxDailyLoss": e.max_daily_loss}
        for e in entries
    ]


@app.patch("/algos/{algo}/toggle")
def toggle_algo(algo: str):
    entries = load_all_entries()
    entry = next((e for e in entries if e.algo == algo and e.user == USER), None)
    if entry is None:
        raise HTTPException(status_code=404, detail=f"No deployed algo named '{algo}'")

    entry.active = not entry.active
    save_entry(entry)

    cfg = SignalConfig(user=entry.user, algo=entry.algo, symbol=entry.symbol,
                        signal="HOLD", lot=entry.lot, active=entry.active, **entry.config_overrides())
    write_config(cfg, MT5_COMMON_PATH)

    return {"algo": algo, "active": entry.active}


EA_DELETE_GRACE_SECONDS = 3.0


def _remove_config_later(path: Path, delay: float = EA_DELETE_GRACE_SECONDS) -> None:
    """Same handshake the old Node app used: the EA sees deleted=true first, then the file goes away.
    Without this the deleted config stays on disk forever and the EA keeps logging
    'Removing deleted config' on every scan."""
    import time
    time.sleep(delay)
    path.unlink(missing_ok=True)


@app.delete("/algos/{algo}")
def delete_algo(algo: str, background_tasks: BackgroundTasks):
    entries = load_all_entries()
    entry = next((e for e in entries if e.algo == algo and e.user == USER), None)
    if entry is None:
        raise HTTPException(status_code=404, detail=f"No deployed algo named '{algo}'")

    cfg = SignalConfig(user=entry.user, algo=entry.algo, symbol=entry.symbol,
                        signal="HOLD", lot=entry.lot, active=False, deleted=True)
    path = write_config(cfg, MT5_COMMON_PATH)
    delete_entry(entry.user, entry.algo)
    background_tasks.add_task(_remove_config_later, path)

    return {"algo": algo, "deleted": True}


# MT5 stamps trades in the broker's SERVER time, not IST. Set this to your server's offset from UTC
# (MetaQuotes-Demo is UTC+2 in winter and UTC+3 in summer). IST is UTC+5:30.
# Times in Analytics look an hour off? Change the 3 below (or set the MT5_SERVER_UTC_OFFSET_HOURS variable).
MT5_SERVER_UTC_OFFSET_HOURS = float(os.environ.get("MT5_SERVER_UTC_OFFSET_HOURS", "3"))
IST_FROM_UTC = timedelta(hours=5, minutes=30)


def _server_to_ist(times: pd.Series) -> pd.Series:
    """MT5 time text like 2026.10.03 14:25:10 -> readable IST text. Unreadable values are left as they were."""
    raw = times.astype(str)
    parsed = pd.to_datetime(raw.str.replace(".", "-", n=2, regex=False), errors="coerce")
    ist = parsed - timedelta(hours=MT5_SERVER_UTC_OFFSET_HOURS) + IST_FROM_UTC
    return ist.dt.strftime("%d %b %Y, %I:%M:%S %p").where(parsed.notna(), raw)


def _daily_loss_info(algo: str) -> dict:
    """Today's realized P&L vs the algo's daily limit, for the Analytics tab."""
    entry = next((e for e in load_all_entries() if e.algo == algo and e.user == USER), None)
    if entry is None:
        return {"todayProfit": "0.00", "maxDailyLoss": None, "dailyLossHit": False}
    try:
        today = server_today(get_live_ohlc(entry.symbol, entry.timeframe, MT5_COMMON_PATH, bars=5))
    except Exception:
        today = _date.today()  # price export unavailable, fall back to the Mac's date
    status = check_daily_loss(entry, MT5_COMMON_PATH, today)
    return {"todayProfit": f"{status.pnl_today:.2f}", "maxDailyLoss": status.limit, "dailyLossHit": status.hit}


@app.get("/dashboard/{algo}")
def algo_dashboard(algo: str):
    filepath = MT5_COMMON_PATH / f"{USER}_{algo}_trades.csv"
    if not filepath.exists():
        raise HTTPException(status_code=404, detail=f"No trade log found for '{algo}' yet — it hasn't traded.")

    df = pd.read_csv(filepath)
    if df.empty:
        return {
            "totalTrades": 0, "wins": 0, "losses": 0, "buyTrades": 0, "sellTrades": 0,
            "winRate": "0.00", "netProfit": "0.00", "grossProfit": "0.00",
            "grossLoss": "0.00", "profitFactor": "0.00", "trades": [],
            **_daily_loss_info(algo),
        }

    if "time" in df.columns:
        df["timeServer"] = df["time"].astype(str)   # original MT5 time, kept for reference
        df["time"] = _server_to_ist(df["time"])      # what the UI shows

    wins = int((df["profit"] > 0).sum())
    losses = int((df["profit"] < 0).sum())
    total = len(df)
    net_profit = float(df["profit"].sum())
    gross_profit = float(df.loc[df["profit"] > 0, "profit"].sum())
    gross_loss = float(abs(df.loc[df["profit"] < 0, "profit"].sum()))
    profit_factor = (gross_profit / gross_loss) if gross_loss > 0 else (999.99 if gross_profit > 0 else 0)

    return {
        "totalTrades": total,
        "wins": wins,
        "losses": losses,
        "buyTrades": int((df["type"] == "BUY").sum()),
        "sellTrades": int((df["type"] == "SELL").sum()),
        "winRate": f"{(wins / total * 100):.2f}" if total else "0.00",
        "netProfit": f"{net_profit:.2f}",
        "grossProfit": f"{gross_profit:.2f}",
        "grossLoss": f"{gross_loss:.2f}",
        "profitFactor": f"{profit_factor:.2f}",
        "trades": df.iloc[::-1].to_dict(orient="records"),
        **_daily_loss_info(algo),
    }


@app.post("/knowledge/upload")
async def upload_knowledge(file: UploadFile = File(...)):
    from knowledge_base import add_document

    suffix = Path(file.filename).suffix.lower()
    if suffix not in (".pdf", ".txt"):
        raise HTTPException(status_code=400, detail="Only .pdf and .txt files are supported.")

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(await file.read())
        tmp_path = Path(tmp.name)

    try:
        chunks_added = add_document(tmp_path, source_name=file.filename)
    finally:
        tmp_path.unlink(missing_ok=True)

    if chunks_added == 0:
        raise HTTPException(status_code=400, detail="No extractable text found in that file.")

    return {"filename": file.filename, "chunks_added": chunks_added}


@app.get("/knowledge/documents")
def list_knowledge_documents():
    from knowledge_base import list_documents
    return list_documents()


@app.delete("/knowledge/documents/{source}")
def delete_knowledge_document(source: str):
    from knowledge_base import delete_document
    chunks_removed = delete_document(source)
    if chunks_removed == 0:
        raise HTTPException(status_code=404, detail=f"No document named '{source}' found.")
    return {"source": source, "chunks_removed": chunks_removed}


@app.get("/status")
def status():
    return {"status": "ok", "openai_key_set": bool(os.environ.get("OPENAI_API_KEY")), "algos": len(load_all_entries())}


@app.get("/health")
def health():
    return {"status": "ok"}