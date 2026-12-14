"""
Tests for (1) overrides surviving the live loop and (2) the daily max-loss guard.
No MT5, OpenAI or network needed.   Run:  python3 test_daily_loss.py
"""
import contextlib
import io
import json
import sys
import tempfile
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import pandas as pd

# These tests never touch the knowledge base. Only stub it if chromadb isn't installed here.
try:
    import knowledge_base  # noqa: F401
except ImportError:
    import types
    _stub = types.ModuleType("knowledge_base")
    _stub.retrieve_context = lambda *a, **k: []
    sys.modules["knowledge_base"] = _stub

import algo_registry
import main
import orchestrator
import risk_guard
from algo_registry import AlgoRegistryEntry

failed = 0
TODAY = datetime(2026, 10, 3, 15, 0)


def check(name, condition, detail=""):
    global failed
    if condition:
        print(f"PASS: {name}")
    else:
        failed += 1
        print(f"FAIL: {name} {detail}")


def make_df(last=TODAY, n=300):
    times = pd.date_range(end=last, periods=n, freq="15min")
    return pd.DataFrame({"time": times, "open": 1.1, "high": 1.101, "low": 1.099, "close": 1.1, "tick_volume": 100})


def make_entry(**kw):
    base = dict(user="om", algo="guard_test", symbol="EURUSD", timeframe="M15", strategy="stub", params={}, lot=0.1,
                sl_points=150, tp_points=450, max_trades_day=5, cooldown_min=10, max_daily_loss=50.0)
    base.update(kw)
    return AlgoRegistryEntry(**base)


def write_trades(tmp, rows, name="om_guard_test_trades.csv"):
    lines = ["time,symbol,type,lot,price,sl,tp,profit"]
    lines += [f"{t},EURUSD,BUY,0.1,1.1000,1.0970,1.1060,{p}" for t, p in rows]
    (tmp / name).write_text("\n".join(lines))


def read_cfg(tmp, name="om_guard_test.txt"):
    return dict(line.split("=", 1) for line in (tmp / name).read_text().splitlines())


def run_loop(entry, tmp, df=None):
    df = df if df is not None else make_df()
    main.MT5_COMMON_PATH = tmp
    main.load_all_entries = lambda: [entry]
    main.get_live_ohlc = lambda *a, **k: df
    main.STRATEGY_REGISTRY = {"stub": lambda d, **p: "BUY"}
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        main.run_once()
    return read_cfg(tmp), buf.getvalue()


def main_tests():
    # ---------- 1. registry persistence ----------
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        algo_registry.REGISTRY_DIR = tmp / "reg"
        algo_registry.save_entry(make_entry())
        loaded = algo_registry.load_all_entries()[0]
        check("registry stores overrides + daily loss limit",
              (loaded.sl_points, loaded.tp_points, loaded.max_trades_day, loaded.cooldown_min, loaded.max_daily_loss)
              == (150, 450, 5, 10, 50.0))
        check("config_overrides() returns only what the user set",
              make_entry(sl_points=None, tp_points=None, cooldown_min=None).config_overrides() == {"max_trades_day": 5})

        old = {"user": "om", "algo": "legacy", "symbol": "EURUSD", "timeframe": "M15", "strategy": "rsi_ema",
               "params": {}, "lot": 0.1, "generated_code": None, "active": True}
        (tmp / "reg" / "om_legacy.json").write_text(json.dumps(old))
        legacy = [e for e in algo_registry.load_all_entries() if e.algo == "legacy"][0]
        check("algos deployed before this change still load (new fields default to None)",
              legacy.max_daily_loss is None and legacy.config_overrides() == {})

    # ---------- 2. deploy stores overrides in the registry ----------
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        algo_registry.REGISTRY_DIR = tmp / "reg"
        proposal = SimpleNamespace(
            approved=True, stage_reached="proposed", message="ok", effective_timeframe="M15",
            effective_sl_points=150, effective_tp_points=450, effective_max_trades_day=5,
            effective_cooldown_min=10, effective_max_daily_loss=40.0,
            strategy_call={"strategy": "rsi_ema", "symbol": "EURUSD", "params": {}}, final_lot=0.1,
            interpreted=SimpleNamespace(symbol="EURUSD"), validation=None, generated_code=None,
        )
        res = orchestrator.deploy_proposal(proposal, user="om", algo_name="reg_test", mt5_common_path=tmp)
        saved = [e for e in algo_registry.load_all_entries() if e.algo == "reg_test"][0]
        check("deploy_proposal saves overrides and daily loss limit into the registry entry",
              res.success and (saved.sl_points, saved.tp_points, saved.max_trades_day, saved.cooldown_min,
                               saved.max_daily_loss) == (150, 450, 5, 10, 40.0))

    # ---------- 3. THE REGRESSION: live loop must not wipe overrides ----------
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        cfg, _ = run_loop(make_entry(max_daily_loss=None), tmp)
        check("live loop keeps the user's SL/TP/max trades/cooldown (was reset to 300/600/3/1 every tick)",
              (cfg["sl_points"], cfg["tp_points"], cfg["max_trades_day"], cfg["cooldown_min"]) == ("150", "450", "5", "10"),
              str(cfg))
        check("live loop still writes the strategy signal", cfg["signal"] == "BUY")

    with tempfile.TemporaryDirectory() as t:
        cfg, _ = run_loop(make_entry(sl_points=None, tp_points=None, max_trades_day=None, cooldown_min=None, max_daily_loss=None), Path(t))
        check("algos with no overrides still get the normal defaults",
              (cfg["sl_points"], cfg["tp_points"], cfg["max_trades_day"], cfg["cooldown_min"]) == ("300", "600", "3", "1"))

    # ---------- 4. daily loss guard ----------
    def guarded(rows, limit=50.0, df=None, csv=True):
        with tempfile.TemporaryDirectory() as t:
            tmp = Path(t)
            if csv:
                write_trades(tmp, rows)
            return run_loop(make_entry(max_daily_loss=limit), tmp, df)

    today = "2026.10.03"
    cfg, out = guarded([(f"{today} 09:00:00", -30.0), (f"{today} 11:30:00", -25.0)])
    check("loss today beyond the limit forces HOLD", cfg["signal"] == "HOLD", str(cfg))
    check("console explains why", "DAILY LOSS LIMIT HIT" in out and "-55.00" in out, out)
    check("custom SL/TP/etc. are still written while blocked", cfg["sl_points"] == "150" and cfg["max_trades_day"] == "5")

    cfg, _ = guarded([(f"{today} 09:00:00", -30.0), (f"{today} 11:30:00", -10.0)])
    check("loss below the limit keeps trading", cfg["signal"] == "BUY")

    cfg, _ = guarded([(f"{today} 09:00:00", -50.0)])
    check("loss exactly at the limit counts as hit", cfg["signal"] == "HOLD")

    cfg, _ = guarded([("2026.10.02 10:00:00", -500.0), (f"{today} 09:00:00", -5.0)])
    check("yesterday's losses do not count today (resets by itself)", cfg["signal"] == "BUY")

    cfg, _ = guarded([(f"{today} 09:00:00", -80.0), (f"{today} 10:00:00", 60.0)])
    check("wins today offset losses (net P&L is what counts)", cfg["signal"] == "BUY")

    cfg, _ = guarded([("2026-10-03 09:00:00", -70.0)])
    check("dashed date format also works", cfg["signal"] == "HOLD")

    cfg, _ = guarded([], csv=False)
    check("no trade log yet means no block", cfg["signal"] == "BUY")

    cfg, _ = guarded([(f"{today} 09:00:00", -999.0)], limit=None)
    check("limit left blank means the guard is off, even after big losses", cfg["signal"] == "BUY")

    next_day = make_df(last=datetime(2026, 10, 4, 0, 30))
    cfg, _ = guarded([(f"{today} 20:00:00", -90.0)], df=next_day)
    check("next trading day starts fresh after a blocked day", cfg["signal"] == "BUY")

    # ---------- 5. validation ----------
    for bad in (0, -5):
        p = orchestrator.propose_strategy("buy euro", max_daily_loss=bad)
        check(f"max daily loss {bad} is rejected before any agent runs",
              (not p.approved) and "greater than 0" in p.message)

    # ---------- 5a. frozen price data and the status checker ----------
    import os as _os
    import time as _t
    import check_system

    def ohlc_with_age(tmp, minutes_old, name="EURUSD_PERIOD_M15_ohlc.csv"):
        p = tmp / name
        p.write_text("time,open,high,low,close,tick_volume\n")
        ts = _t.time() - minutes_old * 60
        _os.utime(p, (ts, ts))

    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        ohlc_with_age(tmp, 120)
        cfg, out = run_loop(make_entry(max_daily_loss=None), tmp)
        check("frozen price file (2 h old on M15): holds instead of trading on old prices",
              cfg["signal"] == "HOLD" and "STALE PRICE DATA" in out, out)
        check("holding on frozen data still keeps the user's overrides", cfg["sl_points"] == "150")
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        ohlc_with_age(tmp, 25)
        cfg, out = run_loop(make_entry(max_daily_loss=None), tmp)
        check("a 25 min old M15 file is still fine (limit is two bars)", cfg["signal"] == "BUY" and "STALE" not in out, out)
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        ohlc_with_age(tmp, 0.5)
        cfg, out = run_loop(make_entry(max_daily_loss=None), tmp)
        check("fresh price file trades normally", cfg["signal"] == "BUY" and "STALE" not in out)

    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        e = make_entry()
        now = _t.time()
        ohlc_with_age(tmp, 1)
        (tmp / "om_guard_test.txt").write_text(f"user=om\nalgo=guard_test\nsignal=BUY\nsignal_time={int(now) - 30}")
        res = check_system.check_entry(e, tmp, now)
        check("status check: fresh prices and a live loop are all OK", all(ok for ok, _ in res), str(res))

        (tmp / "om_guard_test.txt").write_text(f"user=om\nalgo=guard_test\nsignal=BUY\nsignal_time={int(now) - 900}")
        res = check_system.check_entry(e, tmp, now)
        check("status check: silent loop is flagged", any((not ok) and "live loop" in m for ok, m in res), str(res))

        ohlc_with_age(tmp, 500)
        res = check_system.check_entry(e, tmp, now)
        check("status check: old price file is flagged", any((not ok) and "old" in m for ok, m in res), str(res))

        (tmp / "EURUSD_PERIOD_M15_ohlc.csv").unlink()
        res = check_system.check_entry(e, tmp, now)
        check("status check: missing price file says which chart to attach DataExporter to",
              any((not ok) and "Attach DataExporter" in m for ok, m in res), str(res))

        paused = make_entry(active=False)
        ohlc_with_age(tmp, 1)
        res = check_system.check_entry(paused, tmp, now)
        check("status check: a paused algo is not reported as broken", all(ok for ok, _ in res), str(res))

    # ---------- 5b. stale deleted configs (EA spams "Removing deleted config" if they linger) ----------
    import os
    import time as _time
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)

        def cfg_file(name, deleted, age):
            p = tmp / name
            p.write_text(f"user=om\nalgo={name[3:-4]}\nsignal=HOLD\nactive=true\ndeleted={deleted}")
            ts = _time.time() - age
            os.utime(p, (ts, ts))
            return p

        stale = cfg_file("om_old.txt", "true", 60)
        fresh = cfg_file("om_justdeleted.txt", "true", 1)
        live_ok = cfg_file("om_live.txt", "false", 60)
        live_flagged = cfg_file("om_registered.txt", "true", 60)
        ohlc = tmp / "EURUSD_PERIOD_M15_ohlc.csv"
        ohlc.write_text("time,open\n")
        notes = tmp / "notes.txt"
        notes.write_text("deleted=true")
        os.utime(notes, (_time.time() - 60, _time.time() - 60))

        removed = main.remove_stale_deleted_configs(tmp, {"om_registered.txt"})
        check("stale deleted config is removed", removed == ["om_old.txt"] and not stale.exists(), str(removed))
        check("a config deleted moments ago is kept (the EA has not seen it yet)", fresh.exists())
        check("normal configs are never touched", live_ok.exists())
        check("an algo still in the registry is never removed", live_flagged.exists())
        check("price files and non-config text files are never touched", ohlc.exists() and notes.exists())

    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        p = tmp / "om_stuck.txt"
        p.write_text("user=om\nalgo=stuck\nsignal=HOLD\nactive=false\ndeleted=true")
        os.utime(p, (_time.time() - 60, _time.time() - 60))
        _cfg, out = run_loop(make_entry(max_daily_loss=None), tmp)
        check("the live loop clears a stuck deleted config by itself", not p.exists() and "removed stale deleted config om_stuck.txt" in out, out)

    # ---------- 6. api: toggle must not wipe overrides, dashboard shows today's P&L ----------
    try:
        import api
    except Exception as e:
        print(f"SKIP: api tests (could not import api: {e})")
        return
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        entry = make_entry()
        api.MT5_COMMON_PATH = tmp
        api.load_all_entries = lambda: [entry]
        api.save_entry = lambda e: None
        api.toggle_algo("guard_test")
        cfg = read_cfg(tmp)
        check("pause/resume keeps the user's overrides (it used to reset them to defaults)",
              cfg["sl_points"] == "150" and cfg["max_trades_day"] == "5" and cfg["active"] == "false", str(cfg))

        write_trades(tmp, [(f"{today} 09:00:00", -20.0), ("2026.10.02 09:00:00", -100.0)])
        api.get_live_ohlc = lambda *a, **k: make_df()
        info = api._daily_loss_info("guard_test")
        check("dashboard info: today's realized P&L vs the limit",
              info == {"todayProfit": "-20.00", "maxDailyLoss": 50.0, "dailyLossHit": False}, str(info))

        # ---- times shown in IST
        api.MT5_SERVER_UTC_OFFSET_HOURS = 3
        out = api._server_to_ist(pd.Series(["2026.10.03 14:25:10", "2026-10-03 23:50:00", "garbage"]))
        check("MT5 server time (UTC+3) becomes IST (+2h30m)", out[0] == "03 Oct 2026, 04:55:10 PM", out[0])
        check("conversion rolls over midnight correctly", out[1] == "04 Oct 2026, 02:20:00 AM", out[1])
        check("an unreadable time is left as it was", out[2] == "garbage", out[2])
        api.MT5_SERVER_UTC_OFFSET_HOURS = 2
        check("changing the server offset to UTC+2 shifts the result by an hour",
              api._server_to_ist(pd.Series(["2026.10.03 14:25:10"]))[0] == "03 Oct 2026, 05:55:10 PM")
        api.MT5_SERVER_UTC_OFFSET_HOURS = 3
        d = api.algo_dashboard("guard_test")
        check("dashboard trades are shown in IST, newest first, with the original MT5 time kept",
              d["trades"][0]["timeServer"] == "2026.10.02 09:00:00" and d["trades"][0]["time"] == "02 Oct 2026, 11:30:00 AM"
              and d["trades"][1]["time"] == "03 Oct 2026, 11:30:00 AM", str(d["trades"][:2]))

        from fastapi import BackgroundTasks
        gone = make_entry(algo="del_test")
        api.load_all_entries = lambda: [gone]
        removed_from_registry = []
        api.delete_entry = lambda u, a: removed_from_registry.append((u, a))
        bt = BackgroundTasks()
        api.delete_algo("del_test", bt)
        cfg = read_cfg(tmp, "om_del_test.txt")
        check("delete tells the EA: deleted=true and active=false",
              cfg["deleted"] == "true" and cfg["active"] == "false", str(cfg))
        check("delete removes the algo from the registry and schedules the file removal",
              removed_from_registry == [("om", "del_test")] and len(bt.tasks) == 1)
        for task in bt.tasks:
            task.func(*task.args, **{**task.kwargs, "delay": 0})
        check("the config file is gone once the EA has had its turn", not (tmp / "om_del_test.txt").exists())


if __name__ == "__main__":
    main_tests()
    print()
    print("ALL PASSED" if failed == 0 else f"{failed} FAILED")
    sys.exit(1 if failed else 0)
