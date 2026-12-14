"""
Order Block hardening tests. No OpenAI or network needed.

Run:  python3 test_order_block.py
"""
import json
import sys
import types
from pathlib import Path

import dynamic_strategy as ds

HERE = Path(__file__).parent
failed = 0


def check(name, condition, detail=""):
    global failed
    if condition:
        print(f"PASS: {name}")
    else:
        failed += 1
        print(f"FAIL: {name} {detail}")


def deployed_code(algo_file):
    return json.loads((HERE / "deployed_strategies" / algo_file).read_text())["generated_code"]


def main():
    ref = ds.ORDER_BLOCK_REFERENCE_CODE

    # 1. the reference passes the safety filter and every behaviour fixture
    try:
        ds._check_code_safety(ref)
        check("reference code passes the safety filter", True)
    except ds.UnsafeCodeError as e:
        check("reference code passes the safety filter", False, str(e))
    failures = ds.check_order_block_behavior(ref)
    check("reference implementation passes all 8 behaviour checks", failures == [], str(failures))

    # 2. the two Order Block strategies you actually deployed are caught
    for algo_file, label in [("om_ob_test.json", "full-history scanner (om_ob_test)"),
                             ("om_test_ob.json", "one-candle-window version (om_test_ob)")]:
        path = HERE / "deployed_strategies" / algo_file
        if not path.exists():
            print(f"SKIP: {algo_file} not found")
            continue
        fails = ds.check_order_block_behavior(deployed_code(algo_file))
        check(f"old {label} is rejected", len(fails) > 0)
        for f in fails:
            print(f"        - {f}")

    # 3. generation flow with a fake LLM: bad first answer, good second answer
    fake_kb = types.ModuleType("knowledge_base")
    fake_kb.retrieve_context = lambda q, n_results=3: [{"source": "ict_smc_terms.txt", "text": "order block definition"}]
    sys.modules["knowledge_base"] = fake_kb

    class FakeClient:
        queue = []
        seen = []

        def __init__(self, api_key=None):
            self.chat = types.SimpleNamespace(completions=types.SimpleNamespace(create=self.create))

        def create(self, model, messages):
            FakeClient.seen.append(messages)
            text = FakeClient.queue.pop(0)
            return types.SimpleNamespace(choices=[types.SimpleNamespace(message=types.SimpleNamespace(content=text))])

    ds.OpenAI = FakeClient
    bad = deployed_code("om_ob_test.json") if (HERE / "deployed_strategies" / "om_ob_test.json").exists() else 'def strategy(df, rsi, ema, macd):\n    return "BUY"'

    FakeClient.queue, FakeClient.seen = [bad, "```python\n" + ref + "\n```"], []
    r = ds.generate_strategy_code("buy or sell gold on order blocks")
    check("bad first answer triggers one retry and the good second answer is accepted",
          r.success and r.code.strip() == ref.strip() and len(FakeClient.seen) == 2, f"{r.error}")
    check("retry message tells the model what failed",
          "failed these behaviour checks" in FakeClient.seen[1][-1]["content"])
    check("order block rules were added to the prompt",
          "ORDER BLOCK RULES" in FakeClient.seen[0][0]["content"])

    FakeClient.queue, FakeClient.seen = [bad, bad], []
    r = ds.generate_strategy_code("trade order blocks on EURUSD")
    check("two bad answers in a row fail cleanly with a clear message",
          (not r.success) and "behaviour checks" in (r.error or ""), f"{r.error}")

    fake_kb.retrieve_context = lambda q, n_results=3: [
        {"source": "ict_smc_terms.txt", "text": "Fair Value Gap (FVG): a three-candle imbalance.", "distance": 0.5}]
    FakeClient.queue, FakeClient.seen = [ref], []
    r = ds.generate_strategy_code("buy gold with a fair value gap")
    check("non-order-block requests are untouched (one call, no extra checks, no OB rules)",
          r.success and len(FakeClient.seen) == 1 and "ORDER BLOCK RULES" not in FakeClient.seen[0][0]["content"])


    # 4. retrieval query: timeframe/chart words must not dilute the concept phrase
    for text, expected in [
        ("buy or sell euro on order blocks on the 15 minute chart", "order blocks"),
        ("buy or sell euro on order blocks M15", "order blocks"),
        ("trade fair value gaps on the 4h chart", "fair value gaps"),
        ("buy or sell based on RSI and EMA", "RSI EMA"),
        ("buy when RSI 14 below 30", "RSI below"),
        ("15 minute chart", "15 minute chart"),  # nothing left, so it falls back to the full text
    ]:
        got = ds._extract_concept_phrase(text)
        check(f"concept phrase for {text!r} -> {expected!r}", got == expected, f"got {got!r}")


    # 5. grounding must be about the concept, not just "nearby": FVG-only context must not unlock Order Block
    FakeClient.queue, FakeClient.seen = [ref], []
    fake_kb.retrieve_context = lambda q, n_results=3: [
        {"source": "ict_smc_terms.txt", "text": "Fair Value Gap: a three-candle imbalance.", "distance": 0.9}]
    r = ds.generate_strategy_code("buy or sell euro on order blocks")
    check("Order Block request with only FVG context is refused (no LLM call made)",
          (not r.success) and "No grounding found" in (r.error or "") and len(FakeClient.seen) == 0, f"{r.error}")

    fake_kb.retrieve_context = lambda q, n_results=3: [
        {"source": "order_block_rules.txt", "text": "Order Block (OB) rules used by this system", "distance": 0.6}]
    FakeClient.queue, FakeClient.seen = [ref], []
    r = ds.generate_strategy_code("buy or sell euro on order blocks")
    check("Order Block request with an Order Block chunk is accepted",
          r.success and r.sources == ["order_block_rules.txt"], f"{r.error}")

    FakeClient.queue, FakeClient.seen = [ref], []
    fake_kb.retrieve_context = lambda q, n_results=3: [
        {"source": "ict_smc_terms.txt", "text": "Fair Value Gap: a three-candle imbalance.", "distance": 0.9}]
    r = ds.generate_strategy_code("buy gold with a fair value gap")
    check("FVG request with FVG context still works (check is Order Block only)", r.success, f"{r.error}")


    # 6. new concepts: grounded only if the knowledge base text actually covers the concept
    check("concept tokens are cleaned and stemmed",
          ds._concept_tokens("liquidity sweeps") == ["liquidity", "sweep"]
          and ds._concept_tokens("fair value gaps") == ["fair", "value", "gap"]
          and ds._concept_tokens("order block strategy") == ["order", "block"])

    ICT_DOC = [  # what the original ict_smc_terms.txt really contains that sits near a "liquidity sweep"
        {"source": "ict_smc_terms.txt", "distance": 0.8, "text":
         "PO3 (Power of Three): a market cycle framework: accumulation, manipulation (a false move that traps "
         "traders, also called a stop hunt), and distribution."},
        {"source": "ict_smc_terms.txt", "distance": 0.95, "text": "Order Block: the last opposing candle before a strong directional move."},
    ]
    LIQ_PDF = [{"source": "Liquidity_Sweep_Reference.pdf", "distance": 0.5, "text":
                "Liquidity Sweep: price wicks beyond a recent swing high or low, then closes back inside the range."}]
    OB_PDF = [{"source": "Order_Block_Reference.pdf", "distance": 0.9, "text": "Order Block: definition. An Order Block is the last opposite-colour candle."}]
    FVG_ONLY = [{"source": "ict_smc_terms.txt", "distance": 0.6, "text": "Fair Value Gap (FVG): a three-candle bullish price imbalance."}]

    def attempt(prompt, context):
        fake_kb.retrieve_context = lambda q, n_results=3: context
        FakeClient.queue, FakeClient.seen = [ref], []
        return ds.generate_strategy_code(prompt), len(FakeClient.seen)

    r, calls = attempt("buy or sell euro on liquidity sweeps", ICT_DOC)
    check("NEW concept without its PDF is refused even though PO3 'stop hunt' text is nearby (no LLM call)",
          (not r.success) and "No grounding found" in r.error and calls == 0, r.error or "")
    check("the refusal names the missing terms", "liquidity" in (r.error or "") and "sweep" in (r.error or ""), r.error or "")

    r, calls = attempt("buy or sell euro on liquidity sweeps on the 15 minute chart", LIQ_PDF + ICT_DOC)
    check("NEW concept WITH its PDF is accepted and the PDF is named as the source",
          r.success and "Liquidity_Sweep_Reference.pdf" in r.sources and calls == 1, r.error or "")

    r, calls = attempt("buy or sell euro on liquidity sweeps", OB_PDF + ICT_DOC)
    check("an unrelated PDF (Order Block) does NOT ground a different concept",
          (not r.success) and calls == 0, r.error or "")

    r, calls = attempt("buy gold with a fair value gap", [ICT_DOC[1]])
    check("FVG request with only Order Block context is refused", (not r.success) and calls == 0, r.error or "")

    r, calls = attempt("buy gold with a fair value gap", FVG_ONLY)
    check("FVG request with FVG context is accepted", r.success and calls == 1, r.error or "")

    r, calls = attempt("buy or sell euro on order blocks", OB_PDF)
    check("Order Block request with the Order Block PDF is accepted", r.success, r.error or "")


    # 7. spelling variants of the same concept
    check("spelling variants are normalised",
          ds.normalize_concept_spelling("buy euro on orderblock") == "buy euro on order block"
          and ds.normalize_concept_spelling("trade OrderBlocks") == "trade Order Blocks"
          and ds.normalize_concept_spelling("use order-block zones") == "use order block zones"
          and ds.normalize_concept_spelling("Fair-Value-Gaps") == "fair value gaps"
          and ds.normalize_concept_spelling("liquiditysweeps") == "liquidity sweeps"
          and ds.normalize_concept_spelling("buy on RSI") == "buy on RSI")
    OB_TEXT = [{"source": "ict_smc_terms.txt", "distance": 0.5, "text": "Order Block: the last opposing candle before a strong move."}]
    for spelling in ["orderblock", "order block", "order-block", "OrderBlocks"]:
        r, calls = attempt(f"buy or sell euro on {spelling}", OB_TEXT)
        check(f"Order Block typed as '{spelling}' is accepted", r.success and calls == 1, r.error or "")
    r, calls = attempt("buy or sell euro on liquiditysweeps", LIQ_PDF)
    check("'liquiditysweeps' (one word) is accepted when the PDF is there", r.success, r.error or "")
    r, calls = attempt("buy or sell euro on liquiditysweeps", OB_PDF + ICT_DOC)
    check("'liquiditysweeps' (one word) is still refused without its PDF", (not r.success) and calls == 0, r.error or "")
    r, calls = attempt("buy or sell euro on breakerblock", [{"source": "x.pdf", "distance": 0.6, "text": "Breaker block: an order block that failed."}])
    check("an unknown one-word compound still matches text that spells it with a space", r.success, r.error or "")
    r, calls = attempt("buy or sell euro on orderflow", OB_TEXT)
    check("a different word is not mistaken for Order Block", (not r.success) and calls == 0, r.error or "")

    print()
    print("ALL PASSED" if failed == 0 else f"{failed} FAILED")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
