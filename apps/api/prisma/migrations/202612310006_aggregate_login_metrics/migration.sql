-- Expose only fixed aggregates to the API. Raw AuditLog remains restricted.
CREATE FUNCTION public.sec95_maubymonth(text[], date, date, text) RETURNS TABLE (month text, mau int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
        SELECT
          to_char(date_trunc('month', l."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
          count(DISTINCT l."actorId")::int AS mau
        FROM "AuditLog" l
        WHERE l.action::text = 'LOGIN_SUCCEEDED'
          AND l."actorId" IS NOT NULL
          AND NOT (l."actorId"::text = ANY($1::text[]))
          AND l."createdAt" >= $2::date
          AND l."createdAt" < ($3::date + 1)
          AND (
            $4 = 'ALL'
            OR EXISTS (
              SELECT 1 FROM "OrganizationMembership" sm
              JOIN "Organization" so ON so.id = sm."organizationId"
              WHERE sm."userId" = l."actorId"
                AND (
                  ($4 = 'MULTI_ACTIVITY' AND cardinality(so.activities) > 1)
                  OR ($4 <> 'MULTI_ACTIVITY' AND $4 = ANY(so.activities::text[]))
                )
            )
          )
        GROUP BY 1
        ORDER BY 1;
$$;
REVOKE ALL ON FUNCTION public.sec95_maubymonth(text[], date, date, text) FROM PUBLIC;

CREATE FUNCTION public.sec95_newvsreturningbymonth(text[], date, date, text) RETURNS TABLE (month text, new_users int, returning_users int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
        SELECT
          to_char(date_trunc('month', l."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
          count(DISTINCT l."actorId") FILTER (
            WHERE date_trunc('month', u."createdAt" AT TIME ZONE 'UTC') = date_trunc('month', l."createdAt" AT TIME ZONE 'UTC')
          )::int AS new_users,
          count(DISTINCT l."actorId") FILTER (
            WHERE date_trunc('month', u."createdAt" AT TIME ZONE 'UTC') < date_trunc('month', l."createdAt" AT TIME ZONE 'UTC')
          )::int AS returning_users
        FROM "AuditLog" l
        JOIN "User" u ON u.id = l."actorId"
        WHERE l.action::text = 'LOGIN_SUCCEEDED'
          AND l."actorId" IS NOT NULL
          AND NOT (l."actorId"::text = ANY($1::text[]))
          AND l."createdAt" >= $2::date
          AND l."createdAt" < ($3::date + 1)
          AND (
            $4 = 'ALL'
            OR EXISTS (
              SELECT 1 FROM "OrganizationMembership" sm
              JOIN "Organization" so ON so.id = sm."organizationId"
              WHERE sm."userId" = l."actorId"
                AND (
                  ($4 = 'MULTI_ACTIVITY' AND cardinality(so.activities) > 1)
                  OR ($4 <> 'MULTI_ACTIVITY' AND $4 = ANY(so.activities::text[]))
                )
            )
          )
        GROUP BY 1
        ORDER BY 1;
$$;
REVOKE ALL ON FUNCTION public.sec95_newvsreturningbymonth(text[], date, date, text) FROM PUBLIC;

CREATE FUNCTION public.sec95_cohortrows(text[], date, date, text) RETURNS TABLE (cohort_month text, cohort_size int, month_offset int, active_users int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
        WITH cohorts AS (
          SELECT
            u.id AS user_id,
            to_char(date_trunc('month', u."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM') AS cohort_month,
            date_trunc('month', u."createdAt" AT TIME ZONE 'UTC') AS cohort_ts
          FROM "User" u
          WHERE NOT (u.id::text = ANY($1::text[]))
            AND u."createdAt" >= $2::date
            AND u."createdAt" < ($3::date + 1)
            AND (
              $4 = 'ALL'
              OR EXISTS (
                SELECT 1 FROM "OrganizationMembership" sm
                JOIN "Organization" so ON so.id = sm."organizationId"
                WHERE sm."userId" = u.id
                  AND (
                    ($4 = 'MULTI_ACTIVITY' AND cardinality(so.activities) > 1)
                    OR ($4 <> 'MULTI_ACTIVITY' AND $4 = ANY(so.activities::text[]))
                  )
              )
            )
        ),
        logins AS (
          SELECT
            c.cohort_month,
            c.user_id,
            (
              (EXTRACT(YEAR FROM date_trunc('month', l."createdAt" AT TIME ZONE 'UTC'))::int - EXTRACT(YEAR FROM c.cohort_ts)::int) * 12
              + (EXTRACT(MONTH FROM date_trunc('month', l."createdAt" AT TIME ZONE 'UTC'))::int - EXTRACT(MONTH FROM c.cohort_ts)::int)
            ) AS month_offset
          FROM cohorts c
          JOIN "AuditLog" l ON l."actorId" = c.user_id
          WHERE l.action::text = 'LOGIN_SUCCEEDED'
            AND l."createdAt" >= c.cohort_ts
            AND l."createdAt" < ($3::date + 1)
        ),
        sizes AS (
          SELECT cohort_month, count(*)::int AS cohort_size
          FROM cohorts
          GROUP BY cohort_month
        )
        SELECT
          s.cohort_month,
          s.cohort_size,
          lg.month_offset,
          count(DISTINCT lg.user_id)::int AS active_users
        FROM sizes s
        LEFT JOIN logins lg ON lg.cohort_month = s.cohort_month AND lg.month_offset BETWEEN 0 AND 11
        GROUP BY s.cohort_month, s.cohort_size, lg.month_offset
        ORDER BY s.cohort_month, lg.month_offset;
$$;
REVOKE ALL ON FUNCTION public.sec95_cohortrows(text[], date, date, text) FROM PUBLIC;

CREATE FUNCTION public.sec95_activeloginstats(timestamptz, timestamptz, timestamptz, text[], text) RETURNS TABLE (mau_30d int, wau_7d int, mau_prev_30d int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
        SELECT
          count(DISTINCT l."actorId") FILTER (WHERE l."createdAt" >= $1)::int AS mau_30d,
          count(DISTINCT l."actorId") FILTER (WHERE l."createdAt" >= $2)::int AS wau_7d,
          count(DISTINCT l."actorId") FILTER (
            WHERE l."createdAt" >= $3
              AND l."createdAt" < $1
          )::int AS mau_prev_30d
        FROM "AuditLog" l
        WHERE l.action::text = 'LOGIN_SUCCEEDED'
          AND l."actorId" IS NOT NULL
          AND NOT (l."actorId"::text = ANY($4::text[]))
          AND (
            $5 = 'ALL'
            OR EXISTS (
              SELECT 1 FROM "OrganizationMembership" sm
              JOIN "Organization" so ON so.id = sm."organizationId"
              WHERE sm."userId" = l."actorId"
                AND (
                  ($5 = 'MULTI_ACTIVITY' AND cardinality(so.activities) > 1)
                  OR ($5 <> 'MULTI_ACTIVITY' AND $5 = ANY(so.activities::text[]))
                )
            )
          );
$$;
REVOKE ALL ON FUNCTION public.sec95_activeloginstats(timestamptz, timestamptz, timestamptz, text[], text) FROM PUBLIC;
