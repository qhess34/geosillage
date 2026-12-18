#!/usr/bin/env bash
# Lance GeoSillage sur http://127.0.0.1:8765
# 1re fois : crée l'environnement Python et construit l'interface.
set -euo pipefail
cd "$(dirname "$0")"
command -v exiftool >/dev/null || { echo "ExifTool manquant : sudo apt install libimage-exiftool-perl"; exit 1; }
command -v jpegtran >/dev/null || echo "jpegtran manquant (floutage / logo au nadir désactivés) : sudo apt install libjpeg-turbo-progs"
if [ ! -d .venv ]; then
  python3 -m venv .venv
fi
# dependencies added since the first run (numpy for the nadir) are installed too
.venv/bin/python -c "import numpy" 2>/dev/null || .venv/bin/pip install -q -r backend/requirements.txt
if [ ! -f frontend/dist/index.html ]; then
  (cd frontend && npm ci --no-audit --no-fund && npm run build)
fi
cd backend
exec ../.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "${PORT:-8765}"
