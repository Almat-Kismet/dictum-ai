"""Shared environment configuration, loaded before database/auth imports."""

import os

from dotenv import load_dotenv

load_dotenv()

FRONTEND_URL = os.getenv("FRONTEND_URL", "https://app.dictum.kz").rstrip("/")
ALLOWED_ORIGINS = list(
    dict.fromkeys(
        [
            FRONTEND_URL,
            "https://dictum.kz",
            "https://www.dictum.kz",
            "https://app.dictum.kz",
            "https://dictum-ai.bubbleapps.io",
            *[
                origin.strip().rstrip("/")
                for origin in os.getenv("CORS_ORIGINS", "").split(",")
                if origin.strip()
            ],
        ]
    )
)
COOKIE_DOMAIN = os.getenv("COOKIE_DOMAIN", ".dictum.kz") or None
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "true").lower() == "true"
