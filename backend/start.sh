#!/usr/bin/env bash
# Boots the Josef worker on a GPU pod. Safe to re-run.
#   SITE=https://<your-site> bash start.sh
# The worker code is published by the website build at $SITE/worker/ and is
# re-downloaded automatically whenever its version changes.
set -u
: "${SITE:?Set SITE to the website origin, e.g. https://josef.vercel.app}"
WORK=/workspace
APP=$WORK/josef-worker
LOGDIR=$WORK/josef-logs
mkdir -p "$APP" "$LOGDIR" $WORK/josef-data
export JOSEF_LOG=$LOGDIR/josef.log JOSEF_DATA=$WORK/josef-data
export HF_HOME=$WORK/hf UV_CACHE_DIR=$WORK/uv-cache UV_TOOL_DIR=$WORK/uv-tools UV_PYTHON_INSTALL_DIR=$WORK/uv-python
export PATH="$HOME/.local/bin:$WORK/venv/bin:$PATH" PYTHONUNBUFFERED=1 HF_HUB_ENABLE_HF_TRANSFER=0
exec >>"$JOSEF_LOG" 2>&1
echo "=== boot $(date -u +%FT%TZ) site=$SITE ==="

# Setup progress is readable at :8001/josef.log until the API is up.
(cd "$LOGDIR" && nohup python3 -m http.server 8001 >/dev/null 2>&1 &)

fetch() {
  local v; v=$(curl -fsSL "$SITE/worker/version.txt?t=$(date +%s)") || return 1
  if [ "$v" != "$(cat "$APP/version.txt" 2>/dev/null)" ]; then
    echo "[worker] downloading version $v"
    curl -fsSL "$SITE/worker/backend.tar.gz?v=$v" -o /tmp/backend.tgz || return 1
    rm -rf "$APP/backend.new" && mkdir -p "$APP/backend.new" && tar xzf /tmp/backend.tgz -C "$APP/backend.new" || return 1
    rm -rf "$APP/backend" && mv "$APP/backend.new" "$APP/backend" && echo "$v" > "$APP/version.txt"
    return 0
  fi
  return 2
}

setup() {
  command -v ffmpeg >/dev/null || { apt-get update -qq && apt-get install -y -qq ffmpeg git curl >/dev/null; }
  command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
  [ -x $WORK/venv/bin/python ] || uv venv --python 3.11 $WORK/venv
  if [ "$(cat $WORK/venv/.josef-deps 2>/dev/null)" != "$(sha1sum < "$APP/backend/requirements.txt")" ]; then
    echo "[worker] installing python packages"
    uv pip install --python $WORK/venv/bin/python -r "$APP/backend/requirements.txt" || return 1
    sha1sum < "$APP/backend/requirements.txt" > $WORK/venv/.josef-deps
  fi
}

# LOCAL=1 runs whatever is already in $APP/backend and never downloads.
[ "${LOCAL:-0}" = 1 ] && fetch() { return 2; }
until fetch || [ -d "$APP/backend" ]; do echo "[worker] waiting for $SITE/worker"; sleep 15; done
until setup; do echo "[worker] setup failed, retrying in 30s"; sleep 30; done

while true; do
  cd "$APP/backend"
  echo "[worker] starting API ($(cat "$APP/version.txt"))"
  $WORK/venv/bin/python -m uvicorn server:app --host 0.0.0.0 --port 8000 &
  PID=$!
  while kill -0 $PID 2>/dev/null; do
    sleep 30
    if fetch; then
      echo "[worker] new version, restarting"
      setup
      kill $PID; wait $PID 2>/dev/null
    fi
  done
  sleep 3
done
