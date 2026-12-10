"""AppKit window policy. Imported only when running the native Cocoa backend."""

import ctypes
import logging

from PyQt6.QtCore import QObject, QTimer
from PyQt6.QtWidgets import QWidget

logger = logging.getLogger(__name__)


class MacWindowPolicy(QObject):
    """Keep a regular Dock-restorable NSWindow floating without activating it."""

    def __init__(self, window: QWidget) -> None:
        super().__init__(window)
        self._window = window
        self._stopped = False
        self._objc = ctypes.CDLL("/usr/lib/libobjc.A.dylib")
        self._objc.sel_registerName.argtypes = [ctypes.c_char_p]
        self._objc.sel_registerName.restype = ctypes.c_void_p
        self._get_pointer = ctypes.CFUNCTYPE(ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p)(
            ("objc_msgSend", self._objc)
        )
        self._get_integer = ctypes.CFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.c_void_p)(
            ("objc_msgSend", self._objc)
        )
        self._set_integer = ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_long)(
            ("objc_msgSend", self._objc)
        )
        self._set_bool = ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_bool)(
            ("objc_msgSend", self._objc)
        )
        # Defer until AppKit has finished processing show / activation changes.
        # This is a one-shot response to an event, never a focus/raising loop.
        self._timer = QTimer(self)
        self._timer.setSingleShot(True)
        self._timer.timeout.connect(self._apply)

    def schedule(self, *_: object) -> None:
        if not self._stopped:
            self._timer.start(0)

    def stop(self) -> None:
        self._stopped = True
        self._timer.stop()

    def _selector(self, name: bytes) -> int:
        return self._objc.sel_registerName(name)

    def _apply(self) -> None:
        if self._stopped or not self._window.isVisible() or self._window.isMinimized():
            return
        try:
            # On Cocoa QWidget.winId() is an NSView*, not an NSWindow*.
            native = self._get_pointer(int(self._window.winId()), self._selector(b"window"))
            if not native:
                logger.warning("macOS topmost policy: native window unavailable")
                return
            self._set_bool(native, self._selector(b"setHidesOnDeactivate:"), False)
            # NSModalPanelWindowLevel = 8, the same level Qt assigns StayOnTop.
            self._set_integer(native, self._selector(b"setLevel:"), 8)
            behavior = self._get_integer(native, self._selector(b"collectionBehavior"))
            # Join all Spaces and accompany fullscreen apps, without becoming fullscreen.
            behavior = (behavior & ~(1 << 7)) | 1 | (1 << 8)
            self._set_integer(native, self._selector(b"setCollectionBehavior:"), behavior)
            level = self._get_integer(native, self._selector(b"level"))
            if level != 8:
                logger.warning("macOS rejected floating window level: %s", level)
            else:
                logger.info("macOS floating window policy applied; native level=%s", level)
        except (OSError, RuntimeError, ctypes.ArgumentError):
            logger.exception("Could not apply macOS floating window policy")
