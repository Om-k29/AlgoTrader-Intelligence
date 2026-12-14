import pandas as pd


def rsi(series: pd.Series, period: int = 14) -> pd.Series:
    delta = series.diff()
    gain = delta.clip(lower=0)
    loss = -delta.clip(upper=0)
    avg_gain = gain.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    rs = avg_gain / avg_loss
    return 100 - (100 / (1 + rs))


def ema(series: pd.Series, period: int) -> pd.Series:
    return series.ewm(span=period, adjust=False).mean()


def macd(series: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9):
    macd_line = ema(series, fast) - ema(series, slow)
    signal_line = ema(macd_line, signal)
    histogram = macd_line - signal_line
    return macd_line, signal_line, histogram


def evaluate_rsi_ema_strategy(df, rsi_period=14, rsi_buy=30, rsi_sell=70, use_trend=True, ema_fast=50, ema_slow=200):
    close = df["close"]
    if len(close) < max(rsi_period, ema_slow) + 1:
        return "HOLD"
    r = rsi(close, rsi_period).iloc[-1]
    if use_trend:
        ef = ema(close, ema_fast).iloc[-1]
        es = ema(close, ema_slow).iloc[-1]
        trend_up = ef > es
        trend_down = ef < es
    else:
        trend_up = trend_down = True
    if r < rsi_buy and trend_up:
        return "BUY"
    if r > rsi_sell and trend_down:
        return "SELL"
    return "HOLD"


def evaluate_macd_crossover_strategy(df, fast=12, slow=26, signal=9):
    close = df["close"]
    if len(close) < slow + signal + 1:
        return "HOLD"
    macd_line, signal_line, _ = macd(close, fast, slow, signal)
    prev_diff = macd_line.iloc[-2] - signal_line.iloc[-2]
    curr_diff = macd_line.iloc[-1] - signal_line.iloc[-1]
    if prev_diff <= 0 and curr_diff > 0:
        return "BUY"
    if prev_diff >= 0 and curr_diff < 0:
        return "SELL"
    return "HOLD"


def evaluate_breakout_strategy(df, lookback=20, volume_confirm=False, volume_multiplier=1.5):
    if len(df) < lookback + 1:
        return "HOLD"
    window = df.iloc[-(lookback + 1):-1]
    current = df.iloc[-1]
    prior_high = window["high"].max()
    prior_low = window["low"].min()
    if volume_confirm:
        avg_vol = window["tick_volume"].mean()
        if current["tick_volume"] < avg_vol * volume_multiplier:
            return "HOLD"
    if current["close"] > prior_high:
        return "BUY"
    if current["close"] < prior_low:
        return "SELL"
    return "HOLD"


STRATEGY_REGISTRY = {
    "rsi_ema": evaluate_rsi_ema_strategy,
    "macd_crossover": evaluate_macd_crossover_strategy,
    "breakout": evaluate_breakout_strategy,
}