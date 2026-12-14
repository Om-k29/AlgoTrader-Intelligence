from dataclasses import dataclass
from typing import List

from market_classifier import predict_direction
from knowledge_base import _get_model
import numpy as np


@dataclass
class MarketContext:
    ml_direction: str
    ml_confidence: float
    news_headlines: List[str]
    news_relevant_context: List[dict]
    combined_view: str
    agreement: bool


def fetch_recent_headlines(symbol):
    return [
        f"Central bank signals possible rate shift affecting {symbol} outlook",
        f"Recent economic data shows mixed signals for {symbol}-related economies",
        f"Market volatility elevated ahead of upcoming data release for {symbol}",
    ]


def _rank_headlines_by_relevance(headlines, symbol):
    model = _get_model()
    query = f"trading outlook and news sentiment for {symbol}"
    query_vec = model.encode([query], convert_to_numpy=True)[0]
    headline_vecs = model.encode(headlines, convert_to_numpy=True)

    def cosine_sim(a, b):
        return float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b)))

    scored = [{"headline": h, "relevance": cosine_sim(query_vec, hv)} for h, hv in zip(headlines, headline_vecs)]
    return sorted(scored, key=lambda x: -x["relevance"])


def get_market_context(symbol, price_df):
    ml_pred = predict_direction(price_df)
    headlines = fetch_recent_headlines(symbol)
    ranked = _rank_headlines_by_relevance(headlines, symbol)
    agreement = ml_pred["confidence"] > 0.6

    summary = (
        f"Price-action model leans {ml_pred['direction']} "
        f"(confidence {ml_pred['confidence']:.0%}). "
        f"Most relevant recent context: \"{ranked[0]['headline']}\". "
        f"{'Signal confidence is high enough to weight this view strongly.' if agreement else 'Signal confidence is moderate — treat as one input, not a strong conviction.'}"
    )

    return MarketContext(
        ml_direction=ml_pred["direction"], ml_confidence=ml_pred["confidence"],
        news_headlines=headlines, news_relevant_context=ranked,
        combined_view=summary, agreement=agreement,
    )


def _test():
    from historical_data import get_ohlc_from_csv
    from pathlib import Path

    df = get_ohlc_from_csv(Path("eurusd_training_sample.csv"), bars=300)
    context = get_market_context("EURUSD", df)

    print("ML direction:", context.ml_direction, f"({context.ml_confidence:.0%} confidence)")
    print("\nRanked headlines by relevance:")
    for h in context.news_relevant_context:
        print(f"  [{h['relevance']:.3f}] {h['headline']}")
    print("\nCombined view:", context.combined_view)
    print("Agreement flag:", context.agreement)


if __name__ == "__main__":
    _test()