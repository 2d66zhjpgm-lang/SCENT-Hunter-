#!/usr/bin/env bash
# Scent Hunter — one command to build and run everything on your Mac (or Linux PC).
# Serves the app AND the API on port 8000, reachable from your iPhone on the same Wi-Fi.
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-8000}"

command -v python3 >/dev/null || { echo "Python 3.11+ is required (https://www.python.org/downloads/)"; exit 1; }
command -v npm >/dev/null || { echo "Node.js 20+ is required (https://nodejs.org)"; exit 1; }

# Backend
if [ ! -d backend/.venv ]; then
  echo "→ Creating Python environment"
  python3 -m venv backend/.venv
fi
backend/.venv/bin/pip install -q -r backend/requirements.txt
[ -f backend/.env ] || cp backend/.env.example backend/.env

# Frontend (rebuild when sources changed)
if [ ! -d frontend/node_modules ]; then (cd frontend && npm install); fi
if [ ! -f frontend/dist/index.html ] || [ -n "$(find frontend/src frontend/index.html -newer frontend/dist/index.html 2>/dev/null | head -1)" ]; then
  echo "→ Building the iPhone app"
  (cd frontend && npm run build)
fi

IP=$( (ipconfig getifaddr en0 || ipconfig getifaddr en1 || hostname -I | awk '{print $1}') 2>/dev/null || true)
echo ""
echo "  Scent Hunter is running"
echo "  On this computer:  http://localhost:${PORT}"
[ -n "$IP" ] && echo "  On your iPhone:    http://${IP}:${PORT}   (same Wi-Fi; see README for HTTPS)"
echo ""
cd backend && exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$PORT"
