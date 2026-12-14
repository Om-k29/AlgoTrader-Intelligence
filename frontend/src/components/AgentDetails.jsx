// "Show your work" panels that sit under each agent's result line in the Agents card.

import { useState } from 'react'
import BacktestExplorer from './BacktestExplorer.jsx'

const BAR = {
  BUY: 'var(--accent)',
  SELL: 'var(--red)',
  HOLD: '#3a3633',
  ERROR: 'repeating-linear-gradient(45deg, var(--red) 0 3px, #1c1a19 3px 6px)',
}

export function formatDuration(sec) {
  if (sec === null || sec === undefined) return ''
  return sec < 1 ? `${Math.max(1, Math.round(sec * 1000))}ms` : `${sec.toFixed(1)}s`
}

// Seconds shown on an agent's row. The Strategy agent row includes its sandbox test.
export function agentSeconds(agent, timings) {
  if (!timings) return null
  if (agent === 'dynamic') {
    const v = (timings.dynamic || 0) + (timings.backtest || 0)
    return v || null
  }
  return typeof timings[agent] === 'number' ? timings[agent] : null
}

export function InterpreterDetail({ proposal }) {
  const it = proposal.interpreted
  if (!it) return null
  const conf = Math.round((Number(it.confidence) || 0) * 100)
  const basics = [['strategy', it.strategy], ['pair', it.symbol], ['timeframe', it.timeframe], ['risk', it.risk_level], ['lot', it.lot_size]]
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
  const params = Object.entries(it.params || {}).filter(([, v]) => v !== null && v !== undefined)
  return (
    <div style={s.block}>
      <div style={s.label}>Understood as</div>
      <div style={s.chips}>
        {basics.map(([k, v]) => <span key={k} style={s.chip}>{k} <b style={s.b}>{String(v)}</b></span>)}
      </div>
      {params.length > 0 && (
        <div style={s.chips}>
          {params.map(([k, v]) => <span key={k} style={{ ...s.chip, ...s.chipAccent }}>{k} <b style={s.b}>{String(v)}</b></span>)}
        </div>
      )}
      <div style={s.confRow}>
        <span style={s.dim}>Confidence</span>
        <span style={s.track}><span style={{ ...s.fill, width: `${Math.min(100, conf)}%` }} /></span>
        <b style={s.mono}>{conf}%</b>
      </div>
    </div>
  )
}

const ICON = { pass: '✓', fail: '✕', adjusted: '↻', info: '–' }
const TONE = { pass: 'var(--accent)', fail: 'var(--red)', adjusted: 'var(--accent)', info: 'var(--text-dim)' }

export function ValidatorChecks({ validation }) {
  const checks = validation?.checks || []
  if (!checks.length) return null
  const failed = checks.filter(c => c.status === 'fail').length
  return (
    <div style={s.block}>
      <div style={s.label}>
        Rules checked{' '}
        <span style={{ color: failed ? 'var(--red)' : 'var(--accent)' }}>
          {failed ? `${failed} failed` : 'all passed'}
        </span>
      </div>
      {checks.map(c => (
        <div key={c.id} style={s.rule}>
          <span style={{ ...s.icon, color: TONE[c.status] }}>{ICON[c.status] || '–'}</span>
          <span style={s.ruleLabel}>{c.label}</span>
          <span style={s.ruleDetail}>
            {c.status === 'adjusted' ? (
              <>
                lot <span style={s.old}>{c.from}</span> → <b style={{ color: 'var(--accent)' }}>{c.to}</b>{' '}
                <span style={s.pill}>auto-adjusted</span>
                <span style={s.dim}> cap {c.cap}</span>
              </>
            ) : c.detail}
          </span>
        </div>
      ))}
    </div>
  )
}

export function SafetyScan({ scan }) {
  const rules = (scan || []).filter(r => r.status !== 'info')
  if (!rules.length) return null
  const info = (scan || []).find(r => r.status === 'info')
  const failed = rules.filter(r => r.status === 'fail')
  return (
    <div style={s.block}>
      <div style={s.label}>
        Code safety scan{' '}
        <span style={{ color: failed.length ? 'var(--red)' : 'var(--accent)' }}>
          {rules.length - failed.length}/{rules.length} passed
        </span>
      </div>
      <div style={s.chips}>
        {rules.map(r => (
          <span key={r.id} title={r.detail} style={{ ...s.chip, ...(r.status === 'pass' ? s.chipAccent : s.chipRed) }}>
            {r.status === 'pass' ? '✓' : '✕'} {r.label}
          </span>
        ))}
      </div>
      {failed.map(r => <div key={r.id} style={s.failLine}>{r.label}: {r.detail}</div>)}
      {info && <div style={s.hint}>{info.label}: {info.detail}. Checked before any generated code is run.</div>}
    </div>
  )
}

const KIND_TEXT = {
  fresh: 'A new order block that price has not touched since. Price comes back, taps it, and closes the right way.',
  tapped: 'Same story, but price already touched the zone once earlier, so the zone is used up and must be ignored.',
  old: 'The zone formed long ago, outside the 50-candle window, so it is stale and must be ignored.',
  impulse_last: 'The big move is the latest candle. Price has not come back to the zone yet, so there is nothing to trade.',
}
const MARK_TEXT = { ob: 'Order block', impulse: 'Impulse', earlier_tap: 'Zone touched earlier', last: 'Last candle' }

function ScenarioChart({ chart }) {
  const { bars, zone, marks, mode, direction } = chart
  const bull = direction === 'bullish'
  const W = 640
  const H = 150
  const PX = 12
  const PY = 16
  const hi = Math.max(zone.high, ...bars.map(b => b[1]))
  const lo = Math.min(zone.low, ...bars.map(b => b[2]))
  const span = hi - lo || 1
  const x = (i) => PX + (bars.length > 1 ? i / (bars.length - 1) : 0) * (W - PX * 2)
  const y = (v) => PY + (1 - (v - lo) / span) * (H - PY * 2)
  const bw = Math.max(2, Math.min(10, ((W - PX * 2) / bars.length) * 0.55))
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
  const zoneX = x(zone.from) - bw
  const badges = marks.map((m, k) => {
    const b = bars[m.i]
    let bx = x(m.i)
    let by
    if (m.kind === 'ob' || m.kind === 'earlier_tap') by = bull ? y(zone.low) + 16 : y(zone.high) - 16
    else if (m.kind === 'impulse') { bx -= 16; by = y((b[1] + b[2]) / 2) }
    else by = bull ? y(b[1]) - 14 : y(b[2]) + 14
    return { n: k + 1, kind: m.kind, bx: clamp(bx, 12, W - 12), by: clamp(by, 12, H - 12) }
  })
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} style={s.scenarioSvg} role="img"
        aria-label="Made-up price chart with the order block zone, the impulse candle and the last candle marked">
        <rect x={zoneX} y={y(zone.high)} width={W - zoneX - 4} height={Math.max(2, y(zone.low) - y(zone.high))} rx="2"
          fill="var(--info)" fillOpacity="0.16" stroke="var(--info)" strokeDasharray="4 3" strokeWidth="0.8" />
        {mode === 'line' ? (
          <path d={bars.map((b, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(b[3]).toFixed(1)}`).join(' ')}
            fill="none" stroke="var(--text-dim)" strokeWidth="1.2" strokeLinejoin="round" />
        ) : bars.map((b, i) => {
          const top = y(Math.max(b[0], b[3]))
          const bot = y(Math.min(b[0], b[3]))
          return (
            <g key={i}>
              <line x1={x(i)} x2={x(i)} y1={y(b[1])} y2={y(b[2])} stroke="var(--text-dim)" strokeWidth="1" />
              <rect x={x(i) - bw / 2} y={top} width={bw} height={Math.max(1.6, bot - top)} rx="1"
                fill={b[3] >= b[0] ? 'var(--accent)' : 'var(--red)'} />
            </g>
          )
        })}
        {badges.map(b => (
          <g key={b.n}>
            <circle cx={b.bx} cy={b.by} r="9" fill="var(--panel)" stroke="var(--text-dim)" strokeWidth="0.8" />
            <text x={b.bx} y={b.by} textAnchor="middle" dominantBaseline="central" style={s.badgeText}>{b.n}</text>
          </g>
        ))}
      </svg>
      <div style={s.chips}>
        {badges.map(b => <span key={b.n} style={s.chip}><b style={s.b}>{b.n}</b> {MARK_TEXT[b.kind]}</span>)}
        <span style={{ ...s.chip, color: 'var(--info)', borderColor: 'var(--info-dim)' }}>dashed box = the order block zone</span>
      </div>
    </>
  )
}

function ScenarioDetail({ check }) {
  return (
    <div style={s.scenario}>
      <div style={s.scenarioHead}>
        <b style={s.b}>{check.name}</b>
        <span style={s.dim}>correct answer <b style={s.b}>{check.expected}</b></span>
        <span style={{ color: check.passed ? 'var(--accent)' : 'var(--red)' }}>
          GPT's code said <b style={s.b}>{check.got ?? 'an error'}</b> {check.passed ? '✓' : '✕'}
        </span>
      </div>
      <ScenarioChart chart={check.chart} />
      <div style={s.hint}>{KIND_TEXT[check.chart.kind]}</div>
    </div>
  )
}

export function SyntheticChecks({ checks, attempts }) {
  const [picked, setPicked] = useState(null)
  if (!checks?.length) return null
  const passed = checks.filter(c => c.passed).length
  const failing = checks.filter(c => !c.passed)
  const defaultName = (failing.find(c => c.chart) || checks.find(c => c.chart))?.name
  const selected = checks.find(c => c.name === (picked ?? defaultName))
  return (
    <div style={s.block}>
      <div style={s.label}>
        Synthetic price tests{' '}
        <span style={{ color: failing.length ? 'var(--red)' : 'var(--accent)' }}>{passed}/{checks.length} passed</span>
      </div>
      {attempts?.length > 1 && (
        <div style={s.retry}>
          {attempts.map(a => `Attempt ${a.attempt}: ${a.passed}/${a.total}`).join('  →  rewritten by the agent  →  ')}
        </div>
      )}
      <div style={s.chips}>
        {checks.map(c => (
          <button type="button" key={c.name} onClick={() => setPicked(c.name)}
            title={`Expected ${c.expected}, got ${c.got ?? 'an error'}. Click to see the chart.`}
            style={{ ...s.chip, ...s.chipBtn, ...(c.passed ? s.chipAccent : s.chipRed), ...(selected?.name === c.name ? s.chipSel : {}) }}>
            {c.passed ? '✓' : '✕'} {c.name}
          </button>
        ))}
      </div>
      {selected?.chart && <ScenarioDetail check={selected} />}
      {failing.map(c => (
        <div key={c.name} style={s.failLine}>{c.name}: expected {c.expected}, got {c.got ?? 'an error'}</div>
      ))}
      <div style={s.hint}>
        Made-up price charts drawn by code with a fixed seed. The right answers are written by us from the Order Block rules.
        GPT never sees them. Click a test to see its chart.
      </div>
    </div>
  )
}

function PriceChart({ backtest }) {
  const closes = backtest.closes || []
  const points = backtest.points || []
  if (closes.length < 2) return null
  const W = 640
  const H = 96
  const PAD = 8
  const lo = Math.min(...closes)
  const hi = Math.max(...closes)
  const span = hi - lo || 1
  const x = (f) => PAD + f * (W - PAD * 2)
  const y = (v) => PAD + (1 - (v - lo) / span) * (H - PAD * 2)
  const line = closes.map((v, i) => `${i ? 'L' : 'M'}${x(i / (closes.length - 1)).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={s.chart} role="img"
      aria-label="Price over the test period with the points where the strategy said BUY, SELL, HOLD or crashed">
      <path d={line} fill="none" stroke="var(--text-dim)" strokeWidth="1.2" strokeLinejoin="round" />
      {points.map((p, i) => {
        const cx = x(p.x)
        const cy = y(p.close)
        const tip = <title>{`${p.signal} at ${p.close}`}</title>
        if (p.signal === 'BUY') return <polygon key={i} points={`${cx},${cy - 7} ${cx - 5},${cy + 2} ${cx + 5},${cy + 2}`} fill="var(--accent)">{tip}</polygon>
        if (p.signal === 'SELL') return <polygon key={i} points={`${cx},${cy + 7} ${cx - 5},${cy - 2} ${cx + 5},${cy - 2}`} fill="var(--red)">{tip}</polygon>
        if (p.signal === 'ERROR') {
          return (
            <g key={i} stroke="var(--red)" strokeWidth="1.6">
              <line x1={cx - 4} y1={cy - 4} x2={cx + 4} y2={cy + 4} /><line x1={cx - 4} y1={cy + 4} x2={cx + 4} y2={cy - 4} />{tip}
            </g>
          )
        }
        return <circle key={i} cx={cx} cy={cy} r="2" fill="#6b6560">{tip}</circle>
      })}
    </svg>
  )
}

export function BacktestBar({ backtest }) {
  const counts = backtest?.counts || {}
  const order = ['BUY', 'SELL', 'HOLD', 'ERROR']
  const total = order.reduce((sum, k) => sum + (Number(counts[k]) || 0), 0)
  if (!total) return null
  const errors = Number(counts.ERROR) || 0
  return (
    <div style={s.block}>
      <div style={s.label}>
        Sandbox test <span style={s.dim}>run at {total} points across the last {backtest.bars} bars</span>
      </div>
      <div style={s.bar} role="img" aria-label={order.map(k => `${k} ${counts[k] || 0}`).join(', ')}>
        {order.map(k => (counts[k] ? (
          <div key={k} title={`${k}: ${counts[k]} (${Math.round(((counts[k]) / total) * 100)}%)`}
            style={{ width: `${(counts[k] / total) * 100}%`, background: BAR[k] }} />
        ) : null))}
      </div>
      <div style={s.legend}>
        {order.map(k => (
          <span key={k} style={s.legendItem}>
            <i style={{ ...s.dot, background: BAR[k] }} />{k} <b style={s.mono}>{counts[k] || 0}</b>
          </span>
        ))}
      </div>
      <PriceChart backtest={backtest} />
      <div style={{ ...s.hint, color: errors ? 'var(--red)' : 'var(--text-dim)' }}>
        {errors ? `${errors} run(s) crashed, so this strategy is not deployable.` : 'No errors: the code ran cleanly every time.'}
        {' '}Price runs left to right (older to newer). ▲ BUY, ▼ SELL, dot HOLD.
      </div>
    </div>
  )
}

export function RefinementBanner({ r }) {
  if (!r) return null
  return (
    <div style={s.block}>
      <div style={s.label}>
        Your corrections, round {r.round}{' '}
        <span style={{ color: r.fixed === r.total ? 'var(--accent)' : 'var(--red)' }}>{r.fixed} of {r.total} now correct</span>
      </div>
      {r.flags.map((f, k) => (
        <div key={k} style={s.rule}>
          <span style={{ ...s.icon, color: f.fixed ? 'var(--accent)' : f.fixed === false ? 'var(--red)' : 'var(--text-dim)' }}>
            {f.fixed ? '✓' : f.fixed === false ? '✕' : '–'}
          </span>
          <span style={s.ruleLabel}>{f.time}</span>
          <span style={s.ruleDetail}>
            should be {f.expected}, was {f.was}, now {f.now ?? 'not in the new test range'}
          </span>
        </div>
      ))}
    </div>
  )
}

export function MarketDetail({ ctx }) {
  if (!ctx) return null
  const bias = ctx.ml_bias || {}
  const sent = ctx.sentiment || {}
  const acc = ctx.ml_backtest_accuracy
  return (
    <div style={s.block}>
      <div style={s.label}>Signals read</div>
      <div style={s.chips}>
        <span style={s.chip}>news <b style={s.b}>{sent.label}</b> · {sent.articles_scored ?? 0} articles</span>
        <span style={s.chip}>ML bias <b style={s.b}>{bias.direction}</b>{bias.confidence != null ? ` · ${Math.round(bias.confidence * 100)}%` : ''}</span>
        {acc != null && <span style={s.chip}>held-out accuracy <b style={s.b}>{Math.round(acc * 100)}%</b></span>}
      </div>
      {sent.note && <div style={s.hint}>{sent.note}</div>}
    </div>
  )
}

export default function AgentDetail({ agent, proposal }) {
  if (!proposal) return null
  if (agent === 'interpreter') return <InterpreterDetail proposal={proposal} />
  if (agent === 'validator') return <ValidatorChecks validation={proposal.validation} />
  if (agent === 'dynamic') {
    const t = proposal.timings || {}
    return (
      <>
        {(t.dynamic || t.backtest) ? (
          <div style={{ ...s.chips, marginTop: 8, marginBottom: 0 }}>
            {t.dynamic ? <span style={s.chip}>code generation + tests <b style={s.b}>{formatDuration(t.dynamic)}</b></span> : null}
            {t.backtest ? <span style={s.chip}>sandbox test <b style={s.b}>{formatDuration(t.backtest)}</b></span> : null}
          </div>
        ) : null}
        <RefinementBanner r={proposal.refinement} />
        <SafetyScan scan={proposal.safety_scan} />
        <SyntheticChecks checks={proposal.synthetic_checks} attempts={proposal.synthetic_attempts} />
        {proposal.backtest?.candles ? <BacktestExplorer backtest={proposal.backtest} /> : <BacktestBar backtest={proposal.backtest} />}
      </>
    )
  }
  if (agent === 'context') return <MarketDetail ctx={proposal.market_context} />
  return null
}

const s = {
  block: { marginTop: 10, paddingLeft: 10, borderLeft: '2px solid var(--border)' },
  label: { fontSize: 11.5, fontWeight: 500, color: 'var(--text)', marginBottom: 6, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' },
  dim: { color: 'var(--text-dim)', fontWeight: 400 },
  mono: { fontFamily: 'var(--font-mono)' },
  b: { color: 'var(--text)', fontFamily: 'var(--font-mono)', fontWeight: 500 },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  chip: { fontSize: 11, color: 'var(--text-dim)', padding: '2px 8px', border: '1px solid var(--border)', borderRadius: 999 },
  chipAccent: { color: 'var(--accent)', borderColor: 'var(--accent-dim)', background: 'var(--accent-soft)' },
  chipRed: { color: 'var(--red)', borderColor: 'rgba(255,69,58,0.4)' },
  confRow: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, marginTop: 4 },
  track: { flex: '0 0 120px', height: 4, borderRadius: 2, background: 'var(--border)', display: 'inline-block' },
  fill: { display: 'block', height: '100%', borderRadius: 2, background: 'var(--accent)' },
  rule: { display: 'grid', gridTemplateColumns: '16px 150px 1fr', gap: 8, alignItems: 'baseline', padding: '3px 0', fontSize: 12 },
  icon: { fontWeight: 700, textAlign: 'center' },
  ruleLabel: { color: 'var(--text)' },
  ruleDetail: { color: 'var(--text-dim)', fontFamily: 'var(--font-mono)', fontSize: 11.5 },
  old: { textDecoration: 'line-through', color: 'var(--text-dim)' },
  pill: { fontFamily: 'var(--font-display)', fontSize: 10, color: 'var(--accent)', background: 'var(--accent-soft)', border: '1px solid var(--accent-dim)', borderRadius: 4, padding: '0 5px' },
  retry: { fontSize: 11.5, color: 'var(--text)', background: 'var(--panel-raised)', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 8px', marginBottom: 8, fontFamily: 'var(--font-mono)' },
  failLine: { fontSize: 11.5, color: 'var(--red)', fontFamily: 'var(--font-mono)', marginTop: 2 },
  hint: { fontSize: 11, color: 'var(--text-dim)', marginTop: 4 },
  bar: { display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', background: 'var(--border)' },
  legend: { display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 6, fontSize: 11.5 },
  legendItem: { display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--text-dim)' },
  dot: { width: 8, height: 8, borderRadius: 2, display: 'inline-block' },
  chart: { width: '100%', height: 'auto', display: 'block', marginTop: 8, background: 'var(--panel-raised)', borderRadius: 6 },
  chipBtn: { cursor: 'pointer', background: 'transparent', fontFamily: 'var(--font-display)' },
  chipSel: { boxShadow: '0 0 0 1.5px var(--text-dim)' },
  scenario: { marginTop: 8, padding: '10px 10px 8px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--panel-raised)' },
  scenarioHead: { display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'baseline', fontSize: 11.5, marginBottom: 6 },
  scenarioSvg: { width: '100%', height: 'auto', display: 'block' },
  badgeText: { fontSize: 10, fontWeight: 600, fill: 'var(--text)', fontFamily: 'var(--font-mono)' },
}
