#!/bin/bash
# Double-click in Finder, or run: ./frontend/start_local.command
cd "$(dirname "$0")" || exit 1
if [ -x ../.venv/bin/python ]; then
  PYTHON=../.venv/bin/python
elif command -v python3 >/dev/null 2>&1; then
  PYTHON=$(command -v python3)
else
  echo 'Не найден Python 3. Установите Python с https://www.python.org/downloads/macos/'
  read -r -p 'Нажмите Enter, чтобы закрыть окно…'
  exit 1
fi
"$PYTHON" local_demo.py
RESULT=$?
if [ "$RESULT" -ne 0 ]; then
  echo 'Не удалось запустить демонстрацию. Сообщение об ошибке находится выше.'
  read -r -p 'Нажмите Enter, чтобы закрыть окно…'
fi
exit "$RESULT"
