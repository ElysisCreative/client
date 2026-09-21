#!/usr/bin/env bash
set -euo pipefail

# tauri-dev-start.sh — inicia pnpm dev (Tauri + Vite) en bgj y conecta tauri-mcp
# Uso:
#   ./scripts/tauri-dev-start.sh [--port 9223] [--timeout 300] [--state-file /tmp/tauri-dev.json]
# Salida: JSON con { job, uid, pid, port, stateFile, status } + logs en stderr
# Requiere: bgj (agent-sommelier), pnpm, jq

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="9223"
TIMEOUT="300"
STATE_FILE="/tmp/tauri-dev.json"

usage() {
  echo "Usage: $0 [--port PORT] [--timeout SECS] [--state-file PATH]"
  echo "  --port        Puerto MCP Bridge (default: 9223)"
  echo "  --timeout     Espera máxima para el WebSocket (default: 300s)"
  echo "  --state-file  Archivo JSON de estado (default: /tmp/tauri-dev.json)"
  exit 0
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) PORT="$2"; shift 2;;
    --timeout) TIMEOUT="$2"; shift 2;;
    --state-file) STATE_FILE="$2"; shift 2;;
    -h|--help) usage;;
    *) echo "Arg desconocido: $1" >&2; usage;;
  esac
done

need() { command -v "$1" >/dev/null 2>&1 || { echo "❌ Falta comando: $1" >&2; exit 1; }; }
need bgj
need pnpm
need jq

if ! command -v pnpm exec tauri-mcp >/dev/null 2>&1 && ! pnpm exec tauri-mcp --help >/dev/null 2>&1; then
  echo "❌ tauri-mcp CLI no encontrado (pnpm exec tauri-mcp). ¿pnpm install?" >&2
  exit 1
fi

echo "▶ Lanzando pnpm dev en bgj (cwd=$ROOT, port=$PORT)..." >&2
# bgj run imprime el nombre del job en stdout (ej: lantern-pnpm)
JOB="$(bgj run --cwd "$ROOT" "pnpm dev 2>&1" 2>&1 | tail -n1 | tr -d '\r')"
if [[ -z "$JOB" ]]; then
  echo "❌ bgj run no devolvió nombre de job" >&2
  exit 1
fi
echo "✓ bgj job: $JOB" >&2

# Poll hasta que el plugin MCP Bridge anuncie el WebSocket
echo "⏳ Esperando MCP Bridge (WebSocket 0.0.0.0:$PORT) — timeout ${TIMEOUT}s..." >&2
START_TS=$(date +%s)
READY=0
while true; do
  NOW=$(date +%s)
  ELAPSED=$((NOW - START_TS))
  if [[ $ELAPSED -ge $TIMEOUT ]]; then
    echo "❌ Timeout ${TIMEOUT}s esperando MCP Bridge" >&2
    bgj logs "$JOB" 2>&1 | tail -n 100 >&2 || true
    bgj status "$JOB" 2>&1 | head -n 50 >&2 || true
    echo "ℹ️  El job sigue corriendo. Para limpiarlo: ./scripts/tauri-dev-stop.sh --job $JOB --port $PORT" >&2
    exit 1
  fi

  # Si el job murió prematuramente, abortar
  STATUS_JSON="$(bgj status "$JOB" 2>&1 || true)"
  if echo "$STATUS_JSON" | grep -q '"process_state": "dead"'; then
    echo "❌ bgj job murió antes de estar listo" >&2
    bgj logs "$JOB" 2>&1 | tail -n 200 >&2 || true
    exit 1
  fi

  if bgj logs "$JOB" 2>&1 | grep -q "WebSocket server listening on.*:$PORT"; then
    READY=1
    echo "✓ MCP Bridge listo (${ELAPSED}s)" >&2
    break
  fi
  # También aceptamos el log alternativo del plugin
  if bgj logs "$JOB" 2>&1 | grep -q "MCP Bridge plugin initialized.*:$PORT"; then
    READY=1
    echo "✓ MCP Bridge inicializado (${ELAPSED}s)" >&2
    # esperar un poco más al WS
    sleep 1
    if bgj logs "$JOB" 2>&1 | grep -q "WebSocket server listening on.*:$PORT"; then
      break
    fi
  fi
  sleep 2
done

if [[ $READY -ne 1 ]]; then
  echo "❌ No se detectó MCP Bridge" >&2
  exit 1
fi

# Intentar conectar driver-session (reintentos por si el WS tarda 1-2s extra)
echo "▶ Conectando tauri-mcp driver-session (port $PORT)..." >&2
ATTEMPTS=5
for i in $(seq 1 $ATTEMPTS); do
  if pnpm exec tauri-mcp driver-session start --port "$PORT" >/dev/null 2>&1; then
    break
  fi
  echo "  reintento $i/$ATTEMPTS..." >&2
  sleep 2
  if [[ $i -eq $ATTEMPTS ]]; then
    echo "❌ driver-session start falló tras $ATTEMPTS intentos" >&2
    pnpm exec tauri-mcp driver-session start --port "$PORT" 2>&1 | head -n 50 >&2 || true
    exit 1
  fi
done

# Verificar connected:true (soporta JSON escapado y normal)
STATUS_OUT="$(pnpm exec tauri-mcp driver-session status --json 2>&1 || true)"
# El CLI devuelve {text: "{\"connected\":true,...}"} escapado, así que buscamos connected.*true
if ! echo "$STATUS_OUT" | grep -qE 'connected[^a-zA-Z]*:[^a-zA-Z]*true'; then
  echo "❌ driver-session no conectado" >&2
  echo "$STATUS_OUT" | head -n 100 >&2
  exit 1
fi
echo "✓ driver-session conectado" >&2

# Recolectar info del job (evitar $UID readonly)
BGJ_STATUS="$(bgj status "$JOB" 2>&1)"
BGJ_UID="$(echo "$BGJ_STATUS" | jq -r '.uid // empty' 2>/dev/null || echo "")"
PID="$(echo "$BGJ_STATUS" | jq -r '.pid // empty' 2>/dev/null || echo "")"
# Extraer identifier robusto: text es JSON stringificado, usar fromjson
IDENTIFIER="$(echo "$STATUS_OUT" | jq -r '.text // empty' 2>/dev/null | jq -r 'try (fromjson | .identifier) // empty' 2>/dev/null || true)"
if [[ -z "$IDENTIFIER" || "$IDENTIFIER" == "null" ]]; then
  IDENTIFIER="$(echo "$STATUS_OUT" | grep -oE '"identifier"[[:space:]]*:[[:space:]]*"[^"]+"' | head -n1 | grep -oE '"[^"]+"$' | tr -d '"' || echo "")"
fi
[[ -z "$IDENTIFIER" || "$IDENTIFIER" == "null" ]] && IDENTIFIER="ElysisClient"

# Escribir state file para el stop script
mkdir -p "$(dirname "$STATE_FILE")"
jq -n \
  --arg job "$JOB" \
  --arg uid "$BGJ_UID" \
  --arg pid "$PID" \
  --arg port "$PORT" \
  --arg identifier "$IDENTIFIER" \
  --arg stateFile "$STATE_FILE" \
  --arg cwd "$ROOT" \
  '{job:$job, uid:$uid, pid:($pid|tonumber? // $pid), port:($port|tonumber), identifier:$identifier, cwd:$cwd, stateFile:$stateFile, startedAt:(now|todate)}' > "$STATE_FILE"

echo "✓ State guardado en $STATE_FILE" >&2

# Salida JSON final a stdout (para piping)
jq -n \
  --arg job "$JOB" \
  --arg uid "$BGJ_UID" \
  --arg pid "$PID" \
  --arg port "$PORT" \
  --arg identifier "$IDENTIFIER" \
  --arg stateFile "$STATE_FILE" \
  '{job:$job, uid:$uid, pid:($pid|tonumber? // $pid), port:($port|tonumber), identifier:$identifier, stateFile:$stateFile, status:"running", bgjLogs:"bgj logs $job", bgjStatus:"bgj status $job"}'

echo "▶ Listo. Prueba: pnpm exec tauri-mcp webview-screenshot --file /tmp/shot.png && pnpm exec tauri-mcp ipc-get-backend-state --json" >&2
echo "▶ Para detener: ./scripts/tauri-dev-stop.sh --file $STATE_FILE" >&2
echo "▶ O manual: ./scripts/tauri-dev-stop.sh --job $JOB --port $PORT" >&2
