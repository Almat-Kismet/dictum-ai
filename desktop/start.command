#!/bin/zsh
# Run from any working directory, independently of an activated backend environment.
set -eu
APP_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
if [[ ! -x "$APP_DIR/.venv/bin/python" ]]; then
    print 'Сначала установите приложение по инструкции desktop/README.md.'
    exit 1
fi
# Hidden flags on generated files can prevent Python .pth and Qt plugin discovery.
/usr/bin/chflags -R nohidden "$APP_DIR/.venv"
export PYTHONPATH="$APP_DIR/src"
exec "$APP_DIR/.venv/bin/python" -m dictum_agent
