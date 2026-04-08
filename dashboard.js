const fs = require("fs");
const path = require("path");

// ============================================================
// MT5 FILES PATH - KEEP THIS YOURS
// ============================================================
const MT5_FILES =
  "/Users/om/Library/Application Support/net.metaquotes.wine.metatrader5/drive_c/users/user/AppData/Roaming/MetaQuotes/Terminal/Common/Files/";

// ============================================================
// PARSE TRADES FROM CSV
// ============================================================
function parseTradesFromCsv(content) {
  const lines = content.split(/\r?\n/).filter(line => line.trim().length > 0);
  
  if (lines.length <= 1) {
    console.log("No data lines in CSV");
    return [];
  }
  
  const trades = [];
  
  // Skip header (line 0), start from line 1
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    const parts = line.split(',');
    
    if (parts.length < 11) {
      console.log(`Line ${i} has only ${parts.length} parts, skipping`);
      continue;
    }
    
    // Parse each field carefully
    const lot = parseFloat(parts[3]);
    const price = parseFloat(parts[4]);
    const sl = parseFloat(parts[5]);
    const tp = parseFloat(parts[6]);
    const profit = parseFloat(parts[7]);
    
    const trade = {
      time: parts[0].trim(),
      symbol: parts[1].trim(),
      type: parts[2].trim().toUpperCase(),
      lot: isNaN(lot) ? 0 : lot,
      price: isNaN(price) ? 0 : price,
      sl: isNaN(sl) ? 0 : sl,
      tp: isNaN(tp) ? 0 : tp,
      profit: isNaN(profit) ? 0 : profit,
      magic: parts[8].trim(),
      user: parts[9].trim(),
      algo: parts[10].trim()
    };
    
    trades.push(trade);
  }
  
  console.log(`Parsed ${trades.length} trades`);
  if (trades.length > 0) {
    console.log("First trade:", trades[0]);
  }
  
  return trades;
}

// ============================================================
// GET DASHBOARD DATA
// ============================================================
function getDashboardData(fileName) {
  return new Promise((resolve, reject) => {
    const filePath = path.join(MT5_FILES, fileName);

    if (!fs.existsSync(filePath)) {
      return reject(new Error("Trade file not found: " + fileName));
    }

    try {
      const content = fs.readFileSync(filePath, "utf8");
      const trades = parseTradesFromCsv(content);

      const totalTrades = trades.length;
      const wins = trades.filter((t) => t.profit > 0).length;
      const losses = trades.filter((t) => t.profit < 0).length;

      const netProfit = trades.reduce((sum, t) => sum + (t.profit || 0), 0);
      const grossProfit = trades
        .filter((t) => t.profit > 0)
        .reduce((sum, t) => sum + t.profit, 0);
      const grossLoss = Math.abs(
        trades.filter((t) => t.profit < 0).reduce((sum, t) => sum + t.profit, 0)
      );
      const profitFactor =
        grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 999.99 : 0;

      const buyTrades = trades.filter((t) => t.type === "BUY").length;
      const sellTrades = trades.filter((t) => t.type === "SELL").length;

      const result = {
        success: true,
        totalTrades,
        wins,
        losses,
        buyTrades,
        sellTrades,
        winRate: totalTrades ? ((wins / totalTrades) * 100).toFixed(2) : "0.00",
        netProfit: netProfit.toFixed(2),
        grossProfit: grossProfit.toFixed(2),
        grossLoss: grossLoss.toFixed(2),
        profitFactor: profitFactor.toFixed(2),
        trades: trades.reverse()
      };
      
      console.log("Dashboard result:", {
        totalTrades: result.totalTrades,
        netProfit: result.netProfit,
        wins: result.wins,
        losses: result.losses
      });

      resolve(result);
    } catch (err) {
      console.error("Error parsing dashboard data:", err);
      reject(err);
    }
  });
}

// ============================================================
// LIST CONFIG FILES
// ============================================================
function listConfigs() {
  try {
    if (!fs.existsSync(MT5_FILES)) return [];

    const files = fs.readdirSync(MT5_FILES);

    return files
      .filter((f) => {
        if (!f.endsWith(".txt")) return false;
        if (f.startsWith(".") || f.startsWith("_")) return false;
        if (!f.includes("_")) return false;
        if (f.includes("_trades")) return false;
        if (f.includes("MARKER")) return false;
        return true;
      })
      .map((f) => {
        const config = readConfigContent(f);
        return {
          fileName: f,
          user: config.user || f.split("_")[0] || "unknown",
          algo:
            config.algo ||
            f.replace(".txt", "").split("_").slice(1).join("_") ||
            "unknown",
          magic: config.magic || "auto",
          lot: config.lot || "0.1",
          demoMode: config.demo_mode === "true",
          config
        };
      });
  } catch (err) {
    console.error("Error listing configs:", err);
    return [];
  }
}

// ============================================================
// LIST TRADE LOG FILES
// ============================================================
function listTradeLogs() {
  try {
    if (!fs.existsSync(MT5_FILES)) return [];

    const files = fs.readdirSync(MT5_FILES);

    return files
      .filter((f) => f.endsWith("_trades.csv"))
      .map((f) => {
        const parts = f.replace("_trades.csv", "").split("_");
        const fullPath = path.join(MT5_FILES, f);
        const stats = fs.statSync(fullPath);

        return {
          fileName: f,
          user: parts[0] || "unknown",
          algo: parts.slice(1).join("_") || "unknown",
          size: stats.size,
          modified: stats.mtime
        };
      });
  } catch (err) {
    console.error("Error listing trade logs:", err);
    return [];
  }
}

// ============================================================
// READ CONFIG CONTENT
// ============================================================
function readConfigContent(fileName) {
  try {
    const filePath = path.join(MT5_FILES, fileName);
    if (!fs.existsSync(filePath)) return {};

    const content = fs.readFileSync(filePath, "utf8");
    const config = {};

    content.split("\n").forEach((line) => {
      line = line.trim();
      if (!line || line.startsWith("#")) return;
      const eqIndex = line.indexOf("=");
      if (eqIndex > 0) {
        const key = line.substring(0, eqIndex).trim();
        const value = line.substring(eqIndex + 1).trim();
        config[key] = value;
      }
    });

    return config;
  } catch (err) {
    console.error("Error reading config:", err);
    return {};
  }
}

// ============================================================
// READ CONFIG (FOR API)
// ============================================================
function readConfig(fileName) {
  const config = readConfigContent(fileName);
  if (Object.keys(config).length === 0) {
    throw new Error("Config not found: " + fileName);
  }
  return config;
}

// ============================================================
// WRITE CONFIG
// ============================================================
function writeConfig(fileName, config) {
  const filePath = path.join(MT5_FILES, fileName);

  const lines = [
    "# Algo Config",
    "user=" + (config.user || "user1"),
    "algo=" + (config.algo || "algo1"),
    "magic=" + (config.magic || "0"),
    "lot=" + (config.lot || "0.1"),
    "direction=" + (config.direction || "0"),
    "rsi_period=" + (config.rsi_period || "14"),
    "rsi_buy=" + (config.rsi_buy || "30"),
    "rsi_sell=" + (config.rsi_sell || "70"),
    "use_trend=" + (config.use_trend || "true"),
    "ema_fast=" + (config.ema_fast || "50"),
    "ema_slow=" + (config.ema_slow || "200"),
    "trade_asia=" + (config.trade_asia || "true"),
    "trade_london=" + (config.trade_london || "true"),
    "trade_ny=" + (config.trade_ny || "true"),
    "max_trades_day=" + (config.max_trades_day || "3"),
    "cooldown_min=" + (config.cooldown_min || "30"),
    "use_sl=" + (config.use_sl || "false"),
    "sl_points=" + (config.sl_points || "300"),
    "use_tp=" + (config.use_tp || "false"),
    "tp_points=" + (config.tp_points || "600"),
    "demo_mode=" + (config.demo_mode || "false"),
    "active=" + (config.active || "true"),
    "# Advanced Rules",
    "use_atr=" + (config.use_atr || "false"),
    "atr_period=" + (config.atr_period || "14"),
    "min_atr=" + (config.min_atr || "0.0010"),
    "news_filter=" + (config.news_filter || "false"),
    "news_before=" + (config.news_before || "30"),
    "news_after=" + (config.news_after || "30"),
    "drawdown_protect=" + (config.drawdown_protect || "false"),
    "max_drawdown=" + (config.max_drawdown || "10"),
    "candle_filter=" + (config.candle_filter || "false"),
    "min_candle_size=" + (config.min_candle_size || "50"),
    "frequency_limit=" + (config.frequency_limit || "false"),
    "max_trades_hour=" + (config.max_trades_hour || "2")
  ];

  fs.writeFileSync(filePath, lines.join("\n"));

  const tradeLogFile = config.user + "_" + config.algo + "_trades.csv";
  const tradeLogPath = path.join(MT5_FILES, tradeLogFile);
  if (!fs.existsSync(tradeLogPath)) {
    fs.writeFileSync(
      tradeLogPath,
      "time,symbol,type,lot,price,sl,tp,profit,magic,user,algo\n"
    );
  }

  return true;
}

// ============================================================
// DELETE CONFIG
// ============================================================
function deleteConfig(fileName) {
  const filePath = path.join(MT5_FILES, fileName);
  
  // First, mark as deleted in the file itself
  if (fs.existsSync(filePath)) {
    try {
      const config = readConfigContent(fileName);
      config.deleted = 'true';
      config.active = 'false';
      writeConfig(fileName, config);
      
      // Wait a moment for EA to read it
      setTimeout(() => {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      }, 2000);
    } catch (e) {
      // If that fails, just delete it
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
  }
  
  return true;
}

// ============================================================
// CHECK PATH
// ============================================================
function checkPath() {
  return {
    path: MT5_FILES,
    exists: fs.existsSync(MT5_FILES)
  };
}

module.exports = {
  getDashboardData,
  listConfigs,
  listTradeLogs,
  readConfig,
  writeConfig,
  deleteConfig,
  checkPath,
  MT5_FILES
};