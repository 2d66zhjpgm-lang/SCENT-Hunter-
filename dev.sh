#!/usr/bin/env bash
# Development mode: API with auto-reload on :8000 + Vite dev server with hot reload on :5173.
set -euo pipefail
cd "$(dirname "$0")"
[ -d backend/.venv ] || python3 -m venv backend/.venv
backend/.venv/bin/pip install -q -r backend/requirements.txt pytest
[ -f backend/.env ] || cp backend/.env.example backend/.env
[ -d frontend/node_modules ] || (cd frontend && npm install)
(cd backend && .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload) &
API=$!
trap 'kill $API' EXIT
cd frontend && npm run dev
