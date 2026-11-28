"""Disposable, loopback-only demo. This file is never imported by production."""

import argparse
import importlib.util
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time
from urllib.request import urlopen
import venv
import webbrowser

FRONTEND = Path(__file__).resolve().parent
ROOT = FRONTEND.parent
EMAIL = "doctor@example.com"
PASSWORD = "Doctor123!"
DEMO_PACKAGES = [
    "fastapi",
    "uvicorn",
    "sqlalchemy",
    "aiosqlite",
    "passlib[bcrypt]",
    "bcrypt>=4,<5",
    "python-jose[cryptography]",
    "python-dotenv",
    "pydantic[email]",
    "python-multipart",
]
MODULES = [
    "fastapi",
    "uvicorn",
    "sqlalchemy",
    "aiosqlite",
    "passlib",
    "jose",
    "dotenv",
    "email_validator",
    "python_multipart",
]


def serve(port: int, origin: str) -> None:
    # Disable .env loading before importing any project module. No production config
    # or main.py (which initializes external API clients) participates in this demo.
    import dotenv

    dotenv.load_dotenv = lambda *args, **kwargs: False
    os.environ.update(
        {
            "DATABASE_URL": "sqlite+aiosqlite:///:memory:",
            "JWT_SECRET": secrets.token_urlsafe(48),
            "COOKIE_DOMAIN": "",
            "COOKIE_SECURE": "false",
            "FRONTEND_URL": origin,
            "CORS_ORIGINS": origin,
            "SMTP_SERVER": "",
            "SMTP_USER": "",
            "SMTP_PASSWORD": "",
            "SMTP_PORT": "587",
            "TOS_VERSION": "1.0",
            "PRIVACY_POLICY_VERSION": "1.0",
        }
    )
    sys.path.insert(0, str(ROOT))
    from contextlib import asynccontextmanager

    import uvicorn
    from fastapi import FastAPI

    import auth
    from database import AsyncSessionLocal, AuthCode, Base, User, engine

    AuthCode.__table__.dialect_options["sqlite"]["autoincrement"] = True

    async def print_code(email: str, code: str) -> None:
        print(
            f"\n{'=' * 48}\n  КОД ВХОДА для {email}:  {code}\n  Действует 5 минут. Введите его на сайте.\n{'=' * 48}\n",
            flush=True,
        )

    auth.send_2fa_email = print_code

    @asynccontextmanager
    async def lifespan(app):
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with AsyncSessionLocal() as db:
            db.add(
                User(
                    email=EMAIL,
                    full_name="Тестовый врач",
                    hashed_password=auth.get_password_hash(PASSWORD),
                    is_temporary_password=True,
                )
            )
            await db.commit()
        yield
        await engine.dispose()

    app = FastAPI(lifespan=lifespan)
    app.include_router(auth.auth_router)

    @app.get("/health")
    async def health():
        return {"demo": True}

    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_ready(url: str, processes: list) -> None:
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if any(process.poll() is not None for process in processes):
            raise RuntimeError("Один из серверов завершился. Причина указана выше.")
        try:
            with urlopen(url, timeout=1) as response:
                if response.status == 200:
                    return
        except OSError:
            time.sleep(0.2)
    raise RuntimeError("Сервер не успел запуститься. Попробуйте ещё раз.")


def launch() -> None:
    print("\nDICTUM AI — ЛОКАЛЬНАЯ ДЕМОНСТРАЦИЯ\n", flush=True)
    if not all(importlib.util.find_spec(module) for module in MODULES):
        demo_python = FRONTEND / ".local-venv/bin/python"
        if Path(sys.executable).absolute() != demo_python.absolute():
            print(
                "Подготавливаем Python. При первом запуске нужен интернет…", flush=True
            )
            venv.create(FRONTEND / ".local-venv", with_pip=True)
            subprocess.run(
                [str(demo_python), "-m", "pip", "install", *DEMO_PACKAGES], check=True
            )
            os.execv(
                str(demo_python), [str(demo_python), str(Path(__file__).resolve())]
            )
        raise RuntimeError("Не удалось установить зависимости Python")

    # Prefer a normal Node installation; Codex's bundled runtime is a fallback on
    # machines where Node has not been installed separately.
    node = shutil.which("node")
    bundled = (
        Path.home()
        / ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
    )
    if bundled.exists() and (not node or "/Applications/" in node):
        node = str(bundled)
    if not node:
        raise RuntimeError(
            "Не найден Node.js. Установите LTS с https://nodejs.org и запустите файл снова."
        )
    major = int(
        subprocess.check_output(
            [node, "-p", "process.versions.node.split('.')[0]"], text=True
        ).strip()
    )
    if major < 22:
        raise RuntimeError(
            "Нужен Node.js 22.12+ или 24+. Установите LTS с https://nodejs.org"
        )
    env = os.environ.copy()
    env["PATH"] = str(Path(node).parent) + os.pathsep + env.get("PATH", "")
    if not (FRONTEND / "node_modules/vite/bin/vite.js").exists():
        print("Загружаем интерфейс. Это нужно только при первом запуске…", flush=True)
        npm = shutil.which("npm", path=env["PATH"])
        pnpm = shutil.which("pnpm", path=env["PATH"])
        if pnpm:
            command = [pnpm, "install", "--frozen-lockfile"]
        elif npm:
            command = [npm, "install", "--package-lock=false"]
        else:
            raise RuntimeError(
                "Не найден npm/pnpm. Установите Node.js LTS с https://nodejs.org"
            )
        subprocess.run(command, cwd=FRONTEND, env=env, check=True)

    api_port, web_port = free_port(), free_port()
    while web_port == api_port:
        web_port = free_port()
    origin = f"http://127.0.0.1:{web_port}"
    env.update(
        {
            "API_PROXY_TARGET": f"http://127.0.0.1:{api_port}",
            "VITE_API_URL": "/api",
            "VITE_TERMS_URL": "",
            "VITE_PRIVACY_URL": "",
        }
    )
    processes = []

    def stop(signum, frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, stop)
    try:
        processes.append(
            subprocess.Popen(
                [
                    sys.executable,
                    str(Path(__file__).resolve()),
                    "--serve",
                    str(api_port),
                    "--origin",
                    origin,
                ],
                env=env,
            )
        )
        wait_ready(f"http://127.0.0.1:{api_port}/health", processes)
        processes.append(
            subprocess.Popen(
                [
                    node,
                    "node_modules/vite/bin/vite.js",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    str(web_port),
                    "--strictPort",
                ],
                cwd=FRONTEND,
                env=env,
            )
        )
        wait_ready(origin, processes)
        print(
            f"\nСайт: {origin}\nEmail: {EMAIL}\nПароль: {PASSWORD}\n\nПосле нажатия «Войти» код появится В ЭТОМ ОКНЕ.\nЗатем задайте собственный новый пароль.\n\nОставьте окно открытым. Для остановки нажмите Ctrl+C.\nПри следующем запуске всё начнётся заново.\n",
            flush=True,
        )
        webbrowser.open(origin)
        while all(process.poll() is None for process in processes):
            time.sleep(0.5)
        raise RuntimeError("Сервер остановился")
    finally:
        for process in reversed(processes):
            if process.poll() is None:
                process.terminate()
        for process in processes:
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serve", type=int)
    parser.add_argument("--origin", default="http://127.0.0.1:5173")
    args = parser.parse_args()
    try:
        if args.serve:
            serve(args.serve, args.origin)
        else:
            launch()
    except KeyboardInterrupt:
        print("\nДемонстрация остановлена. Тестовые данные удалены.")
    except (RuntimeError, subprocess.CalledProcessError) as error:
        print(f"\nОшибка: {error}", file=sys.stderr)
        sys.exit(1)
