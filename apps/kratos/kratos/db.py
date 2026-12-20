from contextlib import contextmanager
from dataclasses import asdict
from datetime import timedelta
import os
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

from .model import Lead, SCORE_VERSION, SUPPRESSION_KEY, score_lead


def connect(*, readonly: bool = False):
    name = "KRATOS_READ_DSN" if readonly else "KRATOS_DSN"
    dsn = os.environ.get(name)
    if not dsn:
        raise ValueError(f"{name} ortam değişkeni gerekli.")
    connection = psycopg.connect(dsn, connect_timeout=5, row_factory=dict_row)
    connection.read_only = readonly
    return connection


@contextmanager
def writer():
    with connect() as db:
        lock = db.execute("SELECT pg_try_advisory_lock(311902, 1) AS acquired").fetchone()
        if not lock["acquired"]:
            raise ValueError("Başka bir Kratos yazma işlemi sürüyor.")
        db.commit()
        yield db


def initialize():
    with writer() as db:
        db.execute(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))


def put(db, lead: Lead) -> bool:
    if db.execute(
        "SELECT 1 FROM kratos.suppression WHERE lead_key = %s", (lead.key,)
    ).fetchone():
        return False
    if lead.source not in ("fr-registry", "first-party-consent") and not db.execute(
        "SELECT 1 FROM kratos.prospect WHERE lead_key = %s AND source = 'fr-registry'", (lead.key,)
    ).fetchone():
        return False
    result = db.execute(
        """
        INSERT INTO kratos.observation AS prior (
            lead_key, source, publisher, source_url, terms_url, name, segment, country,
            updated_on, activity, website, department, consent_ref, notice_version, consent_at
        ) VALUES (
            %(key)s, %(source)s, %(publisher)s, %(source_url)s, %(terms_url)s,
            %(name)s, %(segment)s, %(country)s, %(updated_on)s, %(activity)s, %(website)s,
            %(department)s, %(consent_ref)s, %(notice_version)s, %(consent_at)s
        )
        ON CONFLICT (lead_key, source) DO UPDATE SET
            publisher=excluded.publisher, source_url=excluded.source_url,
            terms_url=excluded.terms_url, name=excluded.name, segment=excluded.segment,
            country=excluded.country, updated_on=excluded.updated_on, activity=excluded.activity,
            website=excluded.website, department=excluded.department, consent_ref=excluded.consent_ref,
            notice_version=excluded.notice_version, consent_at=excluded.consent_at, last_seen=now(),
            payload_changed_at=CASE WHEN (
                prior.publisher, prior.source_url, prior.terms_url, prior.name, prior.segment,
                prior.country, prior.updated_on, prior.activity, prior.website, prior.department,
                prior.consent_ref, prior.notice_version, prior.consent_at
            ) IS DISTINCT FROM (
                excluded.publisher, excluded.source_url, excluded.terms_url, excluded.name, excluded.segment,
                excluded.country, excluded.updated_on, excluded.activity, excluded.website,
                excluded.department, excluded.consent_ref, excluded.notice_version, excluded.consent_at
            ) THEN now() ELSE prior.payload_changed_at END
        WHERE prior.updated_on <= excluded.updated_on
          AND (prior.consent_at IS NULL OR prior.consent_at <= excluded.consent_at)
        RETURNING 1
        """,
        asdict(lead),
    )
    return result.fetchone() is not None


def exclude(db, key: str, *, permanent: bool):
    if not SUPPRESSION_KEY.fullmatch(key):
        raise ValueError("Geçersiz kayıt kimliği.")
    if permanent:
        db.execute(
            "INSERT INTO kratos.suppression (lead_key) VALUES (%s) ON CONFLICT DO NOTHING", (key,)
        )
    db.execute("DELETE FROM kratos.observation WHERE lead_key = %s", (key,))


def registry_counts(db) -> dict[str, int]:
    return {
        row["segment"]: row["count"]
        for row in db.execute("""
            SELECT segment, count(*) AS count FROM kratos.prospect
            WHERE source = 'fr-registry' GROUP BY segment
        """)
    }


def next_page(db, scope: str) -> int:
    row = db.execute("SELECT page FROM kratos.crawl_state WHERE scope = %s", (scope,)).fetchone()
    return row["page"] if row else 1


def save_page(db, scope: str, page: int):
    db.execute("""
        INSERT INTO kratos.crawl_state (scope, page) VALUES (%s, %s)
        ON CONFLICT (scope) DO UPDATE SET page = excluded.page
    """, (scope, page))


def remaining_cooldown(db, host: str) -> int:
    row = db.execute("""
        SELECT ceil(extract(epoch FROM until_at - now()))::integer AS seconds
        FROM kratos.cooldown WHERE host = %s
    """, (host,)).fetchone()
    return max(row["seconds"], 0) if row else 0


def cool_down(db, host: str, seconds: int):
    db.execute("""
        INSERT INTO kratos.cooldown (host, until_at) VALUES (%s, now() + %s)
        ON CONFLICT (host) DO UPDATE SET until_at = greatest(kratos.cooldown.until_at, excluded.until_at)
    """, (host, timedelta(seconds=seconds)))
    db.commit()


def purge(db) -> int:
    return db.execute("""
        DELETE FROM kratos.observation
        WHERE last_seen < now() - interval '90 days'
           OR consent_at < now() - interval '90 days'
    """).rowcount


def read_rows():
    with connect(readonly=True) as db:
        records = db.execute("SELECT * FROM kratos.dashboard").fetchall()
    for row in records:
        row["score"], row["reasons"] = score_lead(
            row["segment"], row["source"], row["verified_website"], row["activity"],
        )
        row["score_version"] = SCORE_VERSION
    return sorted(records, key=lambda row: (-row["score"], row["name"].casefold(), row["lead_key"]))
