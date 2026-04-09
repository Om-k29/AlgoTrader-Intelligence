const intellModule = {
  symbols: JSON.parse(localStorage.getItem('savedSymbols')) || [
    '^NSEI',
    'GC=F',
    'EURUSD=X',
    'BTC-USD',
    'AAPL'
  ],

  selectedAsset: JSON.parse(localStorage.getItem('selectedAsset')) || 'SPY',

  sentimentData: {
    pos: 0,
    neu: 0,
    neg: 0
  },

  newsCache: [],
  tweetsCache: [],
  marketCache: {},

  // Asset options
  assetOptions: [
    { value: 'SPY', label: 'S&P 500 (SPY)' },
    { value: 'DXY', label: 'US Dollar Index (DXY)' },
    { value: '^NSEI', label: 'Nifty 50' },
    { value: 'GC=F', label: 'Gold' },
    { value: 'BTC-USD', label: 'Bitcoin' },
    { value: 'EURUSD=X', label: 'EUR/USD' },
    { value: 'AAPL', label: 'Apple Inc.' }
  ],

  // Enhanced Lexicon-Based Sentiment Analysis
  enhancedLexiconSentiment: function(text) {
    if (!text) return 'Neutral';

    const lowerText = text.toLowerCase();
    let score = 0;

    // POSITIVE KEYWORDS
    const positiveKeywords = {
      high_weight: [
        'surge', 'soar', 'rally', 'boom', 'breakthrough', 'record', 'bullish',
        'outperform', 'upside', 'upgrade', 'positive', 'strong', 'strength',
        'beat', 'beating', 'exceeds', 'exceeded', 'profit', 'profits',
        'growth', 'expanding', 'expand', 'recovery', 'recover', 'rebound',
        'success', 'successful', 'opportunity', 'optimistic', 'optimism',
        'gains', 'gained', 'jumped', 'climbing', 'climbs', 'surge'
      ],
      medium_weight: [
        'gain', 'gains', 'gained', 'jump', 'up', 'higher', 'rise', 'rising',
        'bull', 'buy', 'buying', 'long', 'good', 'excellent',
        'advantage', 'beneficial', 'encouraging', 'momentum', 'solid',
        'remarkable', 'advance', 'advanced', 'improve', 'improved',
        'better', 'best', 'stable', 'consistency'
      ],
      low_weight: [
        'progress', 'uptick', 'pick up', 'stability', 'steady',
        'uptrend', 'trending up', 'favorable', 'positive outlook'
      ]
    };

    // NEGATIVE KEYWORDS
    const negativeKeywords = {
      high_weight: [
        'crash', 'crashed', 'plunge', 'plunged', 'collapse', 'collapsed',
        'bearish', 'downgrade', 'warning', 'crisis', 'critical', 'severe',
        'loss', 'losses', 'lost', 'bankruptcy', 'bankrupt', 'default',
        'deficit', 'fail', 'failure', 'failed', 'panic', 'catastrophic',
        'disaster', 'disastrous', 'worst', 'terrible', 'decline', 'declined'
      ],
      medium_weight: [
        'drop', 'dropped', 'fall', 'fell', 'fallen', 'down', 'sell',
        'selling', 'sold', 'short', 'risk', 'risky', 'concern', 'concerned',
        'uncertainty', 'uncertain', 'weakness', 'weak', 'downside',
        'negative', 'adverse', 'trouble', 'troubled', 'miss', 'missed',
        'delay', 'delayed', 'worry', 'worried', 'pressure', 'challenging'
      ],
      low_weight: [
        'lower', 'lowest', 'downward', 'slow', 'slower', 'slowdown',
        'caution', 'cautious', 'disappointing', 'downtrend'
      ]
    };

    // Score positive
    positiveKeywords.high_weight.forEach(word => {
      if (lowerText.includes(word)) score += 3;
    });
    positiveKeywords.medium_weight.forEach(word => {
      if (lowerText.includes(word)) score += 2;
    });
    positiveKeywords.low_weight.forEach(word => {
      if (lowerText.includes(word)) score += 1;
    });

    // Score negative
    negativeKeywords.high_weight.forEach(word => {
      if (lowerText.includes(word)) score -= 3;
    });
    negativeKeywords.medium_weight.forEach(word => {
      if (lowerText.includes(word)) score -= 2;
    });
    negativeKeywords.low_weight.forEach(word => {
      if (lowerText.includes(word)) score -= 1;
    });

    // Amplify with punctuation
    const exclamationCount = (lowerText.match(/!/g) || []).length;
    if (exclamationCount > 0) {
      if (score > 0) score += exclamationCount * 0.5;
      else if (score < 0) score -= exclamationCount * 0.5;
    }

    // Determine with better thresholds
    if (score >= 2) return 'Positive';
    if (score <= -2) return 'Negative';
    return 'Neutral';
  },

  init: function() {
    this.setupNavigation();
    this.setupSearch();
    this.setupAssetSelector();
    this.setupRefreshInterval();
  },

  setupNavigation: function() {
    document.querySelectorAll('.nav-item').forEach((link) => {
      link.addEventListener('click', (e) => {
        const targetPage = link.getAttribute('data-page');
        setTimeout(() => {
          if (targetPage === 'intelligence') {
            document.getElementById('pageTitle').textContent = 'INVESTOR INTELLIGENCE';
            if (document.getElementById('marketDataContainer').innerHTML.trim() === '') {
              this.loadAll();
            } else {
              this.fetchMarket();
              this.fetchNews();
              this.fetchSocial();
            }
          }
        }, 50);
      });
    });
  },

  setupAssetSelector: function() {
    const selector = document.getElementById('assetSelector');
    if (!selector) return;

    // Populate options
    this.assetOptions.forEach(asset => {
      const option = document.createElement('option');
      option.value = asset.value;
      option.textContent = asset.label;
      if (asset.value === this.selectedAsset) {
        option.selected = true;
      }
      selector.appendChild(option);
    });

    // Change listener
    selector.addEventListener('change', (e) => {
      this.selectedAsset = e.target.value;
      localStorage.setItem('selectedAsset', JSON.stringify(this.selectedAsset));
      this.sentimentData = { pos: 0, neu: 0, neg: 0 };
      this.fetchNews();
      this.fetchSocial();
    });
  },

  setupSearch: function() {
    const searchInput = document.getElementById('marketSearchInput');
    const searchResults = document.getElementById('marketSearchResults');
    let searchTimeout;

    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        clearTimeout(searchTimeout);
        const query = e.target.value.trim();

        if (query.length < 1) {
          searchResults.classList.remove('active');
          return;
        }

        searchTimeout = setTimeout(async () => {
          try {
            const res = await fetch(`/api/search-symbol?q=${query}`);
            const data = await res.json();

            if (data.results && data.results.length > 0) {
              searchResults.innerHTML = data.results
                .map(
                  (r) => `
                <div class="market-search-item" onclick="intellModule.addSymbol('${r.symbol}')">
                  <span class="market-search-item-sym">${r.symbol}</span>
                  <span class="market-search-item-name">${r.name}</span>
                </div>
              `
                )
                .join('');
              searchResults.classList.add('active');
            } else {
              searchResults.innerHTML =
                '<div class="market-search-item"><span class="market-search-item-name">No results</span></div>';
              searchResults.classList.add('active');
            }
          } catch (err) {
            console.error(err);
          }
        }, 300);
      });

      document.addEventListener('click', (e) => {
        if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
          searchResults.classList.remove('active');
        }
      });
    }
  },

  setupRefreshInterval: function() {
    setInterval(() => {
      const intellPage = document.getElementById('page-intelligence');
      if (intellPage && intellPage.classList.contains('active')) {
        this.fetchMarket();
        this.fetchNews();
        this.fetchSocial();
      }
    }, 60000);
  },

  loadAll: function() {
    this.sentimentData = {
      pos: 0,
      neu: 0,
      neg: 0
    };
    this.fetchMarket();
    this.fetchNews();
    this.fetchSocial();
  },

  addSymbol: function(symbol) {
    if (symbol && !this.symbols.includes(symbol)) {
      this.symbols.unshift(symbol);
      if (this.symbols.length > 5) this.symbols.pop();
      localStorage.setItem('savedSymbols', JSON.stringify(this.symbols));
      document.getElementById('marketSearchInput').value = '';
      document.getElementById('marketSearchResults').classList.remove('active');
      this.fetchMarket();
    }
  },

  removeSymbol: function(symbol) {
    this.symbols = this.symbols.filter((s) => s !== symbol);
    localStorage.setItem('savedSymbols', JSON.stringify(this.symbols));
    this.fetchMarket();
  },

  fetchMarket: async function() {
    try {
      const container = document.getElementById('marketDataContainer');
      container.innerHTML = '<div class="empty">Loading markets...</div>';

      const res = await fetch('/api/market', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbols: this.symbols.slice(0, 5) })
      });
      const { data } = await res.json();

      if (!data || data.length === 0) {
        container.innerHTML = '<div class="empty">No data available</div>';
        return;
      }

      this.marketCache = {};
      data.forEach((item) => {
        this.marketCache[item.symbol] = item;
      });

      container.innerHTML = data
        .map((item) => {
          const isPos = item.changePct >= 0;
          const priceClass = isPos ? 'positive' : 'negative';
          const changeClass = isPos ? 'positive' : 'negative';
          const sign = isPos ? '+' : '';

          let priceFixed = 2;
          if (item.price < 2) priceFixed = 4;

          const safeName = item.name || item.symbol || 'Data';
          let cleanName = safeName.split(' ')[0];
          if (item.symbol === '^NSEI') cleanName = 'NIFTY 50';
          if (item.symbol === 'GC=F') cleanName = 'GOLD';
          if (item.symbol.includes('=X')) cleanName = item.symbol.replace('=X', '');
          if (item.symbol === 'BTC-USD') cleanName = 'BITCOIN';
          if (item.symbol === 'AAPL') cleanName = 'APPLE';
          if (item.symbol === 'DXY') cleanName = 'DXY';

          return `
            <div class="market-card">
              <button class="mc-remove" onclick="intellModule.removeSymbol('${item.symbol}')">×</button>
              <div class="mc-symbol">${cleanName}</div>
              <div class="mc-price ${priceClass}">${(item.price || 0).toFixed(priceFixed)}</div>
              <div class="mc-change ${changeClass}">
                ${sign}${(item.changePct || 0).toFixed(2)}%
              </div>
              <canvas class="mc-chart" data-symbol="${item.symbol}"></canvas>
            </div>
          `;
        })
        .join('');

      data.forEach(item => {
        this.drawMiniChart(item.symbol, item.changePct >= 0);
      });
    } catch (e) {
      console.error(e);
      document.getElementById('marketDataContainer').innerHTML =
        '<div class="empty text-danger">Failed to load</div>';
    }
  },

  drawMiniChart: function(symbol, isPositive) {
    const canvas = document.querySelector(`canvas[data-symbol="${symbol}"]`);
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;

    const dataPoints = [];
    for (let i = 0; i < 10; i++) {
      dataPoints.push(Math.random() * (isPositive ? 60 : 40) + (isPositive ? 30 : 10));
    }

    const color = isPositive ? '#00ff00' : '#ff0000';

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();

    dataPoints.forEach((value, index) => {
      const x = (width / (dataPoints.length - 1)) * index;
      const y = height - (value / 100) * height;

      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });

    ctx.stroke();
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fillStyle = isPositive ? 'rgba(0, 255, 0, 0.1)' : 'rgba(255, 0, 0, 0.1)';
    ctx.fill();
  },

  fetchNews: async function() {
    try {
      const container = document.getElementById('newsContainer');
      container.innerHTML = '<div class="empty">Loading headlines for ' + this.selectedAsset + '...</div>';

      // Pass selected asset to backend
      const res = await fetch('/api/news?asset=' + encodeURIComponent(this.selectedAsset));
      const data = await res.json();

      if (!data.articles || data.articles.length === 0) {
        container.innerHTML = '<div class="empty">No news available for ' + this.selectedAsset + '</div>';
        return;
      }

      this.newsCache = data.articles;
      this.sentimentData = { pos: 0, neu: 0, neg: 0 };

      container.innerHTML = data.articles
        .map((art) => {
          const sentiment = this.enhancedLexiconSentiment(art.title);
          this.updateSentiment(sentiment);

          let badgeClass = 'bg-neu';
          if (sentiment === 'Positive') badgeClass = 'bg-pos';
          if (sentiment === 'Negative') badgeClass = 'bg-neg';

          const dateObj = new Date(art.time);
          const diffMs = Date.now() - dateObj.getTime();
          const diffMins = Math.max(0, Math.round(diffMs / 60000));
          const timeStr = diffMins < 60 ? `${diffMins}m ago` : `${Math.floor(diffMins / 60)}h ago`;

          const impactHtml = art.impact && art.impact.length > 0
            ? art.impact.map((imp) => `<span class="impact-tag">${imp}</span>`).join('')
            : '<span class="impact-tag">GLOBAL</span>';

          return `
            <div class="news-item">
              <div class="ni-header">
                <span class="ni-meta">${art.source} • ${timeStr}</span>
                <span class="sent-badge ${badgeClass}">${sentiment}</span>
              </div>
              <a href="${art.link}" target="_blank" class="ni-title">${art.title}</a>
              <div class="n-impact">
                <span class="impact-label">Assets:</span> ${impactHtml}
              </div>
            </div>
          `;
        })
        .join('');

      this.drawSentimentChart();
    } catch (e) {
      console.error(e);
    }
  },

  fetchSocial: async function() {
    try {
      const container = document.getElementById('socialContainer');

      // Pass selected asset to backend
      const res = await fetch('/api/social?asset=' + encodeURIComponent(this.selectedAsset));
      const data = await res.json();

      if (!data.tweets || data.tweets.length === 0) {
        container.innerHTML = '<div class="empty">No chatter available for ' + this.selectedAsset + '</div>';
        return;
      }

      this.tweetsCache = data.tweets;

      const tweetItems = data.tweets
        .map((t) => {
          const sentiment = this.enhancedLexiconSentiment(t.text);
          this.updateSentiment(sentiment);

          let badgeClass = 'bg-neu';
          if (sentiment === 'Positive') badgeClass = 'bg-pos';
          if (sentiment === 'Negative') badgeClass = 'bg-neg';

          const dateObj = new Date(t.time);
          const diffMs = Date.now() - dateObj.getTime();
          const diffMins = Math.max(0, Math.round(diffMs / 60000));
          const timeStr = diffMins < 60 ? `${diffMins}m ago` : `${Math.floor(diffMins / 60)}h ago`;

          return `
            <div class="social-item">
              <div class="si-header">
                <span class="si-user">${t.user} <span class="si-time">${timeStr}</span></span>
                <span class="sent-badge ${badgeClass}">${sentiment}</span>
              </div>
              <div class="si-text">${t.text}</div>
            </div>
          `;
        })
        .join('');

      container.innerHTML = tweetItems;
      this.drawSentimentChart();
    } catch (e) {
      console.error(e);
    }
  },

  updateSentiment: function(sent) {
    if (sent === 'Positive') this.sentimentData.pos++;
    else if (sent === 'Negative') this.sentimentData.neg++;
    else this.sentimentData.neu++;
  },

  drawSentimentChart: function() {
    const { pos, neu, neg } = this.sentimentData;
    const total = pos + neu + neg || 1;

    // Update number displays
    const elPos = document.getElementById('sentPosNum');
    if (elPos) elPos.textContent = pos;
    const elNeu = document.getElementById('sentNeuNum');
    if (elNeu) elNeu.textContent = neu;
    const elNeg = document.getElementById('sentNegNum');
    if (elNeg) elNeg.textContent = neg;

    const elLegPos = document.getElementById('legPos');
    if (elLegPos) elLegPos.textContent = pos;
    const elLegNeu = document.getElementById('legNeu');
    if (elLegNeu) elLegNeu.textContent = neu;
    const elLegNeg = document.getElementById('legNeg');
    if (elLegNeg) elLegNeg.textContent = neg;

    const posPct = Math.round((pos / total) * 100);
    const elPct = document.getElementById('sentPctText');
    if (elPct) elPct.textContent = posPct + '%';

    const overallText = document.getElementById('sentOverallText');
    if (overallText) {
      if (pos > neg) {
        overallText.textContent = 'Positive';
        overallText.style.color = '#00ff00';
      } else if (neg > pos) {
        overallText.textContent = 'Negative';
        overallText.style.color = '#ff0000';
      } else {
        overallText.textContent = 'Neutral';
        overallText.style.color = '#888888';
      }
    }

    // Draw pie chart
    const canvas = document.getElementById('sentimentCanvas');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      const radius = Math.min(cx, cy) - 12;
      const lineWidth = 12;

      let currentAngle = -Math.PI / 2;

      const drawSegment = (value, color) => {
        if (value === 0) return;
        const sliceAngle = (value / total) * 2 * Math.PI;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, currentAngle, currentAngle + sliceAngle);
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        currentAngle += sliceAngle;
      };

      drawSegment(pos, '#00ff00');
      drawSegment(neu, '#888888');
      drawSegment(neg, '#ff0000');
    }

    // Draw visualization bar
    this.drawSentimentBar(pos, neu, neg, total);
  },

  drawSentimentBar: function(pos, neu, neg, total) {
    const canvas = document.getElementById('sentimentBarCanvas');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;

    // Clear canvas with background color
    ctx.fillStyle = '#0f0f0f';
    ctx.fillRect(0, 0, width, height);

    const padding = 4;
    const barHeight = height - 2 * padding;
    const barWidth = width - 2 * padding;

    // Calculate segment widths
    const posWidth = (pos / total) * barWidth;
    const neuWidth = (neu / total) * barWidth;
    const negWidth = (neg / total) * barWidth;

    let x = padding;

    // Draw positive segment
    if (pos > 0) {
      ctx.fillStyle = '#00ff00';
      ctx.fillRect(x, padding, posWidth, barHeight);
      x += posWidth;
    }

    // Draw neutral segment
    if (neu > 0) {
      ctx.fillStyle = '#888888';
      ctx.fillRect(x, padding, neuWidth, barHeight);
      x += neuWidth;
    }

    // Draw negative segment
    if (neg > 0) {
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(x, padding, negWidth, barHeight);
    }

    // Draw border
    ctx.strokeStyle = '#333333';
    ctx.lineWidth = 1;
    ctx.strokeRect(padding, padding, barWidth, barHeight);
  }
};

document.addEventListener('DOMContentLoaded', () => {
  intellModule.init();
});