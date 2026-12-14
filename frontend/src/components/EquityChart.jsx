import { useMemo, useState } from 'react'

// Plain SVG, no chart library. `trades` must be oldest -> newest.
const W = 720
const PAD = { l: 58, r: 16, t: 16, b: 32 }
const INNER_W = W - PAD.l - PAD.r
const money = (n) => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`

export default function EquityChart({ trades, algo }) {
  const [hover, setHover] = useState(null)

  const points = useMemo(() => {
    let total = 0
    return trades.map((t, i) => {
      const pnl = Number(t.profit) || 0
      total += pnl
      return { n: i + 1, time: t.time, type: t.type, pnl, total }
    })
  }, [trades])

  if (points.length === 0) {
    return (
      <div style={s.card}>
        <div style={s.title}>Equity curve</div>
        <p style={s.empty}>The graph appears after the first closed trade.</p>
      </div>
    )
  }

  const n = points.length
  const finalTotal = points[n - 1].total
  const color = finalTotal >= 0 ? 'var(--accent)' : 'var(--red)'

  // ---- equity curve (origin = 0 before the first trade)
  const H = 230
  const innerH = H - PAD.t - PAD.b
  const series = [0, ...points.map(p => p.total)]
  const lo = Math.min(...series)
  const hi = Math.max(...series)
  const span = hi - lo || 1
  const yMin = lo - span * 0.12
  const yMax = hi + span * 0.12
  const x = (i) => PAD.l + (i / n) * INNER_W
  const y = (v) => PAD.t + (1 - (v - yMin) / (yMax - yMin)) * innerH
  const line = series.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
  const area = `${line} L${x(n).toFixed(1)} ${y(0).toFixed(1)} L${x(0).toFixed(1)} ${y(0).toFixed(1)} Z`
  const ticks = [0, 1, 2, 3].map(k => yMin + ((yMax - yMin) * k) / 3)
  const decimals = yMax - yMin < 10 ? 2 : 0

  function onMove(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    const vx = ((e.clientX - rect.left) / rect.width) * W
    const i = Math.round(((vx - PAD.l) / INNER_W) * n)
    setHover(Math.min(n, Math.max(1, i)) - 1)
  }

  const hp = hover !== null ? points[hover] : null
  const tipX = hp ? Math.min(Math.max(x(hover + 1) + 10, PAD.l), W - 196) : 0

  // ---- per-trade bars
  const BH = 120
  const bInner = BH - 20 - 16
  const pLo = Math.min(0, ...points.map(p => p.pnl))
  const pHi = Math.max(0, ...points.map(p => p.pnl))
  const pSpan = pHi - pLo || 1
  const by = (v) => 20 + (1 - (v - pLo) / pSpan) * bInner
  const slot = INNER_W / n
  const barW = Math.min(28, slot * 0.7)

  return (
    <div style={s.card}>
      <div style={s.head}>
        <div>
          <div style={s.title}>Equity curve{algo ? ` · ${algo}` : ''}</div>
          <div style={s.sub}>Total profit after each closed trade. Times are IST.</div>
        </div>
        <div style={{ ...s.total, color }}>{money(finalTotal)}</div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} style={s.svg} role="img"
        aria-label={`Equity curve with ${n} trades, total ${money(finalTotal)}`}
        onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {ticks.map((v, k) => (
          <g key={k}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--border-soft)" />
            <text x={PAD.l - 8} y={y(v) + 3} textAnchor="end" style={s.axis}>{v < 0 ? '-' : ''}${Math.abs(v).toFixed(decimals)}</text>
          </g>
        ))}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="var(--text-dim)" strokeDasharray="4 4" />
        <path d={area} fill={color} opacity="0.1" />
        <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle key={p.n} cx={x(i + 1)} cy={y(p.total)} r={hover === i ? 4.5 : n > 60 ? 0 : 2.5} fill={color} />
        ))}
        <text x={PAD.l} y={H - 8} textAnchor="start" style={s.axis}>{points[0].time}</text>
        {n > 1 && <text x={W - PAD.r} y={H - 8} textAnchor="end" style={s.axis}>{points[n - 1].time}</text>}

        {hp && (
          <g pointerEvents="none">
            <line x1={x(hover + 1)} x2={x(hover + 1)} y1={PAD.t} y2={PAD.t + innerH} stroke="var(--text-dim)" strokeDasharray="2 3" />
            <rect x={tipX} y={PAD.t + 4} width="186" height="66" rx="6" fill="var(--panel-raised)" stroke="var(--border)" />
            <text x={tipX + 10} y={PAD.t + 21} style={s.tipHead}>Trade {hp.n} · {hp.type}</text>
            <text x={tipX + 10} y={PAD.t + 36} style={s.tip}>{hp.time}</text>
            <text x={tipX + 10} y={PAD.t + 51} style={{ ...s.tip, fill: hp.pnl >= 0 ? 'var(--accent)' : 'var(--red)' }}>Profit {money(hp.pnl)}</text>
            <text x={tipX + 10} y={PAD.t + 64} style={s.tip}>Total {money(hp.total)}</text>
          </g>
        )}
      </svg>

      <div style={s.subTitle}>Profit per trade</div>
      <svg viewBox={`0 0 ${W} ${BH}`} style={s.svg} role="img" aria-label="Profit of each trade">
        <line x1={PAD.l} x2={W - PAD.r} y1={by(0)} y2={by(0)} stroke="var(--text-dim)" strokeDasharray="4 4" />
        <text x={PAD.l - 8} y={by(pHi) + 3} textAnchor="end" style={s.axis}>${pHi.toFixed(pSpan < 10 ? 2 : 0)}</text>
        <text x={PAD.l - 8} y={by(pLo) + 3} textAnchor="end" style={s.axis}>{pLo < 0 ? '-' : ''}${Math.abs(pLo).toFixed(pSpan < 10 ? 2 : 0)}</text>
        {points.map((p, i) => {
          const top = Math.min(by(p.pnl), by(0))
          const h = Math.max(1.5, Math.abs(by(p.pnl) - by(0)))
          return (
            <rect key={p.n} x={PAD.l + slot * i + (slot - barW) / 2} y={top} width={barW} height={h} rx="2"
              fill={p.pnl >= 0 ? 'var(--accent)' : 'var(--red)'} opacity="0.9">
              <title>{`Trade ${p.n} · ${p.type} · ${p.time} · ${money(p.pnl)}`}</title>
            </rect>
          )
        })}
      </svg>
    </div>
  )
}

const s = {
  card: { marginTop: 20, padding: '16px 18px', borderRadius: 10, background: 'var(--panel)', border: '1px solid var(--border)' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 6 },
  title: { fontSize: 13, fontWeight: 600 },
  sub: { fontSize: 12, color: 'var(--text-dim)', marginTop: 2 },
  total: { fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 600 },
  empty: { fontSize: 12, color: 'var(--text-dim)', margin: '8px 0 0' },
  svg: { width: '100%', height: 'auto', display: 'block' },
  subTitle: { fontSize: 12, color: 'var(--text-dim)', margin: '10px 0 0' },
  axis: { fontSize: 10, fill: 'var(--text-dim)', fontFamily: 'var(--font-mono)' },
  tipHead: { fontSize: 11, fill: 'var(--text)', fontWeight: 600 },
  tip: { fontSize: 10.5, fill: 'var(--text-dim)', fontFamily: 'var(--font-mono)' },
}
