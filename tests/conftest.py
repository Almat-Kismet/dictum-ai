"""Shared test configuration.

The application modules read configuration (and build the SQLAlchemy engine,
Fernet cipher, and API clients) at import time, so we must provide dummy
environment variables *before* any of them are imported. Doing it here in
``conftest.py`` guarantees these are set before pytest collects the test
modules.
"""
import os

from cryptography.fernet import Fernet

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://user:pass@localhost/testdb")
os.environ.setdefault("JWT_SECRET", "unit_test_secret_key")
os.environ.setdefault("OPENAI_API_KEY", "test-openai-key")
os.environ.setdefault("GROQ_API_KEY", "test-groq-key")
os.environ.setdefault("FRONTEND_URL", "http://testserver")
os.environ.setdefault("ENCRYPTION_KEY", Fernet.generate_key().decode())
