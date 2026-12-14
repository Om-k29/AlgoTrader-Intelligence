export default function DeploySuccess({ name, message, rows = [], onAnother, onAlgos }) {
  const pick = (l) => rows.find(r => r.label.toLowerCase() === l)
  const facts = [pick('lot size'), pick('risk level')].filter(Boolean)
  const custom = rows.filter(r => r.custom)

  return (
    <div className="fade-up" style={s.card} role="status">
      <svg className="pop-in" width="52" height="52" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle cx="32" cy="32" r="29" stroke="var(--accent)" strokeWidth="2.5" />
        <path className="draw-stroke" d="M19 33l9 9 17-19" stroke="var(--accent)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div style={s.kicker}>Deployed successfully</div>
      <h2 style={s.name}>{name}</h2>
      <p style={s.message}>{message}</p>

      {(facts.length > 0 || custom.length > 0) && (
        <div style={s.chips}>
          {facts.map((r, i) => <span key={`f${i}`} style={s.chip}>{r.label} <b style={s.b}>{r.value}</b></span>)}
          {custom.map((r, i) => <span key={`c${i}`} style={{ ...s.chip, ...s.chipCustom }}>{r.label} <b style={s.b}>{r.value}</b></span>)}
        </div>
      )}

      <p style={s.hint}>
        The config is written to MT5. Signals refresh on the next tick of the live loop, so keep <code style={s.code}>python3 main.py</code> running.
      </p>

      <div style={s.actions}>
        {onAlgos && <button style={s.primary} onClick={onAlgos}>View in Manage algos</button>}
        <button style={s.secondary} onClick={onAnother}>Create another</button>
      </div>
    </div>
  )
}

const s = {
  card: {
    maxWidth: 480, margin: '48px auto 0', padding: '30px 26px', textAlign: 'center',
    background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 12,
    display: 'flex', flexDirection: 'column', alignItems: 'center',
  },
  kicker: { marginTop: 14, fontSize: 12, color: 'var(--accent)' },
  name: { margin: '6px 0 6px', fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 600, wordBreak: 'break-all' },
  message: { margin: 0, fontSize: 13, color: 'var(--text-dim)', lineHeight: 1.6 },
  chips: { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
  chip: { fontSize: 11, color: 'var(--text-dim)', padding: '3px 10px', border: '1px solid var(--border)', borderRadius: 999 },
  chipCustom: { color: 'var(--accent)', borderColor: 'var(--accent-dim)', background: 'var(--accent-soft)' },
  b: { color: 'var(--text)', fontFamily: 'var(--font-mono)', fontWeight: 500 },
  hint: { marginTop: 18, fontSize: 12, lineHeight: 1.7, color: 'var(--text-dim)', maxWidth: 380 },
  code: { fontFamily: 'var(--font-mono)', color: 'var(--text)', background: 'var(--panel-raised)', padding: '1px 6px', borderRadius: 4 },
  actions: { display: 'flex', gap: 8, marginTop: 20, flexWrap: 'wrap', justifyContent: 'center' },
  primary: { background: 'var(--accent)', color: '#0a0a0a', border: 'none', borderRadius: 8, padding: '9px 16px', fontSize: 13, fontWeight: 600, cursor: 'pointer' },
  secondary: { background: 'none', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 16px', fontSize: 13, cursor: 'pointer' },
}
