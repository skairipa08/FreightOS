CREATE SCHEMA IF NOT EXISTS kratos;

CREATE TABLE IF NOT EXISTS kratos.observation (
    lead_key text NOT NULL,
    source text NOT NULL,
    publisher text NOT NULL,
    source_url text NOT NULL,
    terms_url text NOT NULL,
    name text NOT NULL,
    segment text NOT NULL,
    country text NOT NULL,
    updated_on date NOT NULL,
    activity text NOT NULL,
    website text NOT NULL,
    department text NOT NULL,
    consent_ref text NOT NULL,
    notice_version text NOT NULL,
    consent_at timestamptz,
    first_seen timestamptz NOT NULL DEFAULT now(),
    last_seen timestamptz NOT NULL DEFAULT now(),
    payload_changed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (lead_key, source)
);

CREATE TABLE IF NOT EXISTS kratos.suppression (
    lead_key text PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kratos.crawl_state (
    scope text PRIMARY KEY,
    page integer NOT NULL CHECK (page >= 1)
);

CREATE TABLE IF NOT EXISTS kratos.cooldown (
    host text PRIMARY KEY,
    until_at timestamptz NOT NULL
);

CREATE OR REPLACE VIEW kratos.prospect AS
SELECT base.*, evidence.source_count, evidence.sources, evidence.latest_source_seen,
       coalesce(evidence.company_website, '') AS verified_website
FROM kratos.observation AS base
CROSS JOIN LATERAL (
    SELECT count(*)::integer AS source_count,
           jsonb_agg(jsonb_build_object(
               'publisher', publisher, 'url', source_url, 'terms', terms_url,
               'updated_on', updated_on, 'observed_at', last_seen
           ) ORDER BY source) AS sources,
           max(last_seen) AS latest_source_seen,
           min(website) FILTER (WHERE website <> '') AS company_website
    FROM kratos.observation AS evidence
    WHERE evidence.lead_key = base.lead_key
      AND evidence.last_seen >= now() - interval '90 days'
) AS evidence
WHERE base.source IN ('fr-registry', 'first-party-consent')
  AND base.last_seen >= now() - interval '90 days'
  AND (base.consent_at IS NULL OR base.consent_at >= now() - interval '90 days')
  AND NOT EXISTS (SELECT 1 FROM kratos.suppression WHERE lead_key = base.lead_key);

CREATE OR REPLACE VIEW kratos.dashboard AS
SELECT CASE WHEN segment = 'driver' THEN '' ELSE lead_key END AS lead_key,
       name, segment, country, source, publisher, source_url, terms_url, updated_on,
       activity, department, last_seen, source_count, sources, verified_website
FROM kratos.prospect;
