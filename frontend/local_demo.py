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

    import asyncio
    import uuid
    from datetime import datetime, timedelta
    from typing import Optional

    import uvicorn
    from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
    from sqlalchemy import select, update
    from sqlalchemy.ext.asyncio import AsyncSession

    import auth
    from database import AsyncSessionLocal, AuthCode, Base, Job, Token, User, engine, get_db
    from audit import audit_router
    from uploads import accept_upload
    from templates import templates_router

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
                    subscription_expires_at=datetime.utcnow() + timedelta(days=1),
                )
            )
            await db.commit()
        yield
        await engine.dispose()

    app = FastAPI(lifespan=lifespan)
    app.include_router(auth.auth_router)
    app.include_router(audit_router)
    app.include_router(templates_router)
    results: dict[str, str] = {}

    async def demo_worker(job_id: str, path: str, instruction: str, user_id: str) -> None:
        # Audio is discarded locally. No AI provider receives demo recordings.
        try:
            Path(path).unlink(missing_ok=True)
            for status in ("processing_validation", "processing_compression", "processing_transcription", "processing_llm", "done"):
                await asyncio.sleep(1)
                async with AsyncSessionLocal() as db:
                    result = await db.execute(
                        update(Job)
                        .where(Job.job_id == job_id, Job.status != "anonymized")
                        .values(status=status)
                    )
                    await db.commit()
                if not result.rowcount:
                    return
                if status == "done":
                    results[job_id] = "Жалобы\nДемонстрационный протокол. Распознавание аудио не выполнялось.\n\nРекомендации\nВ рабочем режиме здесь будет результат обработки консультации.\n\n* Сгенерировано ИИ. Требуется проверка врачом."
        finally:
            Path(path).unlink(missing_ok=True)

    @app.get("/auth/token")
    async def token(user: User = Depends(auth.get_current_user), db: AsyncSession = Depends(get_db)):
        value = str(uuid.uuid4())
        db.add(Token(token=value))
        await db.commit()
        return {"token": value}

    @app.post("/upload")
    async def upload(request: Request, file: UploadFile = File(...), user_instruction: str = Form(""),
                     patient_consent: bool = Form(...), x_upload_token: str = Header(...),
                     x_request_id: Optional[uuid.UUID] = Header(None),
                     user: User = Depends(auth.get_current_user), db: AsyncSession = Depends(get_db)):
        if len(user_instruction) > 15000:
            raise HTTPException(400, "Instruction too long")
        return await accept_upload(request, file, user_instruction, patient_consent,
                                   x_upload_token, x_request_id, user, db, demo_worker)

    @app.get("/jobs/history")
    async def history(user: User = Depends(auth.get_current_user), db: AsyncSession = Depends(get_db)):
        jobs = (await db.scalars(select(Job).where(Job.user_id == user.id).order_by(Job.created_at.desc()))).all()
        return [{"job_id": job.job_id, "status": job.status, "created_at": job.created_at.isoformat() + "Z",
                 "result_text": results.get(job.job_id)} for job in jobs]

    @app.get("/status/{job_id}")
    async def status(job_id: str, user: User = Depends(auth.get_current_user), db: AsyncSession = Depends(get_db)):
        job = await db.get(Job, job_id)
        if not job or job.user_id != user.id:
            raise HTTPException(404, "Job not found")
        return {"status": job.status, "result_text": results.get(job_id)}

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
            "VITE_DEMO_MODE": "true",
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
