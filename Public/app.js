let algos = [];
let allTrades = [];
let currentTradeFile = null;
let accountBalance = 10000; // Starting balance

document.addEventListener("DOMContentLoaded", () => {
  checkHealth();
  loadAlgos();
  setupNav();
  setupForm();
  setupSearch();
  startClock();
});

function startClock() {
  function updateTime() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-US', { hour12: false }) + ' UTC';
    const el = document.getElementById('terminalTime');
    if (el) el.textContent = timeStr;
  }
  updateTime();
  setInterval(updateTime, 1000);
}

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    document.getElementById("statusDot").className = "status-dot " + (data.mt5PathExists ? "online" : "offline");
    document.getElementById("statusText").textContent = data.mt5PathExists ? "Connected" : "Disconnected";
  } catch (e) {
    document.getElementById("statusText").textContent = "Offline";
  }
}

function setupNav() {
  document.querySelectorAll(".nav-item").forEach(el => {
    el.onclick = (e) => { e.preventDefault(); showPage(el.dataset.page); };
  });
}

function showPage(name) {
  document.querySelectorAll(".nav-item").forEach(el => el.classList.toggle("active", el.dataset.page === name));
  document.querySelectorAll(".page").forEach(el => el.classList.toggle("active", el.id === "page-" + name));
  
  const headerControls = document.getElementById("headerControls");
  const intellSearchWrap = document.getElementById("intellSearchWrap");
  
  const titles = {
    dashboard: { t: "TRADING TERMINAL", s: "Real-time analytics" },
    algos: { t: "ALGORITHM MANAGEMENT", s: "Manage strategies" },
    create: { t: "ALGORITHM CONFIGURATION", s: "Configure new strategy" },
    trades: { t: "TRADE HISTORY", s: "All transactions" },
    intelligence: { t: "INVESTOR INTELLIGENCE", s: "Market insights & sentiment" }
  };
  
  document.getElementById("pageTitle").textContent = titles[name]?.t || "TRADING TERMINAL";
  
  // Show/hide appropriate header controls
  if (name === "intelligence") {
    headerControls.style.display = "none";
    intellSearchWrap.style.display = "flex";
  } else {
    headerControls.style.display = "flex";
    intellSearchWrap.style.display = "none";
  }
  
  if (name === "algos") loadAlgos();
}

async function loadAlgos() {
  try {
    const res = await fetch("/api/algos");
    const data = await res.json();
    algos = data.algos || [];
    
    const sel = document.getElementById("algoSelector");
    sel.innerHTML = '<option value="">Select Algorithm</option>';
    
    algos.forEach(a => {
      const opt = document.createElement("option");
      opt.value = a.tradeLogFile;
      opt.textContent = a.user + " / " + a.algo;
      sel.appendChild(opt);
    });
    
    renderAlgosList();
    
    if (algos.length > 0 && algos[0].hasTradeLog) {
      sel.value = algos[0].tradeLogFile;
      loadDashboard(algos[0].tradeLogFile);
    }
  } catch (e) {
    console.error(e);
  }
}

function renderAlgosList() {
  const el = document.getElementById("algosList");
  
  if (algos.length === 0) {
    el.innerHTML = '<div class="empty">No algorithms configured</div>';
    return;
  }
  
  el.innerHTML = algos.map(a => {
    const isActive = a.config.active !== 'false';
    return `
      <div class="algo-card">
        <div class="algo-card-header">
          <span class="algo-card-title">${a.algo}</span>
          <span class="algo-card-user">${a.user}</span>
        </div>
        <div class="algo-card-meta">Magic: ${a.magic} ${a.demoMode ? '<span class="badge-demo">DEMO</span>' : ''}</div>
        <div class="algo-card-status ${a.hasTradeLog ? 'active' : ''}">
          <span style="width:6px;height:6px;border-radius:50%;background:${isActive ? 'var(--success)' : 'var(--danger)'}"></span>
          ${isActive ? 'Active' : 'Stopped'}
        </div>
        <div class="algo-card-actions">
          ${isActive ? 
            `<button class="btn btn-danger btn-sm" onclick="toggleAlgo('${a.fileName}', false)">Stop</button>` :
            `<button class="btn btn-success btn-sm" onclick="toggleAlgo('${a.fileName}', true)">Start</button>`
          }
          <button class="btn btn-secondary btn-sm" onclick="viewAlgo('${a.tradeLogFile}')">View</button>
          <button class="btn btn-ghost btn-sm" onclick="editAlgo('${a.fileName}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteAlgo('${a.fileName}')">Delete</button>
        </div>
      </div>
    `;
  }).join("");
}

async function toggleAlgo(fileName, shouldStart) {
  try {
    const res = await fetch("/api/config/" + fileName);
    const data = await res.json();
    const config = data.config;
    
    config.active = shouldStart ? 'true' : 'false';
    
    await fetch("/api/update-config/" + fileName, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config)
    });
    
    showToast(shouldStart ? "Algorithm started" : "Algorithm stopped", "success");
    loadAlgos();
  } catch (e) {
    showToast("Failed to toggle algorithm", "error");
  }
}

function viewAlgo(file) {
  document.getElementById("algoSelector").value = file;
  loadDashboard(file);
  showPage("dashboard");
}

async function editAlgo(file) {
  try {
    const res = await fetch("/api/config/" + file);
    const data = await res.json();
    const c = data.config;
    
    document.getElementById("fUser").value = c.user || "";
    document.getElementById("fAlgo").value = c.algo || "";
    document.getElementById("fMagic").value = c.magic || "0";
    document.getElementById("fLot").value = c.lot || "0.1";
    document.getElementById("fDirection").value = c.direction || "0";
    document.getElementById("fRsiPeriod").value = c.rsi_period || "14";
    document.getElementById("fRsiBuy").value = c.rsi_buy || "30";
    document.getElementById("fRsiSell").value = c.rsi_sell || "70";
    document.getElementById("fUseTrend").value = c.use_trend || "true";
    document.getElementById("fEmaFast").value = c.ema_fast || "50";
    document.getElementById("fEmaSlow").value = c.ema_slow || "200";
    document.getElementById("fAsia").value = c.trade_asia || "true";
    document.getElementById("fLondon").value = c.trade_london || "true";
    document.getElementById("fNY").value = c.trade_ny || "true";
    document.getElementById("fMaxTrades").value = c.max_trades_day || "3";
    document.getElementById("fCooldown").value = c.cooldown_min || "30";
    document.getElementById("fUseSL").value = c.use_sl || "false";
    document.getElementById("fSL").value = c.sl_points || "300";
    document.getElementById("fUseTP").value = c.use_tp || "false";
    document.getElementById("fTP").value = c.tp_points || "600";
    document.getElementById("fDemo").value = c.demo_mode || "false";
    
    showPage("create");
    showToast("Config loaded", "info");
  } catch (e) {
    showToast("Failed to load", "error");
  }
}

async function deleteAlgo(file) {
  if (!confirm("Delete " + file + "?")) return;
  await fetch("/api/config/" + file, { method: "DELETE" });
  showToast("Deleted", "success");
  loadAlgos();
}

async function loadDashboard(file) {
  if (!file) return;
  
  currentTradeFile = file;
  
  try {
    const res = await fetch("/api/dashboard/" + encodeURIComponent(file));
    const data = await res.json();
    
    if (!res.ok) {
      showToast(data.error, "error");
      return;
    }
    
    allTrades = data.trades || [];
    
    // Calculate additional stats
    const totalProfit = parseFloat(data.netProfit) || 0;
    const avgProfit = data.totalTrades > 0 ? (totalProfit / data.totalTrades) : 0;
    
    // Calculate max drawdown
    let peak = 0;
    let maxDD = 0;
    let equity = accountBalance;
    
    allTrades.slice().reverse().forEach(t => {
      equity += t.profit;
      if (equity > peak) peak = equity;
      const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
      if (dd > maxDD) maxDD = dd;
    });
    
    // Update stats
    document.getElementById("statTotal").textContent = data.totalTrades || 0;
    document.getElementById("statBuys").textContent = data.buyTrades || 0;
    document.getElementById("statSells").textContent = data.sellTrades || 0;
    document.getElementById("statWins").textContent = data.wins || 0;
    document.getElementById("statLosses").textContent = data.losses || 0;
    document.getElementById("statWinRate").textContent = (data.winRate || "0") + "%";
    document.getElementById("tradeCount").textContent = (data.totalTrades || 0) + " TRADES";
    
    const profit = parseFloat(data.netProfit) || 0;
    const profitEl = document.getElementById("statProfit");
    profitEl.textContent = (profit >= 0 ? "+$" : "-$") + Math.abs(profit).toFixed(2);
    profitEl.className = "terminal-stat-value " + (profit >= 0 ? "text-success" : "text-danger");
    
    // Profit change percentage
    const profitPct = accountBalance > 0 ? (profit / accountBalance) * 100 : 0;
    const changeEl = document.getElementById("statProfitChange");
    changeEl.textContent = (profitPct >= 0 ? "+" : "") + profitPct.toFixed(2) + "%";
    changeEl.parentElement.className = "terminal-stat-change " + (profitPct >= 0 ? "text-success" : "text-danger");
    
    document.getElementById("statPF").textContent = data.profitFactor || "0";
    document.getElementById("statAvgProfit").textContent = "$" + avgProfit.toFixed(2);
    document.getElementById("statMaxDD").textContent = maxDD.toFixed(2) + "%";
    
    // Update account info
    const currentBalance = accountBalance + profit;
    document.getElementById("accountBalance").textContent = "$" + currentBalance.toFixed(2);
    
    const pnlEl = document.getElementById("accountPnL");
    pnlEl.textContent = (profit >= 0 ? "+$" : "-$") + Math.abs(profit).toFixed(2);
    pnlEl.className = profit >= 0 ? "text-success" : "text-danger";
    
    document.getElementById("accountPnLPct").textContent = (profitPct >= 0 ? "+" : "") + profitPct.toFixed(2) + "%";
    
    // Show only recent 5 trades on dashboard
    renderTrades(allTrades.slice(0, 5), "recentTrades", false);
    renderTrades(allTrades, "allTrades", true);
    
    // Render charts
    renderCharts(allTrades);
    
    showToast("Loaded " + data.totalTrades + " trades", "success");
  } catch (e) {
    console.error(e);
    showToast("Error loading", "error");
  }
}

function renderCharts(trades) {
  if (!trades || trades.length === 0) return;
  
  // Prepare data for equity curve
  let equity = 0;
  const equityData = trades.slice().reverse().map((t, i) => {
    equity += t.profit;
    return { x: i, y: equity, time: t.time };
  });
  
  // Win/Loss distribution
  const wins = trades.filter(t => t.profit > 0).length;
  const losses = trades.filter(t => t.profit < 0).length;
  
  // Render Equity Curve
  renderEquityCurve(equityData);
  
  // Render Win/Loss Pie
  renderWinLossPie(wins, losses);
  
  // Render Profit Distribution
  renderProfitDistribution(trades);
}

function renderEquityCurve(data) {
  const canvas = document.getElementById('equityChart');
  const ctx = canvas.getContext('2d');
  
  // Clear canvas
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  if (data.length === 0) return;
  
  const padding = 40;
  const width = canvas.width - padding * 2;
  const height = canvas.height - padding * 2;
  
  const maxY = Math.max(...data.map(d => d.y), 0);
  const minY = Math.min(...data.map(d => d.y), 0);
  const range = maxY - minY || 1;
  
  // Draw grid
  ctx.strokeStyle = '#27272a';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = padding + (height / 4) * i;
    ctx.beginPath();
    ctx.moveTo(padding, y);
    ctx.lineTo(canvas.width - padding, y);
    ctx.stroke();
  }
  
  // Draw equity line
  ctx.strokeStyle = data[data.length - 1].y >= 0 ? '#22c55e' : '#ef4444';
  ctx.lineWidth = 2;
  ctx.beginPath();
  
  data.forEach((point, i) => {
    const x = padding + (width / (data.length - 1)) * i;
    const y = padding + height - ((point.y - minY) / range) * height;
    
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  
  ctx.stroke();
  
  // Draw labels
  ctx.fillStyle = '#a1a1aa';
  ctx.font = '12px Inter';
  ctx.fillText('$' + maxY.toFixed(0), 5, padding);
  ctx.fillText('$' + minY.toFixed(0), 5, canvas.height - padding);
}

function renderWinLossPie(wins, losses) {
  const canvas = document.getElementById('winLossChart');
  const ctx = canvas.getContext('2d');
  
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  const total = wins + losses || 1;
  const centerX = canvas.width / 2;
  const centerY = canvas.height / 2;
  const radius = Math.min(centerX, centerY) - 20;
  
  // Draw wins
  const winAngle = (wins / total) * 2 * Math.PI;
  ctx.fillStyle = '#22c55e';
  ctx.beginPath();
  ctx.moveTo(centerX, centerY);
  ctx.arc(centerX, centerY, radius, -Math.PI / 2, -Math.PI / 2 + winAngle);
  ctx.closePath();
  ctx.fill();
  
  // Draw losses
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(centerX, centerY);
  ctx.arc(centerX, centerY, radius, -Math.PI / 2 + winAngle, -Math.PI / 2 + 2 * Math.PI);
  ctx.closePath();
  ctx.fill();
  
  // Draw center circle (donut effect)
  ctx.fillStyle = '#141418';
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius * 0.6, 0, 2 * Math.PI);
  ctx.fill();
  
  // Draw percentage
  ctx.fillStyle = '#fafafa';
  ctx.font = 'bold 18px Inter';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const winRate = total > 0 ? ((wins / total) * 100).toFixed(0) : 0;
  ctx.fillText(winRate + '%', centerX, centerY);
  ctx.font = '12px Inter';
  ctx.fillStyle = '#a1a1aa';
  ctx.fillText('Win Rate', centerX, centerY + 20);
}

function renderProfitDistribution(trades) {
  const canvas = document.getElementById('profitChart');
  const ctx = canvas.getContext('2d');
  
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  if (trades.length === 0) return;
  
  // Group trades into buckets
  const buckets = Array(10).fill(0);
  const maxProfit = Math.max(...trades.map(t => Math.abs(t.profit)));
  
  trades.forEach(t => {
    const bucketIndex = Math.min(Math.floor((Math.abs(t.profit) / maxProfit) * 9), 9);
    buckets[bucketIndex]++;
  });
  
  const maxCount = Math.max(...buckets);
  const padding = 30;
  const width = canvas.width - padding * 2;
  const height = canvas.height - padding * 2;
  const barWidth = width / buckets.length;
  
  buckets.forEach((count, i) => {
    const barHeight = (count / maxCount) * height;
    const x = padding + i * barWidth;
    const y = canvas.height - padding - barHeight;
    
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(x + 2, y, barWidth - 4, barHeight);
  });
}

function renderTrades(trades, tableId, showAlgo) {
  const tbody = document.getElementById(tableId);
  
  if (!trades || trades.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${showAlgo ? 9 : 8}" class="empty">No trades</td></tr>`;
    return;
  }
  
  tbody.innerHTML = trades.map(t => {
    const lot = Number(t.lot) || 0;
    const price = Number(t.price) || 0;
    const sl = Number(t.sl) || 0;
    const tp = Number(t.tp) || 0;
    const profit = Number(t.profit) || 0;
    const typeStr = String(t.type || '').toUpperCase();
    
    let profitClass = '';
    if (profit > 0) profitClass = 'text-success';
    else if (profit < 0) profitClass = 'text-danger';
    
    let typeClass = '';
    if (typeStr === 'BUY') typeClass = 'text-success';
    else if (typeStr === 'SELL') typeClass = 'text-danger';
    
    const profitText = (profit > 0 ? '+' : '') + profit.toFixed(2);
    
    return `
      <tr>
        <td>${t.time || '-'}</td>
        <td>${t.symbol || '-'}</td>
        <td class="${typeClass}" style="font-weight:600;">${typeStr || '-'}</td>
        <td>${lot.toFixed(2)}</td>
        <td>${price.toFixed(5)}</td>
        <td>${sl > 0 ? sl.toFixed(5) : '-'}</td>
        <td>${tp > 0 ? tp.toFixed(5) : '-'}</td>
        <td class="${profitClass}" style="font-weight:600;">${profitText}</td>
        ${showAlgo ? `<td>${t.user || '-'}/${t.algo || '-'}</td>` : ''}
      </tr>
    `;
  }).join('');
}

function setupForm() {
  document.getElementById("algoForm").onsubmit = async (e) => {
    e.preventDefault();
    
    const body = {
      user: document.getElementById("fUser").value.trim(),
      algo: document.getElementById("fAlgo").value.trim(),
      magic: document.getElementById("fMagic").value,
      lot: document.getElementById("fLot").value,
      direction: document.getElementById("fDirection").value,
      rsi_period: document.getElementById("fRsiPeriod").value,
      rsi_buy: document.getElementById("fRsiBuy").value,
      rsi_sell: document.getElementById("fRsiSell").value,
      use_trend: document.getElementById("fUseTrend").value,
      ema_fast: document.getElementById("fEmaFast").value,
      ema_slow: document.getElementById("fEmaSlow").value,
      trade_asia: document.getElementById("fAsia").value,
      trade_london: document.getElementById("fLondon").value,
      trade_ny: document.getElementById("fNY").value,
      max_trades_day: document.getElementById("fMaxTrades").value,
      cooldown_min: document.getElementById("fCooldown").value,
      use_sl: document.getElementById("fUseSL").value,
      sl_points: document.getElementById("fSL").value,
      use_tp: document.getElementById("fUseTP").value,
      tp_points: document.getElementById("fTP").value,
      demo_mode: document.getElementById("fDemo").value,
      active: 'true',
      // Advanced Rules
      use_atr: document.getElementById("fUseATR").value,
      atr_period: document.getElementById("fATRPeriod").value,
      min_atr: document.getElementById("fMinATR").value,
      news_filter: document.getElementById("fNewsFilter").value,
      news_before: document.getElementById("fNewsBefore").value,
      news_after: document.getElementById("fNewsAfter").value,
      drawdown_protect: document.getElementById("fDrawdownProtect").value,
      max_drawdown: document.getElementById("fMaxDrawdown").value,
      candle_filter: document.getElementById("fCandleFilter").value,
      min_candle_size: document.getElementById("fMinCandleSize").value,
      frequency_limit: document.getElementById("fFrequencyLimit").value,
      max_trades_hour: document.getElementById("fMaxTradesHour").value
    };
    
    try {
      const res = await fetch("/api/create-algo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      
      const data = await res.json();
      
      if (res.ok) {
        showToast("Algorithm saved successfully", "success");
        loadAlgos();
        showPage("algos");
      } else {
        showToast(data.error, "error");
      }
    } catch (e) {
      showToast("Error saving algorithm", "error");
    }
  };
  
  document.getElementById("algoSelector").onchange = (e) => {
    if (e.target.value) loadDashboard(e.target.value);
  };
}

function resetForm() {
  document.getElementById("fUser").value = "user1";
  document.getElementById("fAlgo").value = "algo1";
  document.getElementById("fMagic").value = "0";
  document.getElementById("fLot").value = "0.1";
  document.getElementById("fDirection").value = "0";
  document.getElementById("fRsiPeriod").value = "14";
  document.getElementById("fRsiBuy").value = "30";
  document.getElementById("fRsiSell").value = "70";
  document.getElementById("fUseTrend").value = "true";
  document.getElementById("fEmaFast").value = "50";
  document.getElementById("fEmaSlow").value = "200";
  document.getElementById("fAsia").value = "true";
  document.getElementById("fLondon").value = "true";
  document.getElementById("fNY").value = "true";
  document.getElementById("fMaxTrades").value = "3";
  document.getElementById("fCooldown").value = "30";
  document.getElementById("fUseSL").value = "false";
  document.getElementById("fSL").value = "300";
  document.getElementById("fUseTP").value = "false";
  document.getElementById("fTP").value = "600";
  document.getElementById("fDemo").value = "false";
  showToast("Reset", "info");
}

function setupSearch() {
  document.getElementById("tradeSearch").oninput = (e) => {
    const q = e.target.value.toLowerCase();
    if (!q) {
      renderTrades(allTrades, "allTrades", true);
      return;
    }
    const filtered = allTrades.filter(t =>
      t.symbol.toLowerCase().includes(q) ||
      t.type.toLowerCase().includes(q) ||
      (t.user + "/" + t.algo).toLowerCase().includes(q)
    );
    renderTrades(filtered, "allTrades", true);
  };
}

function refreshData() {
  const sel = document.getElementById("algoSelector");
  if (sel.value) {
    loadDashboard(sel.value);
  } else {
    loadAlgos();
    showToast("Refreshed", "info");
  }
}

function showToast(msg, type) {
  const container = document.getElementById("toastContainer");
  const toast = document.createElement("div");
  toast.className = "toast " + type;
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    setTimeout(() => toast.remove(), 200);
  }, 3000);
}

window.showPage = showPage;
window.viewAlgo = viewAlgo;
window.editAlgo = editAlgo;
window.deleteAlgo = deleteAlgo;
window.toggleAlgo = toggleAlgo;
window.refreshData = refreshData;
window.resetForm = resetForm;