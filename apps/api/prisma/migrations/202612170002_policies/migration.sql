CREATE TABLE "TrustPolicy" (
  id UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"(id) ON DELETE RESTRICT,
  document TEXT NOT NULL,
  version INT NOT NULL CHECK (version > 0),
  kind TEXT NOT NULL CHECK (kind IN ('REQUIRED','NOTICE','MARKETING')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  hash TEXT NOT NULL CHECK (hash = encode(sha256(convert_to(content,'UTF8')), 'hex')),
  reaccept BOOLEAN NOT NULL,
  "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
  "authorId" UUID NOT NULL REFERENCES "User"(id),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewerId" UUID REFERENCES "User"(id),
  "reviewedAt" TIMESTAMPTZ(3),
  "reviewRef" TEXT,
  "publishedAt" TIMESTAMPTZ(3),
  "publisherId" UUID REFERENCES "User"(id),
  "archivedAt" TIMESTAMPTZ(3),
  "archivedBy" UUID REFERENCES "User"(id),
  UNIQUE ("organizationId", document, version),
  CHECK ("reviewerId" <> "authorId"),
  CHECK (("reviewedAt" IS NULL) = ("reviewerId" IS NULL) AND ("reviewedAt" IS NULL) = ("reviewRef" IS NULL)),
  CHECK (("publishedAt" IS NULL) = ("publisherId" IS NULL)),
  CHECK ("publishedAt" IS NULL OR ("reviewedAt" IS NOT NULL AND "reviewedAt" <= "publishedAt" AND "publisherId" <> "reviewerId")),
  CHECK (("archivedAt" IS NULL) = ("archivedBy" IS NULL))
);

CREATE TABLE "TrustPolicyEvent" (
  id UUID PRIMARY KEY,
  "organizationId" UUID NOT NULL REFERENCES "Organization"(id),
  "actorId" UUID NOT NULL REFERENCES "User"(id),
  "policyId" UUID NOT NULL REFERENCES "TrustPolicy"(id),
  document TEXT NOT NULL,
  version INT NOT NULL,
  hash TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('PRESENTED','NOTICE_DELIVERED','ACCEPTED','CONSENTED','REVOKED')),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sequence SERIAL UNIQUE
);
CREATE INDEX "TrustPolicyEvent_organizationId_actorId_sequence_idx"
  ON "TrustPolicyEvent" ("organizationId","actorId",sequence);

CREATE FUNCTION protect_policy_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_TABLE_NAME = 'TrustPolicyEvent' THEN
    RAISE EXCEPTION 'Policy evidence cannot be changed';
  END IF;
  IF OLD."archivedAt" IS NOT NULL OR
     (to_jsonb(OLD) - ARRAY['reviewerId','reviewedAt','reviewRef','publishedAt','publisherId','archivedAt','archivedBy'])
       IS DISTINCT FROM
     (to_jsonb(NEW) - ARRAY['reviewerId','reviewedAt','reviewRef','publishedAt','publisherId','archivedAt','archivedBy'])
     OR (OLD."reviewedAt" IS NOT NULL AND
       (OLD."reviewerId",OLD."reviewedAt",OLD."reviewRef") IS DISTINCT FROM
       (NEW."reviewerId",NEW."reviewedAt",NEW."reviewRef"))
     OR (OLD."publishedAt" IS NOT NULL AND
       (OLD."publishedAt",OLD."publisherId") IS DISTINCT FROM (NEW."publishedAt",NEW."publisherId"))
  THEN RAISE EXCEPTION 'Immutable policy version'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_policy BEFORE UPDATE OR DELETE ON "TrustPolicy"
  FOR EACH ROW EXECUTE FUNCTION protect_policy_record();
CREATE TRIGGER protect_policy_event BEFORE UPDATE OR DELETE ON "TrustPolicyEvent"
  FOR EACH ROW EXECUTE FUNCTION protect_policy_record();

CREATE FUNCTION check_policy_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "TrustPolicy" p
    WHERE p.id = NEW."policyId" AND p."organizationId" = NEW."organizationId"
      AND p.document = NEW.document AND p.version = NEW.version AND p.hash = NEW.hash
      AND p."publishedAt" IS NOT NULL
      AND ((p.kind = 'NOTICE' AND NEW.action = 'NOTICE_DELIVERED')
        OR (p.kind = 'REQUIRED' AND NEW.action IN ('PRESENTED','ACCEPTED'))
        OR (p.kind = 'MARKETING' AND NEW.action IN ('PRESENTED','CONSENTED','REVOKED')))
  ) THEN RAISE EXCEPTION 'Policy event does not match published version'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_policy_event BEFORE INSERT ON "TrustPolicyEvent"
  FOR EACH ROW EXECUTE FUNCTION check_policy_event();
