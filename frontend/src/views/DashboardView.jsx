import { useState, useEffect } from 'react'
import { listAlgos, getDashboard } from '../api/client.js'
import EquityChart from '../components/EquityChart.jsx'

export default function DashboardView({ selectedAlgo, setSelectedAlgo }) {
  const [algos, setAlgos] = useState([])
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => { listAlgos().then(setAlgos).catch(() => {}) }, [])

  useEffect(() => {
    if (!selectedAlgo) return
    setLoading(true)
    setError(null)
    setData(null)
    getDashboard(selectedAlgo)
      .then(setData)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [selectedAlgo])

  return (
    <section style={s.wrap}>
      <h1 style={s.h1}>Analytics</h1>
      <p style={s.sub}>Win rate, P&amp;L, and trade history — same metrics as AlgoTrader Terminal's original dashboard.</p>

      <select style={s.select} value={selectedAlgo || ''} onChange={e => setSelectedAlgo(e.target.value)}>
        <option value="" disabled>Select an algo…</option>
        {algos.map(a => <option key={a.algo} value={a.algo}>{a.algo}</option>)}
      </select>

      {loading && <p style={s.muted}>Loading…</p>}
      {error && <p style={s.error}>{error}</p>}

      {data && (
        <>
          <DailyLimitBar data={data} />
          <div style={s.statGrid}>
            <Stat label="TOTAL TRADES" value={data.totalTrades} />
            <Stat label="WIN RATE" value={`${data.winRate}%`} accent="var(--green)" />
            <Stat label="NET PROFIT" value={`$${data.netProfit}`} accent={parseFloat(data.netProfit) >= 0 ? 'var(--green)' : 'var(--red)'} />
            <Stat label="PROFIT FACTOR" value={data.profitFactor} />
            <Stat label="WINS / LOSSES" value={`${data.wins} / ${data.losses}`} />
            <Stat label="BUY / SELL" value={`${data.buyTrades} / ${data.sellTrades}`} />
          </div>

          <EquityChart trades={[...data.trades].reverse()} algo={selectedAlgo} />

          <h2 style={s.h2}>Trade history <span style={s.istNote}>times in IST</span></h2>
          {data.trades.length === 0 ? (
            <p style={s.muted}>No trades yet.</p>
          ) : (
            <div style={s.tableWrap}>
              <table style={s.table}>
                <thead>
                  <tr>
                    {['Time (IST)', 'Type', 'Lot', 'Price', 'SL', 'TP', 'Profit'].map(h => (
                      <th key={h} style={s.th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.trades.map((t, i) => (
                    <tr key={i}>
                      <td style={s.td}>{t.time}</td>
                      <td style={{ ...s.td, color: t.type === 'BUY' ? 'var(--green)' : 'var(--red)' }}>{t.type}</td>
                      <td style={s.td}>{t.lot}</td>
                      <td style={s.td}>{t.price}</td>
                      <td style={s.td}>{t.sl}</td>
                      <td style={s.td}>{t.tp}</td>
                      <td style={{ ...s.td, color: t.profit >= 0 ? 'var(--green)' : 'var(--red)' }}>{t.profit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function Stat({ label, value, accent }) {
  return (
    <div style={s.statCard}>
      <div style={s.statLabel}>{label}</div>
      <div style={{ ...s.statValue, color: accent || 'var(--text)' }}>{value}</div>
    </div>
  )
}

// Today's realized P&L against the algo's daily max-loss limit (set under Advanced settings).
function DailyLimitBar({ data }) {
  const pnl = parseFloat(data.todayProfit)
  const limit = data.maxDailyLoss
  const used = limit ? Math.min(100, Math.max(0, (-pnl / limit) * 100)) : 0
  return (
    <div style={{ ...s.limitBar, ...(data.dailyLossHit ? s.limitBarHit : {}) }}>
      <div style={s.limitTop}>
        <span>Today's P&amp;L <b style={{ color: pnl < 0 ? 'var(--red)' : 'var(--text)', fontFamily: 'var(--font-mono)' }}>${data.todayProfit}</b></span>
        <span style={{ color: data.dailyLossHit ? 'var(--red)' : 'var(--text-dim)' }}>
          {!limit ? 'No daily loss limit set' : data.dailyLossHit ? `Limit of $${limit} reached, no new trades today` : `Daily loss limit $${limit}`}
        </span>
      </div>
      {limit ? (
        <div style={s.limitTrack}><div style={{ ...s.limitFill, width: `${used}%`, background: data.dailyLossHit ? 'var(--red)' : 'var(--accent)' }} /></div>
      ) : null}
    </div>
  )
}

const s = {
  limitBar: { marginTop: 20, padding: '12px 16px', borderRadius: 10, background: 'var(--panel)', border: '1px solid var(--border)', fontSize: 13 },
  limitBarHit: { borderColor: 'rgba(255,69,58,0.4)' },
  limitTop: { display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' },
  limitTrack: { height: 4, borderRadius: 2, background: 'var(--border)', marginTop: 10 },
  limitFill: { height: '100%', borderRadius: 2 },
  wrap: { maxWidth: 900, margin: '0 auto', padding: '48px 32px' },
  h1: { fontSize: 28, margin: '0 0 10px', fontWeight: 700, letterSpacing: '-0.01em' },
  h2: { fontSize: 16, margin: '32px 0 14px', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)', letterSpacing: '0.03em' },
  sub: { color: 'var(--text-dim)', fontSize: 14, lineHeight: 1.6, maxWidth: 560, margin: '0 0 24px' },
  select: {
    background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)',
    fontFamily: 'var(--font-mono)', fontSize: 13, padding: '10px 12px', minWidth: 220, outline: 'none',
  },
  istNote: { fontSize: 11, fontWeight: 400, marginLeft: 8, color: 'var(--text-dim)' },
  muted: { color: 'var(--text-dim)', fontFamily: 'var(--font-mono)', fontSize: 13, marginTop: 20 },
  error: { color: 'var(--red)', fontFamily: 'var(--font-mono)', fontSize: 13, marginTop: 20 },
  statGrid: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginTop: 24 },
  statCard: { background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 8, padding: '16px 18px' },
  statLabel: { fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-dim)', letterSpacing: '0.06em', marginBottom: 6 },
  statValue: { fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 600 },
  tableWrap: { border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' },
  table: { width: '100%', borderCollapse: 'collapse', fontFamily: 'var(--font-mono)', fontSize: 12 },
  th: {
    textAlign: 'left', padding: '10px 12px', background: 'var(--panel-raised)',
    color: 'var(--text-dim)', fontSize: 10, letterSpacing: '0.05em', borderBottom: '1px solid var(--border)',
  },
  td: { padding: '9px 12px', borderBottom: '1px solid var(--border)', color: 'var(--text)' },
}
