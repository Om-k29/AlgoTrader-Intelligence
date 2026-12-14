import { parseSummary } from '../utils/summary.js'

export default function ProposalCard({ summary }) {
  const { rows, code } = parseSummary(summary)
  const [head, ...rest] = rows
  const plain = rest.filter(r => !r.custom)
  const custom = rest.filter(r => r.custom)

  return (
    <section className="fade-up" style={s.card} aria-label="Strategy proposal">
      <div style={s.bar}>
        <span style={s.barLeft}><span style={s.dot} /> Proposal</span>
        <span style={s.barRight}>Ready to deploy</span>
      </div>

      <div style={s.body}>
        {head && <h2 style={s.headline}>{head.value}</h2>}

        <div>
          {plain.map((r, i) => {
            const pct = r.label.toLowerCase().includes('confidence') ? parseInt(r.value, 10) : null
            return (
              <div key={i} style={s.item}>
                <span style={s.label}>{r.label}</span>
                <span style={s.value}>
                  {r.value}
                  {Number.isFinite(pct) && (
                    <span style={s.meterTrack}><span style={{ ...s.meterFill, width: `${Math.min(100, Math.max(0, pct))}%` }} /></span>
                  )}
                </span>
              </div>
            )
          })}
          {custom.map((r, i) => (
            <div key={`c${i}`} style={s.item}>
              <span style={s.label}>{r.label}</span>
              <span style={s.value}><span style={s.customPill}>custom</span>{r.value}</span>
            </div>
          ))}
        </div>

        {code && (
          <details style={s.details}>
            <summary style={s.summary}>View generated code</summary>
            <pre style={s.code}>{code}</pre>
          </details>
        )}
      </div>
    </section>
  )
}

const s = {
  card: { background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', marginTop: 16 },
  bar: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 16px',
    background: 'var(--accent-soft)', borderBottom: '1px solid var(--accent-dim)', fontSize: 12,
  },
  barLeft: { display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text)', fontWeight: 500 },
  dot: { width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block' },
  barRight: { color: 'var(--accent)' },
  body: { padding: '16px 16px 14px' },
  headline: { margin: '0 0 12px', fontSize: 16, lineHeight: 1.4, fontWeight: 600, letterSpacing: '-0.01em', wordBreak: 'break-word' },
  item: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16,
    padding: '9px 0', borderTop: '1px solid var(--border-soft)',
  },
  label: { fontSize: 12, color: 'var(--text-dim)', flexShrink: 0 },
  value: { fontFamily: 'var(--font-mono)', fontSize: 12, textAlign: 'right', wordBreak: 'break-word', display: 'inline-flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end' },
  customPill: {
    fontFamily: 'var(--font-display)', fontSize: 10, color: 'var(--accent)', background: 'var(--accent-soft)',
    border: '1px solid var(--accent-dim)', borderRadius: 4, padding: '1px 6px',
  },
  meterTrack: { width: 56, height: 3, borderRadius: 2, background: 'var(--border)', display: 'inline-block' },
  meterFill: { height: '100%', borderRadius: 2, background: 'var(--accent)', display: 'block' },
  details: { marginTop: 12, borderTop: '1px solid var(--border-soft)', paddingTop: 12 },
  summary: { fontSize: 12, color: 'var(--text-dim)', cursor: 'pointer' },
  code: {
    fontFamily: 'var(--font-mono)', fontSize: 12, lineHeight: 1.6, background: 'var(--bg)', border: '1px solid var(--border)',
    borderRadius: 8, padding: 12, marginTop: 10, maxHeight: 280, overflow: 'auto', whiteSpace: 'pre',
  },
}
