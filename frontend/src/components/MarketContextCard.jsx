// Deliberately lower-key than the proposal card: dashed outline, no tint, no accent bar.
// It is advisory only and never blocks deployment.

function Gauge({ value }) {
  const pct = Math.max(0, Math.min(100, ((Number(value) || 0) + 1) / 2 * 100))
  return (
    <div style={s.gaugeTrack} aria-hidden="true">
      <div style={s.gaugeMid} />
      <div style={{ ...s.gaugeMarker, left: `${pct}%` }} />
    </div>
  )
}

function tone(label) {
  if (label === 'BULLISH' || label === 'UP') return 'var(--accent)'
  if (label === 'BEARISH' || label === 'DOWN') return 'var(--red)'
  return 'var(--text-dim)'
}

export default function MarketContextCard({ ctx, fallbackText }) {
  return (
    <section className="fade-up" style={s.card} aria-label="Market context, advisory only">
      <div style={s.topRow}>
        <span style={s.title}>Market context</span>
        <span style={s.advisory}>Advisory only · does not block deployment</span>
      </div>

      {!ctx ? (
        <p style={s.muted}>{fallbackText || 'Market context was unavailable this time.'}</p>
      ) : (
        <div style={s.cols}>
          <div style={s.col}>
            <div style={s.label}>News sentiment</div>
            <div style={{ ...s.big, color: tone(ctx.sentiment.label) }}>{ctx.sentiment.label}</div>
            <Gauge value={ctx.sentiment.polarity} />
            <div style={s.scale}><span>Bearish</span><span>Polarity {ctx.sentiment.polarity}</span><span>Bullish</span></div>
            <div style={s.meta}>{ctx.sentiment.articles_scored} articles scored</div>
            {ctx.sentiment.headlines?.length > 0 && (
              <ul style={s.list}>
                {ctx.sentiment.headlines.map((h, i) => (
                  <li key={i} style={s.headline}>
                    <span style={{ color: h.polarity > 0 ? 'var(--accent)' : h.polarity < 0 ? 'var(--red)' : 'var(--text-dim)', minWidth: 34, flexShrink: 0, fontFamily: 'var(--font-mono)' }}>
                      {h.polarity > 0 ? '+' : ''}{h.polarity}
                    </span>
                    <span>{h.title}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div style={s.col}>
            <div style={s.label}>ML price / volume bias</div>
            <div style={{ ...s.big, color: tone(ctx.ml_bias.direction) }}>
              {ctx.ml_bias.direction === 'UP' ? '▲ ' : ctx.ml_bias.direction === 'DOWN' ? '▼ ' : '▬ '}{ctx.ml_bias.direction}
            </div>
            <div style={s.meterTrack}>
              <div style={{ ...s.meterFill, width: `${Math.round((ctx.ml_bias.confidence || 0) * 100)}%` }} />
            </div>
            <div style={s.scale}><span>Confidence</span><span>{Math.round((ctx.ml_bias.confidence || 0) * 100)}%</span></div>
            <div style={s.meta}>
              Held-out accuracy {ctx.ml_backtest_accuracy != null ? `${Math.round(ctx.ml_backtest_accuracy * 100)}%` : 'n/a'}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

const s = {
  card: { marginTop: 24, padding: 16, borderRadius: 10, border: '1px dashed var(--info-dim)', background: 'var(--info-soft)' },
  topRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  title: { fontSize: 13, fontWeight: 600, color: 'var(--info)' },
  advisory: { fontSize: 11, color: 'var(--info)', border: '1px solid var(--info-dim)', borderRadius: 999, padding: '2px 9px' },
  muted: { fontSize: 12, color: 'var(--text-dim)', margin: 0, lineHeight: 1.6 },
  cols: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 24 },
  col: { minWidth: 0 },
  label: { fontSize: 12, color: 'var(--text-dim)', marginBottom: 6 },
  big: { fontFamily: 'var(--font-mono)', fontSize: 18, fontWeight: 600, marginBottom: 10 },
  gaugeTrack: { position: 'relative', height: 4, borderRadius: 2, background: 'var(--border)' },
  gaugeMid: { position: 'absolute', left: '50%', top: -2, width: 1, height: 8, background: '#3a3633' },
  gaugeMarker: { position: 'absolute', top: -4, width: 3, height: 12, borderRadius: 2, background: 'var(--text)', transform: 'translateX(-50%)' },
  meterTrack: { height: 4, borderRadius: 2, background: 'var(--border)' },
  meterFill: { height: '100%', borderRadius: 2, background: 'var(--info)' },
  scale: { display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-dim)', marginTop: 6 },
  meta: { fontSize: 11, color: 'var(--text-dim)', marginTop: 8 },
  list: { listStyle: 'none', margin: '12px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 6 },
  headline: { display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 12, lineHeight: 1.5 },
}
