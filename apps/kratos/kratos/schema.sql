CREATE SCHEMA IF NOT EXISTS kratos;

CREATE TABLE IF NOT EXISTS kratos.observation (
    lead_key text NOT NULL,
    source text NOT NULL,
    publisher text NOT NULL,
    source_url text NOT NULL,
    terms_url text NOT NULL,
    name text NOT NULL,
    segment text NOT NULL,
    country text NOT NULL CHECK (country = 'TR'),
    updated_on date NOT NULL,
    activity text NOT NULL,
    website text NOT NULL,
    city text NOT NULL CHECK (city <> ''),
    phone text NOT NULL CHECK (phone = '' OR phone ~ '^(\+90([234][0-9]{9}|8[05]0[0-9]{7})|444[0-9]{4})$'),
    email text NOT NULL,
    social text NOT NULL,
    relay text NOT NULL,
    reference_url text NOT NULL,
    consent_ref text NOT NULL,
    notice_version text NOT NULL,
    consent_at timestamptz,
    first_seen timestamptz NOT NULL DEFAULT now(),
    last_seen timestamptz NOT NULL DEFAULT now(),
    payload_changed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (lead_key, source),
    CHECK (
        (segment = 'driver' AND lead_key LIKE 'driver:%' AND source = 'first-party-consent'
            AND phone = '' AND email = '' AND relay <> '' AND consent_at IS NOT NULL)
        OR (segment IN ('manufacturer', 'shipper', 'exporter', 'logistics', 'fleet',
                       'cooperative', 'warehouse', 'creator')
            AND lead_key LIKE 'tr:%' AND source <> 'first-party-consent'
            AND relay = '' AND activity <> '' AND (phone <> '' OR email <> '')
            AND (segment <> 'creator' OR social <> '') AND consent_at IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS observation_phone ON kratos.observation (phone) WHERE phone <> '';
CREATE INDEX IF NOT EXISTS observation_email ON kratos.observation (email) WHERE email <> '';
CREATE INDEX IF NOT EXISTS observation_social ON kratos.observation (social) WHERE social <> '';
CREATE INDEX IF NOT EXISTS observation_relay ON kratos.observation (relay) WHERE relay <> '';

CREATE TABLE IF NOT EXISTS kratos.suppression (
    lead_key text PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kratos.pilot (
    completed boolean PRIMARY KEY CHECK (completed),
    completed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kratos.cooldown (
    host text PRIMARY KEY,
    until_at timestamptz NOT NULL
);

CREATE OR REPLACE VIEW kratos.prospect AS
SELECT base.*, evidence.source_count, evidence.sources, evidence.latest_source_seen,
       coalesce(evidence.company_website, '') AS verified_website
FROM (
    SELECT DISTINCT ON (lead_key) *
    FROM kratos.observation
    WHERE country = 'TR'
      AND last_seen >= now() - interval '90 days'
      AND updated_on >= current_date - 90
      AND (consent_at IS NULL OR consent_at >= now() - interval '90 days')
    ORDER BY lead_key, updated_on DESC, (source = 'tr-reviewed') DESC,
             ((phone <> '')::int + (email <> '')::int + (social <> '')::int + (website <> '')::int) DESC,
             source
) AS base
CROSS JOIN LATERAL (
    SELECT count(*)::integer AS source_count,
           jsonb_agg(jsonb_build_object(
               'publisher', publisher, 'url', source_url, 'terms', terms_url,
               'updated_on', updated_on, 'observed_at', last_seen, 'reference', reference_url
           ) ORDER BY source) AS sources,
           max(last_seen) AS latest_source_seen,
           min(website) FILTER (WHERE website <> '') AS company_website
    FROM kratos.observation AS evidence
    WHERE evidence.lead_key = base.lead_key
      AND evidence.last_seen >= now() - interval '90 days'
      AND evidence.updated_on >= current_date - 90
) AS evidence
WHERE NOT EXISTS (SELECT 1 FROM kratos.suppression WHERE lead_key = base.lead_key);

CREATE OR REPLACE VIEW kratos.dashboard AS
SELECT CASE WHEN segment = 'driver' THEN '' ELSE lead_key END AS lead_key,
       name, segment, country, source, publisher, source_url, terms_url, updated_on,
       activity, city, phone, email, social, relay, reference_url,
       last_seen, source_count, sources, verified_website
FROM kratos.prospect;
