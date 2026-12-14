# AlgoTrader Intelligence

**AI-Powered Algorithmic Trading | RAG | Multi-Agent AI | MetaTrader 5**

An intelligent algorithmic trading platform that combines Retrieval-Augmented Generation (RAG), specialized AI agents, and MetaTrader 5 integration to simplify trading strategy creation, validation, execution, and performance monitoring.

---

## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [System Architecture](#system-architecture)
- [AI Multi-Agent Workflow](#ai-multi-agent-workflow)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [MetaTrader 5 Configuration](#metatrader-5-configuration)
- [Configuration and Environment Variables](#configuration-and-environment-variables)
- [Execution Workflow](#execution-workflow)
- [Security Considerations](#security-considerations)
- [Future Scope](#future-scope)
- [Disclaimer](#disclaimer)

---

## Overview

AlgoTrader Intelligence is an AI-powered algorithmic trading platform designed to bridge the gap between natural-language trading requirements and automated strategy execution.

Users can describe their trading requirements through a web interface. A multi-agent AI system interprets these instructions, retrieves relevant trading knowledge, generates strategy parameters, and validates them using risk management rules.

The approved strategy configuration is communicated to a MetaTrader 5 Expert Advisor (EA), which handles trade execution.

The platform also includes an Investor Intelligence Dashboard that reads trading logs and presents performance statistics and analytical insights.

The system is divided into two independent components:

1. **Algorithmic Trading Engine:** Handles strategy configuration, market evaluation, and trade execution through MT5.
2. **Investor Intelligence Dashboard:** Reads trading logs, calculates performance metrics, and presents analytical insights.

---

## Key Features

- Natural-language trading strategy configuration.
- AI-powered multi-agent strategy generation.
- Retrieval-Augmented Generation (RAG) for trading knowledge retrieval.
- Dynamic strategy generation based on user requirements.
- Risk validation and configurable trading parameters.
- Market context analysis.
- MetaTrader 5 Expert Advisor integration.
- File-based strategy configuration using TXT files.
- CSV-based trade logging.
- Multiple algorithm configurations with unique Magic Numbers.
- Investor dashboard for trading performance analytics.
- Configurable trading parameters such as RSI, EMA, ATR, stop-loss, take-profit, and trading sessions.

---

## System Architecture

```mermaid
flowchart TD
    A[User] --> B[Web Application]
    B --> C[AI Multi-Agent System]

    C --> D[Interpreter Agent]
    D --> E[RAG Knowledge Retrieval]
    E --> F[Dynamic Strategy Agent]

    F --> G[Risk Agent]
    G --> H[Market Context Agent]

    H --> I[Strategy Configuration]
    I --> J[TXT Configuration Files]

    J --> K[MT5 Expert Advisor]
    K --> L[Automated Trade Execution]
    L --> M[CSV Trade Logs]

    M --> N[Investor Intelligence Dashboard]
```

### Independent System Components

**1. Algorithmic Trading Engine**
- Interprets strategy requirements.
- Generates and validates strategy configurations.
- Communicates configuration files to MT5.
- Executes trading logic through the Expert Advisor.
- Records execution information.

**2. Investor Intelligence Dashboard**
- Reads CSV trade logs.
- Calculates trading statistics.
- Displays equity and performance information.
- Helps users analyze strategy performance.

The dashboard is designed for monitoring and analytics; trade execution is handled by the MT5 execution engine.

---

## AI Multi-Agent Workflow

The platform uses specialized agents to divide the strategy-generation process into smaller tasks.

| Agent | Responsibility |
|---|---|
| Interpreter Agent | Understands natural-language instructions and extracts structured trading parameters. |
| Dynamic Strategy Agent | Generates trading strategies based on user requirements and retrieved knowledge. |
| Risk Agent | Validates risk parameters and trading constraints. |
| Market Context Agent | Evaluates market conditions and provides contextual information. |

### Retrieval-Augmented Generation (RAG)

The RAG system retrieves relevant information from a trading knowledge base before strategy generation.

The retrieval process uses:
- Sentence Transformers for generating text embeddings.
- Vector similarity search for retrieving relevant information.
- ChromaDB for storing and retrieving knowledge.

This allows the AI system to use relevant trading concepts and predefined knowledge while generating strategies.

---

## Technology Stack

| Component | Technologies |
|---|---|
| Frontend | React.js, Vite, JavaScript |
| Backend | Python, FastAPI |
| AI Architecture | LLM-based Multi-Agent System |
| RAG | LangChain, Retrieval-Augmented Generation |
| Embeddings | Sentence Transformers |
| Vector Database | ChromaDB |
| Trading Platform | MetaTrader 5 |
| Trading Language | MQL5 |
| Configuration | TXT files |
| Trade Logging | CSV files |

---

## Project Structure

```text
AlgoTrader-Intelligence/
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── views/
│   │   ├── api/
│   │   ├── utils/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   │
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
│
├── python_engine/
│   ├── api.py
│   ├── main.py
│   ├── orchestrator.py
│   ├── interpreter_agent.py
│   ├── dynamic_strategy.py
│   ├── market_context.py
│   ├── market_context_agent.py
│   ├── validator_agent.py
│   ├── risk_guard.py
│   ├── signal_engine.py
│   ├── config_writer.py
│   ├── knowledge_base.py
│   ├── algo_registry.py
│   ├── live_data.py
│   ├── historical_data.py
│   └── knowledge_base_docs/
│
├── start_all.command
├── .gitignore
└── README.md
```

*Note: The structure above highlights the main application components. Additional files and modules may exist in the repository.*

---

## Getting Started

### Prerequisites

Install the following before running the project:

- Python 3 and pip.
- Node.js and npm.
- MetaTrader 5.
- A configured MetaTrader demo account.
- Required AI API credentials.

### 1. Clone the Repository

```bash
git clone https://github.com/Om-k29/AlgoTrader-Intelligence.git

cd AlgoTrader-Intelligence
```

### 2. Setup the Frontend

Open a terminal:

```bash
cd frontend

npm install

npm run dev
```

Open the local development URL displayed in your terminal.

### 3. Setup the Python Backend

Open another terminal:

```bash
cd python_engine
```

Install the Python dependencies specified by the project.

If a `requirements.txt` file is provided:

```bash
python3 -m pip install -r requirements.txt
```

Start the API:

```bash
python3 -m uvicorn api:app --reload --port 8000
```

The API documentation can be accessed at:

```text
http://127.0.0.1:8000/docs
```

### 4. Start the Strategy Engine

Open another terminal:

```bash
cd python_engine

python3 main.py
```

The strategy engine evaluates configured algorithms and generates trading signals.

### 5. Verify the System

From the project root:

```bash
python3 python_engine/check_system.py
```

This checks API availability, MT5 Common Files integration, market data freshness, and strategy signal generation.

---

## MetaTrader 5 Configuration

MetaTrader 5 acts as the trade execution environment for the project. The Expert Advisor is responsible for reading strategy configurations and executing trades according to the defined rules.

### Step 1: Install MetaTrader 5

1. Download MetaTrader 5 from the official MetaQuotes website.
2. Install the application on your system.
3. Open MetaTrader 5.
4. Log in using a demo trading account.
5. Wait for market prices to load.

Official website: https://www.metatrader5.com/

### Step 2: Open the MT5 Data Folder

Inside MetaTrader 5:

1. Open the **File** menu.
2. Select **Open Data Folder**.
3. Navigate to:

```text
MQL5/
    Experts/
```

This is the standard location for custom Expert Advisors.

### Step 3: Install the Expert Advisor

1. Copy the project's MQL5 Expert Advisor source file (`.mq5`) into the `MQL5/Experts/` directory.
2. If you have a compiled `.ex5` file, copy it into the same appropriate Experts directory.
3. Open MetaEditor using the MT5 toolbar or press F4.
4. Locate the Expert Advisor in the Navigator.
5. Open the `.mq5` source file and compile it.
6. Return to MetaTrader 5 and refresh the Expert Advisors list.

**Important:** The MQL5 Expert Advisor source or compiled file must be available separately. It is not automatically installed by cloning this repository.

### Step 4: Enable Algorithmic Trading

1. Open a demo trading account.
2. Open the required trading instrument's chart.
3. Drag the Expert Advisor onto the chart.
4. Review its input parameters.
5. Enable algorithmic trading in the MT5 toolbar.
6. Allow algorithmic trading in the Expert Advisor settings, if required.
7. Check the Experts and Journal tabs for errors.

### Step 5: Configure Strategy Files

The Python engine generates strategy configurations that are consumed by the MT5 Expert Advisor.

The project's configuration workflow uses:

- TXT files for strategy parameters.
- CSV files for trade logs.
- Unique Magic Numbers to identify individual algorithms.

The Expert Advisor and Python configuration writer must agree on the configuration filename, location, and parameter format.

For configurations using MT5 Common Files, the EA must read the appropriate shared files location. Verify the exact location and filename against the EA's MQL5 implementation before running it.

### Step 6: Test the Integration

Before using any live account:

1. Start the Python API.
2. Start the strategy engine.
3. Verify that market prices are updating.
4. Confirm that the strategy configuration is being generated.
5. Confirm that the Expert Advisor can read the configuration.
6. Check the Experts and Journal tabs.
7. Verify that CSV logs are being generated.
8. Confirm that the dashboard can read and display the trading data.

**Always validate the complete workflow using a demo account first.**

---

## Configuration and Environment Variables

API credentials and other private configuration values should be stored locally and never committed to GitHub.

Create a local `.env` file where required by the application.

Example:

```env
OPENAI_API_KEY=your_api_key_here
```

Use the actual environment variable names required by the application code. The example above is illustrative.

Never upload your real `.env` file.

---

## Execution Workflow

The overall execution process is:

1. User submits strategy requirements.
2. Interpreter Agent processes the instructions.
3. RAG retrieves relevant trading knowledge.
4. Dynamic Strategy Agent generates strategy parameters.
5. Risk Agent validates the proposed strategy.
6. Market Context Agent evaluates market conditions.
7. Approved parameters are written to configuration files.
8. MT5 Expert Advisor reads the configurations.
9. Trading conditions are evaluated.
10. Eligible trades are executed.
11. Execution information is recorded in CSV files.
12. Investor Intelligence Dashboard displays performance analytics.

---

## Security Considerations

- Never commit API keys, tokens, or passwords.
- Keep `.env` files out of version control.
- Never publish personal trading account credentials.
- Keep private trading logs and configurations out of public repositories.
- Use demo accounts for testing.
- Apply risk limits before enabling automated execution.
- Review generated strategies before deployment.

---

## Future Scope

- Advanced historical backtesting.
- Machine-learning-based market prediction.
- Improved strategy optimization.
- Advanced portfolio-level risk management.
- Real-time financial news analysis.
- Additional trading platform integrations.
- Cloud-based deployment and monitoring.
- Mobile application for performance monitoring.

---

## Disclaimer

AlgoTrader Intelligence is developed for educational and research purposes.

Algorithmic trading involves financial risk. AI-generated strategies may contain errors and do not guarantee profitability. Always conduct proper testing, use appropriate risk controls, and validate strategies in a demo environment before considering live trading.

---

## Author

**Om Kumbhare**

GitHub: https://github.com/Om-k29

Project: [AlgoTrader Intelligence](https://github.com/Om-k29/AlgoTrader-Intelligence)
