"""Kratos için yalıtılmış, yalnız loopback üzerinden erişilen yerel veritabanı."""

import argparse
import csv
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import time

import psycopg
from psycopg import ClientCursor

from kratos import db


def ensure_panel_role(connection, password: str) -> None:
    if connection.execute("SELECT 1 FROM pg_roles WHERE rolname = 'kratos_panel'").fetchone():
        return
    # PostgreSQL utility statements require client-side parameter binding.
    with ClientCursor(connection) as cursor:
        cursor.execute("CREATE ROLE kratos_panel LOGIN PASSWORD %s", (password,))


ROOT = Path(__file__).resolve().parent
LOCAL = ROOT / ".local"
CONFIG = LOCAL / "database.json"
CONTAINER = "kratos-leads-db"
PORT = 55492


def docker(*args, env=None, check=True):
    return subprocess.run(
        ("docker", *args), env=env, check=check, capture_output=True, text=True,
    )


def environment(config):
    return os.environ | {
        "KRATOS_DSN": f"postgresql://kratos:{config['owner']}@127.0.0.1:{PORT}/kratos",
        "KRATOS_READ_DSN": f"postgresql://kratos_panel:{config['reader']}@127.0.0.1:{PORT}/kratos",
    }


def setup(image):
    if not re.fullmatch(r"[a-z0-9][a-z0-9./_-]*(?::[a-zA-Z0-9._-]+)?", image):
        raise ValueError("Geçerli bir PostgreSQL imaj etiketi gerekli.")
    LOCAL.mkdir(exist_ok=True, mode=0o700)
    if not CONFIG.exists():
        config = {key: secrets.token_hex(24) for key in ("owner", "reader")}
        with CONFIG.open("x", encoding="utf-8") as handle:
            json.dump(config, handle)
        CONFIG.chmod(0o600)
    config = json.loads(CONFIG.read_text(encoding="utf-8"))
    existing = docker("inspect", "--format", '{{index .Config.Labels "kratos.local"}}', CONTAINER, check=False)
    if existing.returncode:
        docker(
            "run", "-d", "--name", CONTAINER, "--label", "kratos.local=1",
            "-p", f"127.0.0.1:{PORT}:5432", "-v", "kratos-leads-pg17:/var/lib/postgresql/data",
            "-e", "POSTGRES_USER=kratos", "-e", "POSTGRES_DB=kratos", "-e", "POSTGRES_PASSWORD",
            image, env=os.environ | {"POSTGRES_PASSWORD": config["owner"]},
        )
    elif existing.stdout.strip() == "1":
        docker("start", CONTAINER)
    else:
        raise ValueError("Kratos konteyner adı başka bir yerel servis tarafından kullanılıyor.")
    os.environ.update(environment(config))
    for _ in range(40):
        try:
            with db.connect() as connection:
                connection.execute("SELECT 1")
            break
        except psycopg.OperationalError:
            time.sleep(0.5)
    else:
        raise ValueError("Yalıtılmış PostgreSQL bağlantısı kurulamadı.")
    db.initialize()
    archive_legacy_exports()
    with db.writer() as connection:
        ensure_panel_role(connection, config["reader"])
        connection.execute("REVOKE CREATE ON SCHEMA public FROM PUBLIC")
        connection.execute("GRANT USAGE ON SCHEMA kratos TO kratos_panel")
        connection.execute("REVOKE SELECT ON kratos.prospect FROM kratos_panel")
        connection.execute("GRANT SELECT ON kratos.dashboard TO kratos_panel")
    print(f"Kratos PostgreSQL hazır (127.0.0.1:{PORT}).")


def archive_legacy_exports():
    from openpyxl import load_workbook

    exports = LOCAL / "exports"
    archive = LOCAL / "archive" / "kratos-legacy"
    for extension in ("csv", "xlsx"):
        path = exports / f"kratos-prospects.{extension}"
        if not path.is_file():
            continue
        if extension == "csv":
            with path.open(encoding="utf-8-sig", newline="") as stream:
                columns = next(csv.reader(stream), [])
        else:
            workbook = load_workbook(path, read_only=True)
            try:
                columns = next(workbook.active.values, ())
            finally:
                workbook.close()
        if "Departman" in columns:
            archive.mkdir(parents=True, exist_ok=True, mode=0o700)
            target = archive / path.name
            if target.exists():
                raise ValueError("Mevcut yerel arşivin üzerine yazılamaz.")
            path.rename(target)


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("setup").add_argument("--image", default="postgres:17")
    commands.add_parser("kratos").add_argument("args", nargs=argparse.REMAINDER)
    commands.add_parser("dashboard")
    args = parser.parse_args()
    if args.action == "setup":
        setup(args.image)
        return 0
    env = environment(json.loads(CONFIG.read_text(encoding="utf-8")))
    if args.action == "kratos":
        from kratos.__main__ import main as run_kratos

        os.environ.update(env)
        return run_kratos(args.args)
    return subprocess.run(
        (sys.executable, "-m", "streamlit", "run", "dashboard.py"), env=env, cwd=ROOT,
    ).returncode


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, psycopg.Error, subprocess.CalledProcessError) as exc:
        public = str(exc) if type(exc) is ValueError else type(exc).__name__
        raise SystemExit(f"Yerel Kratos başlatılamadı. {public}") from None
