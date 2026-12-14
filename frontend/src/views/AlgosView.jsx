import { useState, useEffect, useCallback } from 'react'
import { listAlgos, toggleAlgo, deleteAlgo } from '../api/client.js'

export default function AlgosView({ onViewDashboard, refreshKey }) {
  const [algos, setAlgos] = useState([])
  const [busy, setBusy] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null)

  const refresh = useCallback(() => {
    listAlgos().then(setAlgos).catch(() => {})
  }, [])
  useEffect(() => { refresh() }, [refresh, refreshKey])

  async function handleToggle(algo) {
    setBusy(algo)
    try {
      await toggleAlgo(algo)
      await refresh()
    } finally {
      setBusy(null)
    }
  }

  async function handleDelete(algo) {
    setBusy(algo)
    try {
      await deleteAlgo(algo)
      setConfirmDelete(null)
      await refresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <section style={s.wrap}>
      <div style={s.headRow}>
        <h1 style={s.h1}>Manage algos</h1>
        <button style={s.refreshBtn} onClick={refresh}>↻ refresh</button>
      </div>
      <p style={s.sub}>Pause, resume, or remove any deployed strategy. Pausing stops the live evaluation loop from touching it — MT5 sees the change on its next scan.</p>

      {algos.length === 0 ? (
        <p style={s.empty}>Nothing deployed yet.</p>
      ) : (
        <div style={s.list}>
          {algos.map(a => (
            <div key={a.algo} style={s.row(a.active)}>
              <div style={s.rowMain}>
                <div style={s.nameLine}>
                  <span style={s.name}>{a.algo}</span>
                  <span style={s.statusTag(a.active)}>{a.active ? 'ACTIVE' : 'PAUSED'}</span>
                </div>
                <div style={s.meta}>
                  <span>{a.symbol}</span>
                  <span style={s.dot}>·</span>
                  <span style={{ color: a.strategy === 'dynamic' ? 'var(--amber)' : 'var(--text-dim)' }}>
                    {a.strategy === 'dynamic' ? 'CUSTOM' : a.strategy}
                  </span>
                  <span style={s.dot}>·</span>
                  <span>lot {a.lot}</span>
                </div>
              </div>

              <div style={s.actions}>
                <button style={s.viewBtn} onClick={() => onViewDashboard(a.algo)}>ANALYTICS</button>
                <button style={s.toggleBtn(a.active)} onClick={() => handleToggle(a.algo)} disabled={busy === a.algo}>
                  {a.active ? 'PAUSE' : 'RESUME'}
                </button>
                {confirmDelete === a.algo ? (
                  <>
                    <button style={s.confirmBtn} onClick={() => handleDelete(a.algo)} disabled={busy === a.algo}>CONFIRM</button>
                    <button style={s.cancelBtn} onClick={() => setConfirmDelete(null)}>CANCEL</button>
                  </>
                ) : (
                  <button style={s.deleteBtn} onClick={() => setConfirmDelete(a.algo)}>DELETE</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

const s = {
  wrap: { maxWidth: 900, margin: '0 auto', padding: '48px 32px' },
  headRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' },
  h1: { fontSize: 28, margin: 0, fontWeight: 700, letterSpacing: '-0.01em' },
  refreshBtn: {
    background: 'none', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--text-dim)',
    cursor: 'pointer', fontSize: 11, fontFamily: 'var(--font-mono)', padding: '6px 10px',
  },
  sub: { color: 'var(--text-dim)', fontSize: 14, lineHeight: 1.6, maxWidth: 560, margin: '10px 0 32px' },
  empty: { color: 'var(--text-dim)', fontSize: 13 },
  list: { display: 'flex', flexDirection: 'column', gap: 10 },
  row: (active) => ({
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    background: 'var(--panel)', border: `1px solid ${active ? 'var(--border)' : 'var(--amber-dim)'}`,
    borderRadius: 8, padding: '14px 18px', opacity: active ? 1 : 0.75,
  }),
  rowMain: {},
  nameLine: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 },
  name: { fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 600 },
  statusTag: (active) => ({
    fontFamily: 'var(--font-mono)', fontSize: 9, letterSpacing: '0.06em', padding: '2px 6px', borderRadius: 3,
    color: active ? 'var(--green)' : 'var(--amber)',
    border: `1px solid ${active ? 'var(--green)' : 'var(--amber)'}`,
  }),
  meta: { fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-dim)', display: 'flex', gap: 6 },
  dot: { color: 'var(--border)' },
  actions: { display: 'flex', gap: 8 },
  viewBtn: {
    background: 'none', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--text-dim)',
    cursor: 'pointer', fontSize: 10, fontFamily: 'var(--font-mono)', padding: '7px 10px', letterSpacing: '0.03em',
  },
  toggleBtn: (active) => ({
    background: 'none', border: `1px solid ${active ? 'var(--amber)' : 'var(--green)'}`, borderRadius: 4,
    color: active ? 'var(--amber)' : 'var(--green)', cursor: 'pointer', fontSize: 10,
    fontFamily: 'var(--font-mono)', padding: '7px 10px', letterSpacing: '0.03em',
  }),
  deleteBtn: {
    background: 'none', border: '1px solid var(--red)', borderRadius: 4, color: 'var(--red)',
    cursor: 'pointer', fontSize: 10, fontFamily: 'var(--font-mono)', padding: '7px 10px', letterSpacing: '0.03em',
  },
  confirmBtn: {
    background: 'var(--red)', border: 'none', borderRadius: 4, color: '#0b0f14',
    cursor: 'pointer', fontSize: 10, fontFamily: 'var(--font-mono)', padding: '7px 10px', fontWeight: 600,
  },
  cancelBtn: {
    background: 'none', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--text-dim)',
    cursor: 'pointer', fontSize: 10, fontFamily: 'var(--font-mono)', padding: '7px 10px',
  },
}
