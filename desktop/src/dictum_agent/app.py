"""Application entry point. Does not import or configure the FastAPI backend."""

import logging
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path

from PyQt6.QtCore import PYQT_VERSION_STR, QT_VERSION_STR, QStandardPaths, Qt
from PyQt6.QtGui import QFontDatabase, QIcon, QPixmap
from PyQt6.QtWidgets import QApplication

from dictum_agent import __version__
from dictum_agent.ui.brand_mark import BrandMark
from dictum_agent.ui.floating_window import FloatingWindow
from dictum_agent.ui.styles import APP_NAME, STYLE_SHEET


def configure_logging() -> None:
    # Windows gui-scripts use pythonw.exe, where sys.stderr can be None.
    handlers: list[logging.Handler] = []
    if sys.stderr is not None:
        handlers.append(logging.StreamHandler(sys.stderr))
    file_error: OSError | None = None
    directory = Path(
        QStandardPaths.writableLocation(QStandardPaths.StandardLocation.AppLocalDataLocation)
    )
    try:
        directory.mkdir(parents=True, exist_ok=True)
        handlers.append(
            RotatingFileHandler(
                directory / "agent.log",
                maxBytes=500_000,
                backupCount=2,
                encoding="utf-8",
            )
        )
    except OSError as error:
        file_error = error
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        handlers=handlers or [logging.NullHandler()],
        force=True,
    )
    if file_error is not None:
        logging.getLogger(__name__).warning("File logging unavailable: %s", file_error)


def main() -> int:
    app = QApplication(sys.argv)
    app.setOrganizationName("DictumAI")
    app.setApplicationName(APP_NAME)
    app.setApplicationDisplayName(APP_NAME)
    app.setApplicationVersion(__version__)
    app.setQuitOnLastWindowClosed(True)
    app.setStyle("Fusion")
    app.setFont(QFontDatabase.systemFont(QFontDatabase.SystemFont.GeneralFont))
    app.setStyleSheet(STYLE_SHEET)
    configure_logging()
    logging.getLogger(__name__).info(
        "Starting %s %s; platform=%s; Python=%s; PyQt=%s; Qt=%s",
        APP_NAME,
        __version__,
        sys.platform,
        sys.version.split()[0],
        PYQT_VERSION_STR,
        QT_VERSION_STR,
    )
    mark = BrandMark(76)
    icon_pixmap = QPixmap(152, 152)
    icon_pixmap.setDevicePixelRatio(2)
    icon_pixmap.fill(Qt.GlobalColor.transparent)
    mark.render(icon_pixmap)
    app.setWindowIcon(QIcon(icon_pixmap))
    window = FloatingWindow()
    window.show()
    return app.exec()
