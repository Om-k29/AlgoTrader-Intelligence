import { useState } from 'react'
import StrategyView from './views/StrategyView.jsx'
import AlgosView from './views/AlgosView.jsx'
import DashboardView from './views/DashboardView.jsx'
import KnowledgeView from './views/KnowledgeView.jsx'

const TABS = [
  { key: 'strategy', label: 'Create strategy' },
  { key: 'algos', label: 'Manage algos' },
  { key: 'dashboard', label: 'Analytics' },
  { key: 'knowledge', label: 'Knowledge base' },
]

export default function App() {
  const [tab, setTab] = useState('strategy')
  const [refreshKey, setRefreshKey] = useState(0)
  const [dashboardAlgo, setDashboardAlgo] = useState(null)

  function goToDashboard(algo) {
    setDashboardAlgo(algo)
    setTab('dashboard')
  }

  return (
    <div style={s.page}>
      <header style={s.header}>
        <div style={s.brand}>
          <span style={s.brandMark}>A</span>
          <span style={s.brandName}>AlgoTrader <span style={{ color: 'var(--text-dim)' }}>Intelligence</span></span>
        </div>
        <nav style={s.nav}>
          {TABS.map(t => (
            <button key={t.key} style={s.navBtn(tab === t.key)} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div style={s.status}><span style={s.statusDot} /> Local · Demo mode</div>
      </header>

      <main style={s.main}>
        <div style={{ display: tab === 'strategy' ? 'block' : 'none' }}>
          <StrategyView
            onDeployed={() => setRefreshKey(k => k + 1)}
            onGoToAlgos={() => setTab('algos')}
            onGoToKnowledge={() => setTab('knowledge')}
          />
        </div>
        <div style={{ display: tab === 'algos' ? 'block' : 'none' }}>
          <AlgosView onViewDashboard={goToDashboard} refreshKey={refreshKey} />
        </div>
        <div style={{ display: tab === 'dashboard' ? 'block' : 'none' }}>
          <DashboardView selectedAlgo={dashboardAlgo} setSelectedAlgo={setDashboardAlgo} />
        </div>
        <div style={{ display: tab === 'knowledge' ? 'block' : 'none' }}>
          <KnowledgeView />
        </div>
      </main>
    </div>
  )
}

const s = {
  page: { minHeight: '100vh', display: 'flex', flexDirection: 'column' },
  header: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 24, flexWrap: 'wrap',
    padding: '0 20px', minHeight: 48, borderBottom: '1px solid var(--border)', background: 'var(--panel)',
  },
  brand: { display: 'flex', alignItems: 'center', gap: 10 },
  brandMark: {
    width: 22, height: 22, borderRadius: 6, background: 'var(--accent)', color: '#0a0a0a',
    display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13,
  },
  brandName: { fontWeight: 600, fontSize: 13, letterSpacing: '-0.005em' },
  nav: { display: 'flex', gap: 4, alignSelf: 'stretch' },
  navBtn: (active) => ({
    background: 'none', border: 'none', cursor: 'pointer', padding: '0 12px',
    color: active ? 'var(--text)' : 'var(--text-dim)', fontSize: 13, fontWeight: active ? 500 : 400,
    borderBottom: `2px solid ${active ? 'var(--text)' : 'transparent'}`, marginBottom: -1,
  }),
  status: {
    display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--accent)',
    background: 'var(--accent-soft)', border: '1px solid var(--accent-dim)', borderRadius: 999, padding: '4px 11px',
  },
  statusDot: { width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block' },
  main: { flex: 1, width: '100%' },
}
