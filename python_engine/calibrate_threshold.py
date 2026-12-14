"""
Run this once after adding the relevance-threshold change to see real
distances for grounded vs ungrounded queries, and adjust MAX_RELEVANT_DISTANCE
in knowledge_base.py if the gap doesn't match what's set there.

Run: python3 calibrate_threshold.py
"""
import knowledge_base as kb

kb.build_index()
collection = kb.get_collection()

queries = [
    ("fair value gap", "SHOULD be grounded — real KB entry exists"),
    ("what does tight stop loss mean", "SHOULD be grounded — real KB entry exists"),
    ("order block reaction", "thin grounding — only a one-line KB entry exists"),
    ("purple elephant quantum banana oscillator", "should NOT be grounded — nonsense"),
    ("trade based on the phase of the moon", "should NOT be grounded — not a real concept"),
]

print(f"{'query':<55} {'top distance':<14} expectation")
print("-" * 100)
for q, expectation in queries:
    results = collection.query(query_texts=[q], n_results=3)
    top_distance = results["distances"][0][0] if results["distances"][0] else None
    print(f"{q:<55} {top_distance:<14.3f} {expectation}")

print("\nLook for a clear gap between the grounded rows and the ungrounded rows.")
print("Set MAX_RELEVANT_DISTANCE in knowledge_base.py somewhere in that gap.")