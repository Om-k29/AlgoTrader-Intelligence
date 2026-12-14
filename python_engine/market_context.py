"""
Market Context Agent — combines two independent signals into one advisory market view:

1. Real Loughran-McDonald financial sentiment lexicon (via pysentiment2 —
   the actual published dictionary, the same source cited in the project
   synopsis [5]) scored over recent news headlines. Headlines are fetched
   directly from Google News RSS, then Yahoo Finance RSS, then (only as a last
   resort) the old Node.js /api/news endpoint. No Node app is needed any more.
2. A scikit-learn RandomForest trained on price/volume features (ATR,
   volume z-score, 5-bar momentum) to predict next-bar direction, with an
   honest held-out accuracy — not a fabricated performance number.

This is advisory context only. It does not gate deployment — the
Validator/Risk Agent remains the sole safety gate, consistent with this
project's scope (testing/insight generation on a demo account, not
unattended live capital deployment).
"""
import xml.etree.ElementTree as ET
from urllib.parse import quote_plus

import pandas as pd
import requests
import pysentiment2 as ps
from sklearn.ensemble import RandomForestClassifier

_LM = ps.LM()

NODE_API = "http://localhost:3000"  # old AlgoTrader Terminal; only used as a last resort
YAHOO_SYMBOL_MAP = {"EURUSD": "EURUSD=X", "XAUUSD": "GC=F", "BTCUSD": "BTC-USD", "GBPUSD": "GBPUSD=X", "USDJPY": "JPY=X"}
# What to search for on Google News so the headlines are about the right market.
NEWS_QUERY_MAP = {
    "EURUSD": "EUR/USD euro dollar forex",
    "GBPUSD": "GBP/USD pound dollar forex",
    "USDJPY": "USD/JPY yen dollar forex",
    "XAUUSD": "gold price XAUUSD",
    "BTCUSD": "bitcoin price BTC",
}
HEADERS = {"User-Agent": "Mozilla/5.0 (AlgoTrader Intelligence)"}
RSS_TIMEOUT = 4  # seconds per source, so a slow site never freezes the proposal


def _parse_rss(xml_text: str, limit: int) -> list:
    articles, seen = [], set()
    for item in ET.fromstring(xml_text).iter("item"):
        title = (item.findtext("title") or "").strip()
        source = (item.findtext("source") or "").strip()
        if source and title.endswith(" - " + source):  # Google News appends " - Publisher"
            title = title[: -(len(source) + 3)]
        if not title or title in seen:
            continue
        seen.add(title)
        articles.append({"title": title, "source": source})
        if len(articles) >= limit:
            break
    return articles


def _google_news(symbol: str, limit: int) -> list:
    query = NEWS_QUERY_MAP.get(symbol, f"{symbol} forex") + " when:2d"  # last two days only
    url = f"https://news.google.com/rss/search?q={quote_plus(query)}&hl=en-US&gl=US&ceid=US:en"
    r = requests.get(url, headers=HEADERS, timeout=RSS_TIMEOUT)
    r.raise_for_status()
    return _parse_rss(r.text, limit)


def _yahoo_rss(symbol: str, limit: int) -> list:
    yahoo_symbol = YAHOO_SYMBOL_MAP.get(symbol, symbol)
    url = f"https://feeds.finance.yahoo.com/rss/2.0/headline?s={quote_plus(yahoo_symbol)}&region=US&lang=en-US"
    r = requests.get(url, headers=HEADERS, timeout=RSS_TIMEOUT)
    r.raise_for_status()
    return _parse_rss(r.text, limit)


def _node_news(symbol: str, limit: int) -> list:
    yahoo_symbol = YAHOO_SYMBOL_MAP.get(symbol, symbol)
    r = requests.get(f"{NODE_API}/api/news", params={"asset": yahoo_symbol}, timeout=2)
    r.raise_for_status()
    return r.json().get("articles", [])[:limit]


NEWS_SOURCES = [("Google News", _google_news), ("Yahoo Finance", _yahoo_rss), ("local Node app", _node_news)]


def fetch_news_with_status(symbol: str, limit: int = 10):
    """Tries each source in order and stops at the first that returns headlines.
    Returns (articles, note). When nothing works the note says exactly why, so
    'no news' is never silently shown as 'neutral'."""
    problems = []
    for name, fetch in NEWS_SOURCES:
        try:
            articles = fetch(symbol, limit)
        except Exception as e:
            problems.append(f"{name}: {type(e).__name__}")
            continue
        if articles:
            return articles, f"via {name}"
        problems.append(f"{name}: no articles")
    return [], "News unavailable (" + "; ".join(problems) + ")"


def fetch_news(symbol: str, limit: int = 10) -> list:
    return fetch_news_with_status(symbol, limit)[0]


def score_sentiment(articles: list, note: str = "") -> dict:
    """Real Loughran-McDonald dictionary scoring — Loughran, T., & McDonald,
    B. (2011), Journal of Finance — not a hand-picked word list."""
    if not articles:
        return {"label": "NO DATA", "polarity": 0.0, "articles_scored": 0, "headlines": [], "note": note}

    scored = []
    for a in articles:
        title = a.get("title", "")
        tokens = _LM.tokenize(title)
        score = _LM.get_score(tokens)
        scored.append({
            "title": title,
            "source": a.get("source", ""),
            "polarity": round(float(score["Polarity"]), 3),
        })

    avg = sum(s["polarity"] for s in scored) / len(scored)
    label = "BULLISH" if avg > 0.15 else "BEARISH" if avg < -0.15 else "NEUTRAL"
    return {"label": label, "polarity": round(avg, 3), "articles_scored": len(scored), "headlines": scored, "note": note}

def _compute_features(df: pd.DataFrame) -> pd.DataFrame:
    high, low, close, vol = df["high"], df["low"], df["close"], df["tick_volume"]
    prev_close = close.shift(1)
    true_range = pd.concat([
        high - low,
        (high - prev_close).abs(),
        (low - prev_close).abs(),
    ], axis=1).max(axis=1)
    atr = true_range.rolling(14).mean()

    vol_mean = vol.rolling(20).mean()
    vol_std = vol.rolling(20).std()
    vol_zscore = (vol - vol_mean) / vol_std

    momentum = close.pct_change(5)

    return pd.DataFrame({"atr": atr, "vol_zscore": vol_zscore, "momentum": momentum})


def train_directional_classifier(df: pd.DataFrame) -> dict:
    """Trains on an 80/20 chronological split (no shuffling — this is time
    series) and reports real held-out accuracy, since a fabricated number
    would be worse than admitting the model needs more data."""
    feats = _compute_features(df)
    label = (df["close"].shift(-1) > df["close"]).astype(int)

    data = feats.copy()
    data["label"] = label
    data = data.dropna()

    if len(data) < 60:
        return {"model": None, "accuracy": None, "reason": "not enough history to train (need 60+ clean bars)"}

    split = int(len(data) * 0.8)
    train, test = data.iloc[:split], data.iloc[split:]
    X_train, y_train = train[["atr", "vol_zscore", "momentum"]], train["label"]
    X_test, y_test = test[["atr", "vol_zscore", "momentum"]], test["label"]

    model = RandomForestClassifier(n_estimators=200, max_depth=4, random_state=42)
    model.fit(X_train, y_train)
    accuracy = float(model.score(X_test, y_test))

    return {"model": model, "accuracy": round(accuracy, 3), "reason": None}


def predict_bias(model, df: pd.DataFrame) -> dict:
    if model is None:
        return {"direction": "UNKNOWN", "confidence": None}
    feats = _compute_features(df).dropna()
    if feats.empty:
        return {"direction": "UNKNOWN", "confidence": None}
    latest = feats.iloc[[-1]]
    up_prob = float(model.predict_proba(latest)[0][1])
    direction = "UP" if up_prob > 0.55 else "DOWN" if up_prob < 0.45 else "FLAT"
    return {"direction": direction, "confidence": round(up_prob, 3)}


def get_market_context(symbol: str, df: pd.DataFrame) -> dict:
    """The combined view — call this from orchestrator.py to attach market
    context to a proposal summary."""
    articles, news_note = fetch_news_with_status(symbol)
    sentiment = score_sentiment(articles, news_note)
    training = train_directional_classifier(df)
    ml_bias = predict_bias(training["model"], df)

    return {
        "sentiment": sentiment,
        "ml_bias": ml_bias,
        "ml_backtest_accuracy": training["accuracy"],
        "ml_training_note": training["reason"],
    }