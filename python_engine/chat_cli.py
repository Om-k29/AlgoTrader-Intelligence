from pathlib import Path

from orchestrator import propose_strategy_with_fallback, deploy_proposal
from algo_registry import load_all_entries

MT5_COMMON_PATH = Path(
    "/Users/om/Library/Application Support/net.metaquotes.wine.metatrader5/"
    "drive_c/users/user/AppData/Roaming/MetaQuotes/Terminal/Common/Files/"
)

USER = "om"


def list_active_algos():
    entries = load_all_entries()
    if not entries:
        print("  (no algos currently deployed)")
        return
    for e in entries:
        print(f"  - {e.algo}: {e.strategy} on {e.symbol} (lot={e.lot})")


def main():
    print("=" * 60)
    print("  AlgoTrader Intelligence — Strategy Chat")
    print("=" * 60)
    print("Type a strategy in plain English, or 'list' to see active")
    print("algos, or 'quit' to exit.\n")

    while True:
        user_text = input("You: ").strip()

        if not user_text:
            continue
        if user_text.lower() in ("quit", "exit"):
            print("Goodbye.")
            break
        if user_text.lower() == "list":
            print("\nActive algos:")
            list_active_algos()
            print()
            continue

        print("\n[Interpreting and validating your strategy...]\n")
        proposal = propose_strategy_with_fallback(user_text, MT5_COMMON_PATH)

        if not proposal.approved:
            print(f"Not deployed — {proposal.stage_reached} stage:")
            print(f"  {proposal.message}\n")
            continue

        print("Here's what I'll deploy:")
        print("-" * 40)
        print(proposal.summary)
        print("-" * 40)

        algo_name = input("\nGive this algo a short name (e.g. 'eur_swing'): ").strip()
        if not algo_name:
            print("No name given, cancelling deployment.\n")
            continue

        confirm = input(f"Deploy '{algo_name}' now? (y/n): ").strip().lower()
        if confirm != "y":
            print("Cancelled — nothing deployed.\n")
            continue

        result = deploy_proposal(proposal, user=USER, algo_name=algo_name, mt5_common_path=MT5_COMMON_PATH)
        if result.success:
            print(f"\n✅ {result.message}")
            print("Your evaluation loop (main.py) will pick this up on its next cycle.\n")
        else:
            print(f"\n❌ Deployment failed: {result.message}\n")


if __name__ == "__main__":
    main()