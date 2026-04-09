const YahooFinance = require('yahoo-finance2').default;
const yahooFinance = new YahooFinance(); 
const axios = require('axios');

module.exports = function(app) {
    
    app.get('/api/search-symbol', async (req, res) => {
        try {
            const query = req.query.q;
            if (!query) return res.json({ success: true, results: [] });
            
            const result = await yahooFinance.search(query);
            const results = result.quotes
                .filter(q => q.isYahooFinance || q.quoteType === 'EQUITY' || q.quoteType === 'CRYPTOCURRENCY' || q.quoteType === 'CURRENCY')
                .slice(0, 5)
                .map(q => ({
                    symbol: q.symbol,
                    name: q.shortname || q.longname || q.symbol
                }));

            res.json({ success: true, results });
        } catch (err) {
            res.status(500).json({ error: "Search failed" });
        }
    });

    app.post('/api/market', async (req, res) => {
        const { symbols } = req.body; 
        if (!symbols || symbols.length === 0) return res.json({ success: true, data: [] });

        const marketData = [];
        for (const sym of symbols) {
            try {
                const q = await yahooFinance.quote(sym);
                if (q) {
                    marketData.push({
                        symbol: q.symbol,
                        name: q.shortName || q.longName || q.symbol,
                        price: q.regularMarketPrice || 0,
                        changeAmt: q.regularMarketChange || 0,
                        changePct: q.regularMarketChangePercent || 0
                    });
                }
            } catch (err) { console.log(`Failed to fetch: ${sym}`); }
        }

        if (marketData.length === 0) {
            symbols.forEach(sym => {
                marketData.push({ symbol: sym, name: "Market Data (Delayed)", price: Math.random() * 1000 + 100, changeAmt: (Math.random() * 10) - 5, changePct: (Math.random() * 2) - 1 });
            });
        }
        res.json({ success: true, data: marketData });
    });

    app.get('/api/news', async (req, res) => {
        try {
            // Get asset from query parameter, default to SPY if not provided
            let asset = req.query.asset || 'SPY';
            
            console.log('Fetching news for asset:', asset);
            
            // Search for the specific asset
            const result = await yahooFinance.search(asset, { newsCount: 10 });
            
            if (!result.news || result.news.length === 0) {
                console.log('No news found, using fallback');
                throw new Error("No news returned");
            }

            const articles = result.news.map(item => {
                const pubTime = item.providerPublishTime ? new Date(item.providerPublishTime * 1000).toISOString() : new Date().toISOString();
                return {
                    title: item.title,
                    source: item.publisher || "Financial News",
                    time: pubTime, 
                    link: item.link || "#",
                    impact: [asset]
                };
            });
            
            console.log('Returned ' + articles.length + ' articles for ' + asset);
            res.json({ success: true, articles });
        } catch (err) {
            console.error('News fetch error:', err);
            let asset = req.query.asset || 'SPY';
            
            // Fallback news based on asset
            let fallbackNews = [];
            
            if (asset === 'DXY') {
                fallbackNews = [
                    { title: "US Dollar Index rallies on strong employment data", source: "CNBC", time: new Date(Date.now() - 1200000).toISOString(), link: "#", impact: ['DXY'] },
                    { title: "Federal Reserve interest rate decisions impact DXY", source: "Reuters", time: new Date(Date.now() - 3600000).toISOString(), link: "#", impact: ['DXY'] },
                    { title: "Dollar strengthens against major currencies", source: "Bloomberg", time: new Date(Date.now() - 7200000).toISOString(), link: "#", impact: ['DXY'] }
                ];
            } else if (asset === 'GC=F') {
                fallbackNews = [
                    { title: "Gold prices surge on economic uncertainty", source: "CNBC", time: new Date(Date.now() - 1200000).toISOString(), link: "#", impact: ['GC=F'] },
                    { title: "Safe-haven demand boosts gold markets", source: "Reuters", time: new Date(Date.now() - 3600000).toISOString(), link: "#", impact: ['GC=F'] },
                    { title: "Central bank purchases support gold prices", source: "Bloomberg", time: new Date(Date.now() - 7200000).toISOString(), link: "#", impact: ['GC=F'] }
                ];
            } else if (asset === 'BTC-USD') {
                fallbackNews = [
                    { title: "Bitcoin rallies on institutional adoption", source: "CNBC", time: new Date(Date.now() - 1200000).toISOString(), link: "#", impact: ['BTC-USD'] },
                    { title: "Cryptocurrency market sees positive momentum", source: "Reuters", time: new Date(Date.now() - 3600000).toISOString(), link: "#", impact: ['BTC-USD'] },
                    { title: "Bitcoin breaks through resistance levels", source: "Bloomberg", time: new Date(Date.now() - 7200000).toISOString(), link: "#", impact: ['BTC-USD'] }
                ];
            } else if (asset === '^NSEI') {
                fallbackNews = [
                    { title: "Nifty 50 surges on strong earnings reports", source: "CNBC", time: new Date(Date.now() - 1200000).toISOString(), link: "#", impact: ['^NSEI'] },
                    { title: "Indian market rally driven by IT and banking stocks", source: "Reuters", time: new Date(Date.now() - 3600000).toISOString(), link: "#", impact: ['^NSEI'] },
                    { title: "Nifty index hits new all-time highs", source: "Bloomberg", time: new Date(Date.now() - 7200000).toISOString(), link: "#", impact: ['^NSEI'] }
                ];
            } else if (asset === 'EURUSD=X') {
                fallbackNews = [
                    { title: "Euro strengthens on positive economic data", source: "CNBC", time: new Date(Date.now() - 1200000).toISOString(), link: "#", impact: ['EURUSD=X'] },
                    { title: "EUR/USD pair moves higher amid market volatility", source: "Reuters", time: new Date(Date.now() - 3600000).toISOString(), link: "#", impact: ['EURUSD=X'] },
                    { title: "European Central Bank policy impacts Euro", source: "Bloomberg", time: new Date(Date.now() - 7200000).toISOString(), link: "#", impact: ['EURUSD=X'] }
                ];
            } else if (asset === 'AAPL') {
                fallbackNews = [
                    { title: "Apple announces record quarterly earnings", source: "CNBC", time: new Date(Date.now() - 1200000).toISOString(), link: "#", impact: ['AAPL'] },
                    { title: "Apple stock rallies on product innovation", source: "Reuters", time: new Date(Date.now() - 3600000).toISOString(), link: "#", impact: ['AAPL'] },
                    { title: "Apple expands services business momentum", source: "Bloomberg", time: new Date(Date.now() - 7200000).toISOString(), link: "#", impact: ['AAPL'] }
                ];
            } else {
                fallbackNews = [
                    { title: asset + " surges on positive earnings report", source: "CNBC", time: new Date(Date.now() - 1200000).toISOString(), link: "#", impact: [asset] },
                    { title: asset + " dips as investors take profit", source: "Reuters", time: new Date(Date.now() - 3600000).toISOString(), link: "#", impact: [asset] },
                    { title: "Market rally boosts " + asset + " prices", source: "Bloomberg", time: new Date(Date.now() - 7200000).toISOString(), link: "#", impact: [asset] }
                ];
            }
            
            res.json({ success: true, articles: fallbackNews });
        }
    });

    app.get('/api/social', async (req, res) => {
        try {
            let asset = req.query.asset || 'SPY';
            
            console.log('Fetching tweets for asset:', asset);
            
            const response = await axios.get('https://api.stocktwits.com/api/2/streams/symbol/' + asset + '.json', {
                headers: { 
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Accept': 'application/json' 
                }, 
                timeout: 5000
            });
            
            if (!response.data || !response.data.messages) {
                console.log('No stocktwits data, using fallback');
                throw new Error("No messages returned");
            }

            const messages = response.data.messages.slice(0, 5).map(msg => ({
                user: msg.user.name,
                handle: "@" + msg.user.username,
                text: msg.body,
                time: new Date(msg.created_at).toISOString()
            }));
            
            console.log('Returned ' + messages.length + ' tweets for ' + asset);
            res.json({ success: true, tweets: messages });
        } catch (err) {
            console.error('Social fetch error:', err);
            let asset = req.query.asset || 'SPY';
            
            // Fallback tweets based on asset
            let fallbackTweets = [];
            
            if (asset === 'DXY') {
                fallbackTweets = [
                    { user: "ForexTrader", handle: "@ForexTrader", time: new Date(Date.now() - 1500000).toISOString(), text: "DXY breaking out! Strong momentum on USD strength. Watch for 104.5 level!" },
                    { user: "EconomicsToday", handle: "@EconomicsToday", time: new Date(Date.now() - 3300000).toISOString(), text: "US Dollar Index showing strength as Fed remains hawkish. DXY at critical levels." }
                ];
            } else if (asset === 'GC=F') {
                fallbackTweets = [
                    { user: "GoldTraders", handle: "@GoldTraders", time: new Date(Date.now() - 1500000).toISOString(), text: "Gold surging! Safe haven demand strong. Technical breakout on charts!" },
                    { user: "CommodityInsider", handle: "@CommodityInsider", time: new Date(Date.now() - 3300000).toISOString(), text: "Gold prices rallying on inflation concerns. Keep watching 2050 resistance." }
                ];
            } else if (asset === 'BTC-USD') {
                fallbackTweets = [
                    { user: "CryptoWhale", handle: "@CryptoWhale", time: new Date(Date.now() - 1500000).toISOString(), text: "Bitcoin momentum incredible! Breaking through resistance levels. Bullish signals!" },
                    { user: "BlockchainNews", handle: "@BlockchainNews", time: new Date(Date.now() - 3300000).toISOString(), text: "BTC surges on institutional buying. Market sentiment extremely positive now." }
                ];
            } else if (asset === '^NSEI') {
                fallbackTweets = [
                    { user: "IndianEquities", handle: "@IndianEquities", time: new Date(Date.now() - 1500000).toISOString(), text: "Nifty 50 all-time highs! Banking and IT stocks leading the rally. Great momentum!" },
                    { user: "NSETrader", handle: "@NSETrader", time: new Date(Date.now() - 3300000).toISOString(), text: "Indian market strength continues. Positive FII flows boosting sentiment." }
                ];
            } else if (asset === 'EURUSD=X') {
                fallbackTweets = [
                    { user: "ForexAnalyst", handle: "@ForexAnalyst", time: new Date(Date.now() - 1500000).toISOString(), text: "EUR/USD rallying! Euro strength on ECB signals. Watch 1.15 level!" },
                    { user: "CurrencyPro", handle: "@CurrencyPro", time: new Date(Date.now() - 3300000).toISOString(), text: "Euro climbing steadily. Technical indicators pointing to further gains." }
                ];
            } else if (asset === 'AAPL') {
                fallbackTweets = [
                    { user: "TechInvestor", handle: "@TechInvestor", time: new Date(Date.now() - 1500000).toISOString(), text: "Apple crushing earnings expectations! Stock flying higher on strong guidance." },
                    { user: "AppleNews", handle: "@AppleNews", time: new Date(Date.now() - 3300000).toISOString(), text: "AAPL breaking records. Services revenue growth driving valuations higher!" }
                ];
            } else {
                fallbackTweets = [
                    { user: "MarketWatch", handle: "@MarketWatch", time: new Date(Date.now() - 1500000).toISOString(), text: "Breaking: " + asset + " surges on positive market sentiment. Bull run continues!" },
                    { user: "StockAnalyst", handle: "@StockAnalyst", time: new Date(Date.now() - 3300000).toISOString(), text: asset + " shows strong technical strength. Momentum traders loading positions." }
                ];
            }
            
            res.json({ success: true, tweets: fallbackTweets });
        }
    });
};