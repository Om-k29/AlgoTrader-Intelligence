# AlgoTrader Intelligence

An AI-powered algorithmic trading platform combining Retrieval-Augmented Generation (RAG), multi-agent AI architecture, and MetaTrader 5 integration.

## Overview

AlgoTrader Intelligence simplifies algorithmic trading strategy creation through natural-language instructions, AI-powered strategy generation, risk validation, automated execution, and performance analytics.

## Key Features

- Natural-language trading strategy configuration.
- AI-powered multi-agent architecture.
- RAG-based trading knowledge retrieval.
- Dynamic strategy generation.
- Risk validation and management.
- MetaTrader 5 Expert Advisor integration.
- Multiple configurable trading strategies.
- Trading performance monitoring and analytics.

## Architecture

1. User enters trading requirements through the web application.
2. Interpreter Agent converts instructions into structured parameters.
3. RAG retrieves relevant trading knowledge.
4. Dynamic Strategy Agent generates the strategy.
5. Risk Agent validates trading parameters.
6. Market Context Agent evaluates market conditions.
7. Strategy configuration is saved in TXT files.
8. MT5 Expert Advisor reads the configuration and executes trades.
9. CSV logs store trade information.
10. Investor dashboard displays performance analytics.

## Technology Stack

- Frontend: React.js, Vite
- Backend: Python, FastAPI
- AI: LLMs, RAG, LangChain
- Embeddings: Sentence Transformers
- Vector Database: ChromaDB
- Trading Platform: MetaTrader 5, MQL5
- Data: TXT configuration files and CSV logs

## Project Structure

- `frontend/` – React-based web application.
- `python_engine/` – Python backend, AI agents and strategy engine.
- `start_all.command` – Project startup script.

## Getting Started

### Frontend

```bash
cd frontend
npm install
npm run dev
