from pathlib import Path
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, classification_report

MODEL_PATH = Path(__file__).parent / "direction_classifier.joblib"


def engineer_features(df):
    out = pd.DataFrame(index=df.index)
    close = df["close"]
    high = df["high"]
    low = df["low"]
    volume = df["tick_volume"]

    out["returns"] = close.pct_change()

    prev_close = close.shift(1)
    tr = pd.concat([
        high - low,
        (high - prev_close).abs(),
        (low - prev_close).abs(),
    ], axis=1).max(axis=1)
    out["atr"] = tr.rolling(14).mean() / close

    vol_mean = volume.rolling(20).mean()
    vol_std = volume.rolling(20).std()
    out["volume_zscore"] = (volume - vol_mean) / vol_std

    delta = close.diff()
    gain = delta.clip(lower=0).ewm(alpha=1/14, min_periods=14, adjust=False).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1/14, min_periods=14, adjust=False).mean()
    rs = gain / loss
    out["rsi"] = 100 - (100 / (1 + rs))

    ema12 = close.ewm(span=12, adjust=False).mean()
    ema26 = close.ewm(span=26, adjust=False).mean()
    out["ema_diff"] = (ema12 - ema26) / close

    return out


def make_labels(df, horizon=1):
    future_close = df["close"].shift(-horizon)
    return (future_close > df["close"]).astype(int)


def train(df, horizon=1):
    features = engineer_features(df)
    labels = make_labels(df, horizon)

    data = pd.concat([features, labels.rename("label")], axis=1).dropna()
    X = data.drop(columns=["label"])
    y = data["label"]

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, shuffle=False)

    model = RandomForestClassifier(n_estimators=200, max_depth=6, random_state=42, class_weight="balanced")
    model.fit(X_train, y_train)

    preds = model.predict(X_test)
    acc = accuracy_score(y_test, preds)
    report = classification_report(y_test, preds, output_dict=True)

    joblib.dump({"model": model, "feature_columns": list(X.columns)}, MODEL_PATH)

    return {"model": model, "test_accuracy": acc, "test_report": report, "n_train": len(X_train), "n_test": len(X_test)}


def predict_direction(df):
    if not MODEL_PATH.exists():
        raise RuntimeError("No trained model found. Run train() first.")

    bundle = joblib.load(MODEL_PATH)
    model = bundle["model"]
    feature_columns = bundle["feature_columns"]

    features = engineer_features(df)
    latest = features[feature_columns].dropna()
    if len(latest) == 0:
        raise ValueError("Not enough data to compute features for the latest bar.")

    latest_row = latest.iloc[[-1]]
    proba = model.predict_proba(latest_row)[0]
    direction = "UP" if proba[1] > proba[0] else "DOWN"
    confidence = float(max(proba))

    return {"direction": direction, "confidence": confidence}