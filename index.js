const express = require("express");
const fs = require("fs");
const path = require("path");
const {
  getDashboardData,
  listConfigs,
  listTradeLogs,
  readConfig,
  writeConfig,
  deleteConfig,
  checkPath,
  MT5_FILES
} = require("./dashboard");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Health
app.get("/api/health", (req, res) => {
  const p = checkPath();
  res.json({ status: "OK", mt5PathExists: p.exists, path: p.path });
});

// List algos
app.get("/api/algos", (req, res) => {
  try {
    const configs = listConfigs();
    const logs = listTradeLogs();
    
    const algos = configs.map(c => {
      const log = logs.find(l => l.user === c.user && l.algo === c.algo);
      return {
        ...c,
        hasTradeLog: !!log && log.size > 60,
        tradeLogFile: c.user + "_" + c.algo + "_trades.csv"
      };
    });
    
    res.json({ success: true, count: algos.length, algos });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get config
app.get("/api/config/:file", (req, res) => {
  try {
    const config = readConfig(req.params.file);
    res.json({ success: true, config });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// Update config (for start/stop)
app.post("/api/update-config/:file", (req, res) => {
  try {
    writeConfig(req.params.file, req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create algo
app.post("/api/create-algo", (req, res) => {
  try {
    const { user, algo } = req.body;
    if (!user || !algo) {
      return res.status(400).json({ error: "user and algo required" });
    }
    
    const fileName = user + "_" + algo + ".txt";
    writeConfig(fileName, req.body);
    
    res.json({ success: true, file: fileName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete algo
app.delete("/api/config/:file", (req, res) => {
  try {
    deleteConfig(req.params.file);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dashboard
app.get("/api/dashboard/:file", async (req, res) => {
  try {
    const data = await getDashboardData(req.params.file);
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// Home
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// INTEL MODULE INJECTION
require('./intelligence')(app);

// Start
const PORT = 3000;
app.listen(PORT, () => {
  console.log("");
  console.log("========================================");
  console.log("  AlgoTrader Dashboard");
  console.log("  http://localhost:" + PORT);
  console.log("  MT5: " + (checkPath().exists ? "Connected" : "Not Found"));
  console.log("========================================");
  console.log("");
});