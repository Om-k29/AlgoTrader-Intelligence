export default function StrategyPrompt({ text, setText, onSubmit, loading }) {
  return (
    <form onSubmit={onSubmit} style={s.promptForm}>
      <span style={s.prompt}>&gt;</span>
      <input
        style={s.promptInput}
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="buy or sell euro based on fair value gaps"
        disabled={loading}
      />
      <button style={s.goBtn} type="submit" disabled={loading || !text.trim()}>
        {loading ? 'WORKING…' : 'INTERPRET →'}
      </button>
    </form>
  )
}

const s = {
  promptForm: {
    display: 'flex', alignItems: 'center', gap: 10,
    background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 6,
    padding: '14px 16px', fontFamily: 'var(--font-mono)',
  },
  prompt: { color: 'var(--amber)', fontSize: 15 },
  promptInput: {
    flex: 1, background: 'transparent', border: 'none', outline: 'none',
    color: 'var(--text)', fontFamily: 'var(--font-mono)', fontSize: 14,
  },
  goBtn: {
    background: 'var(--amber)', color: '#12181f', border: 'none', borderRadius: 4,
    padding: '8px 14px', fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 600,
    letterSpacing: '0.03em', cursor: 'pointer', whiteSpace: 'nowrap',
  },
}
