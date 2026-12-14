#!/bin/bash
# Opens the three terminals this project needs, in the right folders. Double-click it, or run ./start_all.command
# The live loop runs under caffeinate, so the Mac cannot go to sleep while it is running.
ROOT="$(cd "$(dirname "$0")" && pwd)"
osascript <<APPLESCRIPT
tell application "Terminal"
  activate
  do script "cd \"$ROOT/python_engine\" && echo '== API ==' && python3 -m uvicorn api:app --reload --port 8000"
  do script "cd \"$ROOT/frontend\" && echo '== FRONTEND ==' && npm run dev"
  do script "cd \"$ROOT/python_engine\" && echo '== LIVE LOOP ==' && caffeinate -dims python3 main.py"
end tell
APPLESCRIPT
echo "Opened API, frontend and live loop. In a 4th terminal run: python3 python_engine/check_system.py"
