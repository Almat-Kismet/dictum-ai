import os
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

SMTP_SERVER = os.getenv("SMTP_SERVER")
SMTP_PORT = int(os.getenv("SMTP_PORT", 587))
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD")


def smtp_is_configured() -> bool:
    return bool(SMTP_SERVER and SMTP_USER and SMTP_PASSWORD)


def send_email_sync(to_email: str, subject: str, body: str, charset: str = "utf-8") -> None:
    """Blocking SMTP send shared by all mailers.

    Builds a plain-text MIME message and delivers it over STARTTLS.
    Callers are responsible for deciding when to send and how to handle errors.
    """
    msg = MIMEMultipart()
    msg["From"] = SMTP_USER
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.attach(MIMEText(body, "plain", charset))

    with smtplib.SMTP(SMTP_SERVER, SMTP_PORT) as server:
        server.starttls()
        server.login(SMTP_USER, SMTP_PASSWORD)
        server.send_message(msg)
