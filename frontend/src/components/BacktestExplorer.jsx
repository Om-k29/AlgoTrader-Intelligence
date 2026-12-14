import { useContext, useEffect, useRef, useState } from 'react'
import { AgentActions } from './AgentActions.js'

// The generated strategy was run on each of the last ~300 real candles (seeing only the candles up to that one,
// like live). This shows the result so a person can check it: the chart, the candle -> signal list, and a way to
// flag a wrong signal so the Dynamic Strategy Agent runs again with that correction.

const TONE = { BUY: 'var(--accent)', SELL: 'var(--red)', HOLD: 'var(--text-dim)', ERROR: 'var(--red)' }
const BAR = { BUY: 'var(--accent)', SELL: 'var(--red)', HOLD: '#3a3633', ERROR: 'repeating-linear-gradient(45deg, var(--red) 0 3px, #1c1a19 3px 6px)' }

function CandleChart({ candles, points, selected, hover, onPick, onHover }) {
  const W = 640
  const H = 190
  const PX = 8
  const PY = 18
  const n = candles.length
  const lo = Math.min(...candles.map(c => c[2]))
  const hi = Math.max(...candles.map(c => c[1]))
  const span = hi - lo || 1
  const slot = (W - PX * 2) / n
  const x = (i) => PX + (i + 0.5) * slot
  const y = (v) => PY + (1 - (v - lo) / span) * (H - PY * 2)
  const body = Math.max(1, slot * 0.7)
  const idxAt = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const vx = ((e.clientX - r.left) / r.width) * W
    return Math.min(n - 1, Math.max(0, Math.floor((vx - PX) / slot)))
  }
  const active = hover ?? selected
  const clampY = (v) => Math.min(H - 4, Math.max(4, v))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={s.chart} role="img" onMouseMove={e => onHover(idxAt(e))}
      onMouseLeave={() => onHover(null)} onClick={e => onPick(idxAt(e))}
      aria-label="Candles from the last test period with the BUY and SELL signals the strategy gave">
      {active !== null && active !== undefined && (
        <rect x={x(active) - Math.max(slot, 3)} y={PY - 10} width={Math.max(slot, 3) * 2} height={H - PY * 2 + 20} fill="var(--text)" opacity="0.1" />
      )}
      {candles.map((c, i) => {
        const top = y(Math.max(c[0], c[3]))
        const bot = y(Math.min(c[0], c[3]))
        return (
          <g key={i}>
            <line x1={x(i)} x2={x(i)} y1={y(c[1])} y2={y(c[2])} stroke="var(--text-dim)" strokeWidth="0.8" />
            <rect x={x(i) - body / 2} y={top} width={body} height={Math.max(1, bot - top)} fill={c[3] >= c[0] ? 'var(--accent)' : 'var(--red)'} opacity="0.55" />
          </g>
        )
      })}
      {points.map((p, i) => {
        const c = candles[i]
        const big = i === selected
        const r = big ? 6 : 4
        if (p.signal === 'BUY') {
          const b = clampY(y(c[2]) + 4)
          return <polygon key={i} points={`${x(i)},${b} ${x(i) - r},${b + r * 1.8} ${x(i) + r},${b + r * 1.8}`} fill="var(--accent)" />
        }
        if (p.signal === 'SELL') {
          const b = clampY(y(c[1]) - 4)
          return <polygon key={i} points={`${x(i)},${b} ${x(i) - r},${b - r * 1.8} ${x(i) + r},${b - r * 1.8}`} fill="var(--red)" />
        }
        if (p.signal === 'ERROR') {
          return <g key={i} stroke="var(--red)" strokeWidth="1.4"><line x1={x(i) - 3} y1={y(c[3]) - 3} x2={x(i) + 3} y2={y(c[3]) + 3} /><line x1={x(i) - 3} y1={y(c[3]) + 3} x2={x(i) + 3} y2={y(c[3]) - 3} /></g>
        }
        return null
      })}
    </svg>
  )
}

export default function BacktestExplorer({ backtest }) {
  const { onRefine, refining, refineError } = useContext(AgentActions)
  const { candles, points, counts } = backtest
  const [selected, setSelected] = useState(null)
  const [hover, setHover] = useState(null)
  const [filter, setFilter] = useState('ACTION')
  const [flags, setFlags] = useState({})
  const [asking, setAsking] = useState(null)
  const rowRefs = useRef({})

  const total = points.length
  const n = (sig) => counts[sig] || 0
  const filters = [['ACTION', `BUY and SELL (${n('BUY') + n('SELL')})`], ['ALL', `All candles (${total})`], ['HOLD', `HOLD (${n('HOLD')})`], ...(n('ERROR') ? [['ERROR', `Errors (${n('ERROR')})`]] : [])]
  const rows = points.filter(p => filter === 'ALL' || (filter === 'ACTION' ? p.signal === 'BUY' || p.signal === 'SELL' : p.signal === filter))
  const flagCount = Object.keys(flags).length
  const shown = hover ?? selected
  const info = shown !== null && shown !== undefined ? points[shown] : null

  useEffect(() => {
    if (selected !== null) rowRefs.current[selected]?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])

  const setFlag = (i, expected) => { setFlags(f => ({ ...f, [i]: expected })); setAsking(null) }
  const clearFlag = (i) => setFlags(f => { const { [i]: _drop, ...rest } = f; return rest })

  return (
    <div style={s.block}>
      <div style={s.label}>
        Real-data test <span style={s.dim}>every one of the last {total} candles</span>
      </div>
      <div style={s.explain}>
        The strategy was run on each candle, seeing only the candles up to that one, exactly like live.
        Check a few BUY and SELL candles against the chart. If a signal is wrong, flag it and the Dynamic agent rewrites the strategy.
      </div>

      <div style={s.bar} role="img" aria-label={['BUY', 'SELL', 'HOLD', 'ERROR'].map(k => `${k} ${n(k)}`).join(', ')}>
        {['BUY', 'SELL', 'HOLD', 'ERROR'].map(k => (n(k) ? <div key={k} title={`${k}: ${n(k)}`} style={{ width: `${(n(k) / total) * 100}%`, background: BAR[k] }} /> : null))}
      </div>
      <div style={s.legend}>
        {['BUY', 'SELL', 'HOLD', 'ERROR'].map(k => (
          <span key={k} style={s.legendItem}><i style={{ ...s.dot, background: BAR[k] }} />{k} <b style={s.mono}>{n(k)}</b></span>
        ))}
      </div>

      <CandleChart candles={candles} points={points} selected={selected} hover={hover} onPick={setSelected} onHover={setHover} />
      <div style={s.info} aria-live="polite">
        {info
          ? <>Candle {info.i + 1} · {info.time} · close <b style={s.mono}>{info.close}</b> → <b style={{ color: TONE[info.signal] }}>{info.signal}</b></>
          : 'Hover or click a candle to see its time, price and signal. ▲ BUY below the candle, ▼ SELL above it.'}
      </div>

      <div style={s.filters}>
        {filters.map(([key, label]) => (
          <button key={key} type="button" onClick={() => setFilter(key)} style={{ ...s.filter, ...(filter === key ? s.filterOn : {}) }}>{label}</button>
        ))}
      </div>

      <div style={s.table} role="table" aria-label="Candle and the signal the strategy gave">
        <div style={{ ...s.row, ...s.head }} role="row">
          <span>#</span><span>Candle time (IST)</span><span>Close</span><span>Signal</span><span>Is it right?</span>
        </div>
        <div style={s.scroll}>
          {rows.length === 0 && (
            <div style={s.empty}>
              {filter === 'ACTION'
                ? `No BUY or SELL on any of the last ${total} candles. If it should have fired somewhere, open "All candles" and flag that candle.`
                : 'Nothing in this group.'}
            </div>
          )}
          {rows.map(p => (
            <div key={p.i} ref={el => { rowRefs.current[p.i] = el }} role="row"
              style={{ ...s.row, ...(selected === p.i ? s.rowOn : {}), ...(flags[p.i] ? s.rowFlag : {}) }} onClick={() => setSelected(p.i)}>
              <span style={s.dim}>{p.i + 1}</span>
              <span>{p.time}</span>
              <span style={s.mono}>{p.close}</span>
              <span style={{ color: TONE[p.signal], fontWeight: 600 }} title={p.error || ''}>{p.signal}</span>
              <span onClick={e => e.stopPropagation()} style={s.cell}>
                {flags[p.i] ? (
                  <>
                    <span style={s.flagText}>should be {flags[p.i]}</span>
                    <button type="button" aria-label="Remove this flag" style={s.x} onClick={() => clearFlag(p.i)}>×</button>
                  </>
                ) : asking === p.i ? (
                  ['BUY', 'SELL', 'HOLD'].filter(sig => sig !== p.signal).map(sig => (
                    <button key={sig} type="button" style={s.pick} onClick={() => setFlag(p.i, sig)}>{sig}</button>
                  ))
                ) : (
                  <button type="button" style={s.wrong} onClick={() => setAsking(p.i)}>Wrong?</button>
                )}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div style={s.footer}>
        <span style={s.dim}>
          {flagCount ? `${flagCount} candle${flagCount > 1 ? 's' : ''} flagged` : 'Nothing flagged. Looks right? Just continue.'}
        </span>
        <button type="button" disabled={!flagCount || refining || !onRefine} style={s.fix}
          onClick={() => onRefine(Object.entries(flags).map(([i, expected]) => ({ index: Number(i), expected })))}>
          {refining ? 'Dynamic agent is rewriting…' : `Fix with the Dynamic agent${flagCount ? ` (${flagCount})` : ''}`}
        </button>
      </div>
      {refineError && <div style={s.error}>{refineError}</div>}
    </div>
  )
}

const s = {
  block: { marginTop: 14, paddingLeft: 10, borderLeft: '2px solid var(--border)' },
  label: { fontSize: 12, fontWeight: 500, marginBottom: 4, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' },
  dim: { color: 'var(--text-dim)', fontWeight: 400 },
  mono: { fontFamily: 'var(--font-mono)' },
  explain: { fontSize: 11.5, color: 'var(--text-dim)', lineHeight: 1.6, marginBottom: 8 },
  bar: { display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', background: 'var(--border)' },
  legend: { display: 'flex', gap: 14, flexWrap: 'wrap', margin: '6px 0 8px', fontSize: 11.5 },
  legendItem: { display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--text-dim)' },
  dot: { width: 8, height: 8, borderRadius: 2, display: 'inline-block' },
  chart: { width: '100%', height: 'auto', display: 'block', background: 'var(--panel-raised)', borderRadius: 6, cursor: 'crosshair' },
  info: { fontSize: 11.5, color: 'var(--text-dim)', minHeight: 18, margin: '6px 0 10px' },
  filters: { display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 },
  filter: { fontSize: 11, padding: '3px 10px', borderRadius: 999, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-dim)', cursor: 'pointer' },
  filterOn: { color: 'var(--text)', borderColor: 'var(--text-dim)', background: 'var(--panel-raised)' },
  table: { border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden', background: 'var(--panel-raised)' },
  scroll: { maxHeight: 250, overflowY: 'auto' },
  row: { display: 'grid', gridTemplateColumns: '38px 1.7fr 1fr 62px 1.3fr', gap: 8, alignItems: 'center', padding: '6px 10px', fontSize: 12, borderTop: '1px solid var(--border-soft)', cursor: 'pointer' },
  head: { color: 'var(--text-dim)', fontSize: 11, cursor: 'default', borderTop: 'none', background: 'var(--panel)' },
  rowOn: { background: 'rgba(235,232,228,0.07)' },
  rowFlag: { boxShadow: 'inset 3px 0 0 var(--red)' },
  cell: { display: 'inline-flex', gap: 6, alignItems: 'center' },
  empty: { padding: '14px 12px', fontSize: 12, color: 'var(--text-dim)', lineHeight: 1.6 },
  wrong: { fontSize: 11, padding: '2px 9px', borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-dim)', cursor: 'pointer' },
  pick: { fontSize: 11, padding: '2px 8px', borderRadius: 6, border: '1px solid var(--text-dim)', background: 'transparent', color: 'var(--text)', cursor: 'pointer' },
  flagText: { color: 'var(--red)', fontSize: 11.5 },
  x: { border: 'none', background: 'none', color: 'var(--text-dim)', fontSize: 14, cursor: 'pointer', padding: 0 },
  footer: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 10, fontSize: 12 },
  fix: { background: 'var(--accent)', color: '#0a0a0a', border: 'none', borderRadius: 8, padding: '8px 14px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' },
  error: { marginTop: 8, fontSize: 12, color: 'var(--red)' },
}
