from contextlib import contextmanager
from dataclasses import asdict
from datetime import timedelta
import os
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

from .model import Lead, SCORE_VERSION, SUPPRESSION_KEY, host_of, score_lead
from .registry import priority, folded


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
        legacy = db.execute("""
            SELECT EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'kratos' AND table_name = 'observation'
                  AND column_name = 'department') AS legacy
        """).fetchone()["legacy"]
        if legacy:
            db.execute("ALTER SCHEMA kratos RENAME TO kratos_legacy_archive")
            db.execute("REVOKE ALL ON SCHEMA kratos_legacy_archive FROM PUBLIC")
            if db.execute("SELECT 1 FROM pg_roles WHERE rolname = 'kratos_panel'").fetchone():
                db.execute("REVOKE ALL ON SCHEMA kratos_legacy_archive FROM kratos_panel")
                db.execute("REVOKE ALL ON ALL TABLES IN SCHEMA kratos_legacy_archive FROM kratos_panel")
        db.execute(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))
        if legacy:
            db.execute("""
                INSERT INTO kratos.suppression (lead_key, created_at)
                SELECT lead_key, created_at FROM kratos_legacy_archive.suppression
                WHERE lead_key LIKE 'driver:%'
                ON CONFLICT DO NOTHING
            """)


def put(db, lead: Lead) -> bool:
    if db.execute(
        "SELECT 1 FROM kratos.suppression WHERE lead_key = %s", (lead.key,)
    ).fetchone():
        return False
    payload = asdict(lead) | {"website_host": host_of(lead.website)}
    if db.execute("""
        SELECT 1 FROM kratos.observation
        WHERE lead_key <> %(key)s AND (
            (phone <> '' AND phone = %(phone)s) OR (email <> '' AND email = %(email)s)
            OR (social <> '' AND social = %(social)s) OR (relay <> '' AND relay = %(relay)s)
            OR (website <> '' AND split_part(regexp_replace(lower(website), '^(https?://)?(www[.])?', ''), '/', 1)
                = %(website_host)s)
        ) LIMIT 1
    """, payload).fetchone():
        return False
    result = db.execute(
        """
        INSERT INTO kratos.observation AS prior (
            lead_key, source, publisher, source_url, terms_url, name, segment, country,
            updated_on, activity, website, city, phone, email, social, relay, reference_url,
            consent_ref, notice_version, consent_at
        ) VALUES (
            %(key)s, %(source)s, %(publisher)s, %(source_url)s, %(terms_url)s,
            %(name)s, %(segment)s, %(country)s, %(updated_on)s, %(activity)s, %(website)s,
            %(city)s, %(phone)s, %(email)s, %(social)s, %(relay)s, %(reference_url)s,
            %(consent_ref)s, %(notice_version)s, %(consent_at)s
        )
        ON CONFLICT (lead_key, source) DO UPDATE SET
            publisher=excluded.publisher, source_url=excluded.source_url,
            terms_url=excluded.terms_url, name=excluded.name, segment=excluded.segment,
            country=excluded.country, updated_on=excluded.updated_on, activity=excluded.activity,
            website=excluded.website, city=excluded.city, phone=excluded.phone, email=excluded.email,
            social=excluded.social, relay=excluded.relay, reference_url=excluded.reference_url,
            consent_ref=excluded.consent_ref,
            notice_version=excluded.notice_version, consent_at=excluded.consent_at, last_seen=now(),
            payload_changed_at=CASE WHEN (
                prior.publisher, prior.source_url, prior.terms_url, prior.name, prior.segment,
                prior.country, prior.updated_on, prior.activity, prior.website, prior.city, prior.phone,
                prior.email, prior.social, prior.relay, prior.reference_url,
                prior.consent_ref, prior.notice_version, prior.consent_at
            ) IS DISTINCT FROM (
                excluded.publisher, excluded.source_url, excluded.terms_url, excluded.name, excluded.segment,
                excluded.country, excluded.updated_on, excluded.activity, excluded.website,
                excluded.city, excluded.phone, excluded.email, excluded.social, excluded.relay,
                excluded.reference_url, excluded.consent_ref, excluded.notice_version, excluded.consent_at
            ) THEN now() ELSE prior.payload_changed_at END
        WHERE prior.updated_on <= excluded.updated_on
          AND (prior.consent_at IS NULL OR prior.consent_at <= excluded.consent_at)
        RETURNING 1
        """,
        payload,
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


def counts(db) -> dict[str, int]:
    return {
        row["segment"]: row["count"]
        for row in db.execute("""
            SELECT segment, count(*) AS count FROM kratos.prospect
            WHERE segment <> 'driver' GROUP BY segment
        """)
    }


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
    return sorted(records, key=lambda row: (
        priority(row["city"]), -row["score"], folded(row["name"]), row["lead_key"],
    ))
