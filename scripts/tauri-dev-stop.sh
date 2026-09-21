#!/usr/bin/env bash
set -euo pipefail

# tauri-dev-stop.sh — detiene limpiamente pnpm dev + tauri-mcp
# Uso:
#   ./scripts/tauri-dev-stop.sh --file /tmp/tauri-dev.json
#   ./scripts/tauri-dev-stop.sh --job lantern-pnpm --port 9223
#   ./scripts/tauri-dev-stop.sh --all   # intenta cerrar cualquier job tauri dev
# Hace: driver-session stop, daemon stop, bgj stop/kill/rm, pkill fallback, prune

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT=""
JOB=""
STATE_FILE=""
DO_ALL=0
SKIP_DAEMON=0

usage() {
  echo "Usage: $0 [--job NAME] [--port PORT] [--file PATH] [--all] [--skip-daemon]"
  echo "  --job         Nombre bgj (ej: lantern-pnpm)"
  echo "  --port        Puerto MCP (default: 9223 o el del state file)"
  echo "  --file        Archivo JSON generado por tauri-dev-start.sh"
  echo "  --all         Detiene todos los jobs bgj y sesiones MCP"
  echo "  --skip-daemon No detiene el daemon mcporter (útil si compartes daemon)"
  exit 0
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --job) JOB="$2"; shift 2;;
    --port) PORT="$2"; shift 2;;
    --file) STATE_FILE="$2"; shift 2;;
    --all) DO_ALL=1; shift;;
    --skip-daemon) SKIP_DAEMON=1; shift;;
    -h|--help) usage;;
    *) echo "Arg desconocido: $1" >&2; usage;;
  esac
done

# Resolver desde state file si existe
if [[ -n "$STATE_FILE" && -f "$STATE_FILE" ]]; then
  echo "▶ Leyendo state file: $STATE_FILE" >&2
  if command -v jq >/dev/null 2>&1; then
    JOB_FROM_FILE="$(jq -r '.job // empty' "$STATE_FILE" 2>/dev/null || echo "")"
    PORT_FROM_FILE="$(jq -r '.port // empty' "$STATE_FILE" 2>/dev/null || echo "")"
    [[ -z "$JOB" && -n "$JOB_FROM_FILE" ]] && JOB="$JOB_FROM_FILE"
    [[ -z "$PORT" && -n "$PORT_FROM_FILE" ]] && PORT="$PORT_FROM_FILE"
  else
    # fallback grep sin jq
    JOB_FROM_FILE="$(grep -o '"job"[[:space:]]*:[[:space:]]*"[^"]*"' "$STATE_FILE" | cut -d'"' -f4 || echo "")"
    PORT_FROM_FILE="$(grep -o '"port"[[:space:]]*:[[:space:]]*[0-9]*' "$STATE_FILE" | grep -o '[0-9]*' || echo "")"
    [[ -z "$JOB" && -n "$JOB_FROM_FILE" ]] && JOB="$JOB_FROM_FILE"
    [[ -z "$PORT" && -n "$PORT_FROM_FILE" ]] && PORT="$PORT_FROM_FILE"
  fi
fi

[[ -z "$PORT" ]] && PORT="9223"

# Modo --all: recolectar todos los jobs
JOBS=()
if [[ $DO_ALL -eq 1 ]]; then
  echo "▶ Modo --all: recolectando jobs bgj..." >&2
  # bgj list --all muestra tabla; extraer primera columna
  if command -v bgj >/dev/null 2>&1; then
    while IFS= read -r line; do
      # filtrar header y líneas vacías
      name="$(echo "$line" | awk '{print $1}' | tr -d '│┌┐└┘─' | xargs || true)"
      if [[ -n "$name" && "$name" != "Name" && "$name" != "No" ]]; then
        JOBS+=("$name")
      fi
    done < <(bgj list --all 2>&1 | tail -n +3 || true)
  fi
  # también añadir JOB explícito si no estaba
  if [[ -n "$JOB" ]]; then
    found=0
    for j in "${JOBS[@]}"; do [[ "$j" == "$JOB" ]] && found=1; done
    [[ $found -eq 0 ]] && JOBS+=("$JOB")
  fi
  # si no hay jobs, al menos intentamos limpiar sesiones MCP y pkill
  if [[ ${#JOBS[@]} -eq 0 ]]; then
    echo "ℹ️  No se encontraron jobs bgj, limpiando sesiones MCP y procesos huérfanos..." >&2
  else
    echo "  jobs detectados: ${JOBS[*]}" >&2
  fi
else
  # modo single
  if [[ -n "$JOB" ]]; then
    JOBS=("$JOB")
  else
    # intentar autodetectar job corriendo de tauri dev (último)
    if command -v bgj >/dev/null 2>&1; then
      DETECTED="$(bgj list 2>&1 | awk 'NR>2 {print $1}' | head -n1 | tr -d '│' | xargs || true)"
      if [[ -n "$DETECTED" && "$DETECTED" != "No" ]]; then
        JOBS=("$DETECTED")
        JOB="$DETECTED"
        echo "ℹ️  Autodetectado job: $JOB" >&2
      fi
    fi
  fi
fi

# 1) Detener sesiones MCP (no depende del job)
echo "▶ Deteniendo tauri-mcp driver-session (port $PORT)..." >&2
if command -v pnpm >/dev/null 2>&1; then
  pnpm exec tauri-mcp driver-session stop --port "$PORT" 2>&1 | head -n 20 >&2 || pnpm exec tauri-mcp driver-session stop 2>&1 | head -n 20 >&2 || echo "  (sin sesión activa)" >&2
else
  echo "  pnpm no encontrado, saltando driver-session stop" >&2
fi

if [[ $SKIP_DAEMON -eq 0 ]]; then
  echo "▶ Deteniendo tauri-mcp daemon..." >&2
  if command -v pnpm >/dev/null 2>&1; then
    pnpm exec tauri-mcp daemon stop 2>&1 | head -n 20 >&2 || echo "  (daemon ya detenido)" >&2
  fi
else
  echo "⏭️  Saltando daemon stop (--skip-daemon)" >&2
fi

# 2) Detener jobs bgj
for j in "${JOBS[@]}"; do
  [[ -z "$j" ]] && continue
  echo "▶ bgj stop $j..." >&2
  bgj stop "$j" 2>&1 | head -n 20 >&2 || true
  sleep 1
  # si sigue alive, kill forzado
  if bgj status "$j" 2>&1 | grep -q '"process_state": "alive"'; then
    echo "  aún vivo, bgj kill $j..." >&2
    bgj kill "$j" 2>&1 | head -n 20 >&2 || true
    sleep 1
  fi
  echo "▶ bgj rm $j..." >&2
  bgj rm "$j" 2>&1 | head -n 20 >&2 || true
done

# Si no había job explícito pero había pnpm dev huérfano, pkill fallback
echo "▶ Fallback pkill (elysis_client, vite, react-router dev)..." >&2
pkill -f "elysis_client" 2>&1 | head >&2 || true
pkill -f "vite" 2>&1 | head >&2 || true
# No matamos node global, solo procesos con cwd del proyecto
# Opcional: pkill -f "pnpm dev" (más agresivo)
if pgrep -f "pnpm dev" >/dev/null 2>&1; then
  echo "  matando pnpm dev huérfanos..." >&2
  pkill -f "pnpm dev" 2>&1 | head >&2 || true
fi

# Prune jobs stale
if command -v bgj >/dev/null 2>&1; then
  echo "▶ bgj prune (limpia registros no-running)..." >&2
  bgj prune 2>&1 | head -n 20 >&2 || true
  echo "▶ Estado final:" >&2
  bgj list --all 2>&1 | head -n 50 >&2 || true
fi

# Limpiar state file si existe
if [[ -n "$STATE_FILE" && -f "$STATE_FILE" ]]; then
  echo "▶ Borrando state file $STATE_FILE..." >&2
  rm -f "$STATE_FILE" 2>&1 | head >&2 || true
fi

echo "✓ Limpieza completa." >&2
