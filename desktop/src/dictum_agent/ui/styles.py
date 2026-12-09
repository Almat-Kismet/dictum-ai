"""All dimensions are Qt logical pixels; Qt 6 handles display scaling."""

APP_NAME = "Dictum AI Agent"
INITIAL_SIZE = (360, 440)
MINIMUM_SIZE = (320, 380)
SCREEN_MARGIN = 24
RESIZE_BORDER = 7
INTRO_DURATION_MS = 3000
ACCENT = "#227D72"
CONTROL_COLOR = "#677067"
RESIZE_GRIP_COLOR = "#9CAF9C"

STYLE_SHEET = """
QWidget {
    color: #252D2C;
    font-size: 13px;
}
QWidget#floatingWindow { background: transparent; }
QFrame#surface {
    background: #F6F5EF;
    border: 1px solid #DEDFD5;
    border-radius: 18px;
}
QWidget#titleBar { background: transparent; }
QLabel { background: transparent; border: none; }
QLabel#titleCaption { color: #536655; font-size: 11px; font-weight: 600; }
QLabel#brandTitle { font-size: 22px; font-weight: 600; }
QLabel#introSubtitle { color: #677067; font-size: 14px; }
QLabel#authTitle { font-size: 23px; font-weight: 600; }
QLabel#historyTitle { font-size: 18px; font-weight: 600; }
QLabel#consultationTime { font-size: 18px; font-weight: 600; }
QLabel#reportTitle { font-weight: 600; }
QLabel#description { color: #677067; font-size: 13px; }
QLabel#notice {
    background: #E8F0E5;
    color: #536655;
    border-radius: 10px;
    padding: 10px;
    font-size: 12px;
}
QToolButton {
    background: transparent;
    border: 1px solid transparent;
    border-radius: 8px;
}
QToolButton:hover { background: #E8ECE2; }
QToolButton:pressed { background: #DEDFD5; }
QToolButton:focus { border-color: #328660; }
QPushButton#signIn, QPushButton#insertReport {
    color: #FFFEFA;
    background: qlineargradient(x1: 0, y1: 0, x2: 1, y2: 0,
                                stop: 0 #328660, stop: 1 #318098);
    border: 2px solid transparent;
    border-radius: 10px;
    padding: 11px 8px;
    font-size: 13px;
    font-weight: 600;
}
QPushButton#signIn:hover, QPushButton#insertReport:hover {
    background: qlineargradient(x1: 0, y1: 0, x2: 1, y2: 0,
                                stop: 0 #2C7856, stop: 1 #2B7187);
}
QPushButton#signIn:pressed, QPushButton#insertReport:pressed {
    background: qlineargradient(x1: 0, y1: 0, x2: 1, y2: 0,
                                stop: 0 #256649, stop: 1 #256174);
}
QPushButton#signIn:focus, QPushButton#insertReport:focus { border-color: #9CAF9C; }
QPushButton#signIn:disabled { background: #537C72; }
QPushButton#insertReport:disabled { background: #E3E8DE; color: #677067; }
QPushButton#secondary {
    color: #276556;
    background: #E8F0E5;
    border: 1px solid transparent;
    border-radius: 8px;
    padding: 6px 10px;
}
QPushButton#secondary:hover { background: #DEDFD5; }
QPushButton#secondary:focus { border-color: #328660; }
QPushButton#secondary:disabled { color: #677067; }
QListWidget#consultationList {
    background: #FFFEFA;
    border: 1px solid #DEDFD5;
    border-radius: 10px;
    outline: none;
}
QListWidget#consultationList:focus { border-color: #328660; }
QListWidget#consultationList::item {
    border-bottom: 1px solid #E8ECE2;
    padding: 8px 10px;
}
QListWidget#consultationList::item:hover { background: #F6F5EF; }
QListWidget#consultationList::item:selected {
    color: #252D2C;
    background: #E8F0E5;
}
QTextEdit#reportPreview, QFrame#reportStatusPanel {
    background: #FFFEFA;
    border: 1px solid #DEDFD5;
    border-radius: 10px;
}
QTextEdit#reportPreview:focus { border-color: #328660; }
QCheckBox:disabled { color: #677067; }
"""
