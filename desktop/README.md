# Dictum AI Agent · 0.1.0

Независимое приложение на Python 3.11+ и PyQt6 / Qt Widgets. Основная платформа —
Windows 10/11; на macOS доступен тот же интерфейс без автоматизации других приложений.
Бэкенд, база данных, `.env`, сеть и браузер для запуска не нужны.

## Windows PowerShell

Из корня репозитория (предварительно установите Python 3.11 или новее):

```powershell
cd desktop
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -e .
.\.venv\Scripts\python.exe -m dictum_agent
```

Если установлен другой Python, замените `-3.11` на его версию, например `-3.12`.
Активация окружения не требуется, ExecutionPolicy менять не нужно.
После установки можно запускать без консоли через `.\.venv\Scripts\dictum-agent.exe`.

## macOS

Если окружение уже установлено, из корня репозитория запускайте:

```bash
zsh desktop/start.command
```

Этот запуск работает независимо от активированного окружения бэкенда и снимает
флаг скрытых файлов с desktop-окружения, который может мешать Python и Qt находить
установленные компоненты. Также можно открыть `desktop/start.command` двойным кликом.

Из корня репозитория с установленным Python 3.11+:

```bash
cd desktop
python3 --version
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -e .
.venv/bin/python -m dictum_agent
```

Проверьте версию `python3`: системный Python некоторых версий macOS старше 3.11.
При необходимости используйте явно `python3.11` или другой установленный Python 3.11+.
Дополнительная точка входа после установки: `.venv/bin/dictum-agent`.

## Поведение

- Обычное немодальное верхнеуровневое окно, поверх обычных окон, с собственным
  заголовком и скруглённым контейнером. Начальный размер 360 × 440, минимум 320 × 380.
- Перенос за свободную область заголовка, изменение размера за края, углы и ручку
  справа внизу. Сначала используются `startSystemMove()` / `startSystemResize()`;
  если операция недоступна, применяется ручная обработка мыши с тем же минимумом.
- «Свернуть» вызывает штатное сворачивание; восстановление — через панель задач / Dock.
  «Закрыть» завершает приложение. Системного трея нет.
- При каждом запуске — интро с плавным появлением текста и пульсацией знака;
  через 3 секунды однократный переход к заглушке входа. Все таймеры и анимации интро
  останавливаются при переходе или закрытии.
- Кнопка входа показывает одно встроенное сообщение. Вход, запросы и токены отсутствуют.
- Геометрия сохраняется через `QSettings`, включая закрытие в свёрнутом состоянии.
  При первом запуске — справа внизу основной рабочей области с отступом 24 логических px.
  Частично скрытая геометрия ограничивается рабочей областью, отключённый монитор
  возвращает окно на основной экран. Поддерживаются отрицательные координаты экранов.
- Размеры заданы в логических пикселях, без флагов High DPI из Qt5. См.
  [Qt 6 High DPI](https://doc.qt.io/qt-6/highdpi.html) и
  [Qt QWindow: системные операции](https://doc.qt.io/qt-6/qwindow.html#startSystemMove).

## Компоненты

```text
src/dictum_agent/
  __main__.py              # python -m dictum_agent
  app.py                   # QApplication, стиль, иконка и logging
  geometry.py              # чистая логика безопасного размещения
  ui/
    floating_window.py     # общее окно, QStackedWidget, QSettings и lifecycle
    title_bar.py           # заголовок и кнопки управления
    window_gestures.py     # системный перенос/resize и fallback, ручки resize
    intro_screen.py        # интро, QTimer и QPropertyAnimation
    auth_screen.py         # заглушка входа с единственным сообщением
    brand_mark.py          # знак QPainter и QVariantAnimation
    styles.py              # QSS, палитра и UI-константы
tests/test_geometry.py     # содержательные тесты размещения без Qt GUI
```

Все действия UI выполняются в GUI-потоке; блокирующих операций нет.
Для будущих запросов и сканирования МИС следует добавить workers / QThread;
сейчас такие компоненты и платформенные зависимости не создаются.

## Настройки и диагностика

QSettings: организация `DictumAI`, приложение `Dictum AI Agent`, ключ
`window/normalRect-v1`. На Windows — `HKCU\Software\DictumAI\Dictum AI Agent`,
на macOS — стандартное хранилище Preferences Qt. Удаление ключа геометрии
сбрасывает размещение. Состояние входа не сохраняется.

Логи выводятся в stderr при запуске модулем и в `agent.log` в
`QStandardPaths.AppLocalDataLocation` (путь зависит от ОС), с ротацией 500 KB × 3 файла.
Если каталог недоступен, приложение продолжает работу с выводом в stderr.
Лог содержит версии Python/Qt, переход экрана, выбор fallback и ошибки записи настроек.

## Проверка

Чистые тесты размещения, из `desktop/` после установки:

```powershell
# Windows
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

```bash
# macOS
.venv/bin/python -m unittest discover -s tests -v
```

Результаты фактической проверки и платформенные ограничения: [VALIDATION.md](VALIDATION.md).
