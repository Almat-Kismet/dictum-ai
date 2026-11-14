"""All dimensions are Qt logical pixels; Qt 6 handles display scaling."""

APP_NAME = "Dictum AI Agent"
INITIAL_SIZE = (360, 440)
MINIMUM_SIZE = (320, 380)
SCREEN_MARGIN = 24
RESIZE_BORDER = 7
INTRO_DURATION_MS = 3000
ACCENT = "#227D72"

STYLE_SHEET = """
QWidget {
    color: #20332F;
    font-size: 13px;
}
QWidget#floatingWindow { background: transparent; }
QFrame#surface {
    background: #FAFCFB;
    border: 1px solid #CFDDD8;
    border-radius: 18px;
}
QWidget#titleBar { background: transparent; }
QLabel { background: transparent; border: none; }
QLabel#titleCaption { color: #63766F; font-size: 11px; font-weight: 600; }
QLabel#brandTitle { font-size: 22px; font-weight: 600; }
QLabel#introSubtitle { color: #64776F; font-size: 14px; }
QLabel#authTitle { font-size: 23px; font-weight: 600; }
QLabel#description { color: #64776F; font-size: 13px; }
QLabel#footnote { color: #6A7C74; font-size: 11px; }
QLabel#notice {
    background: #EAF3EF;
    color: #285B4F;
    border-radius: 10px;
    padding: 10px;
    font-size: 12px;
}
QToolButton {
    background: transparent;
    border: 1px solid transparent;
    border-radius: 8px;
}
QToolButton:hover { background: #EAF0ED; }
QToolButton:pressed { background: #DCE6E1; }
QToolButton:focus { border-color: #227D72; }
QToolButton#closeButton:hover { background: #F8E7E4; }
QPushButton#signIn {
    color: white;
    background: #227D72;
    border: 2px solid transparent;
    border-radius: 10px;
    padding: 11px 8px;
    font-size: 13px;
    font-weight: 600;
}
QPushButton#signIn:hover { background: #1C6D63; }
QPushButton#signIn:pressed { background: #16594F; }
QPushButton#signIn:focus { border-color: #92C8BC; }
"""
