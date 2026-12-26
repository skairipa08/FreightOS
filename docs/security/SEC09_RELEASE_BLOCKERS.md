# SEC-09 release blockers carried from SEC-01-FIX

Release state **NO-GO**. Verify closure before enabling deployment or attaching a release attestation.

| Blocker | Evidence and closure requirement |
|---|---|
| SEC05-06 unresolved image advisories | [Package-level advisory evidence](SEC01_IMAGE_ADVISORIES.csv) and [expiring review dispositions](../../scripts/security/image-dispositions.json). The selected Debian PostGIS scan has six Critical matches. Caddy, ClamAV, PostGIS and Valhalla also have open High matches. Upgrade or establish documented vendor and runtime applicability for each residual, verify chosen digests, rerun clean release scans, and repeat the isolated migration, backup/restore and health checks. |
| SEC05-07 artifact provenance | Upstream image inputs are digest-pinned and local final builds produced SBOMs. Published image identities, signatures or attestations, deployment-time verification and rollback evidence remain pending. Bind the reviewed source SHA, SBOM and image digest to signed provenance in SEC-09 and verify against the expected signer. |

Review-time CI dispositions preserve visibility of existing findings. The release image gate fails on the same findings.

## SEC-02 additions

For Valhalla, retain the security run's valhalla.json with build_revision, recipe scope, final Docker image_id, inventory and advisory disposition beside the CycloneDX SBOM. CI compares the actual build ID with Trivy metadata. This local configuration digest does not establish a registry manifest digest or signed provenance. Obtain and independently verify both before release. SEC05-06 and SEC05-07 remain blocking.

Keep NO-GO pending a trusted ingress and multi-replica exercise, owner-controlled MFA key injection and recovery drill, lost-factor revocation, review of password lists and time windows, and resolution of the [identity matrix](ASVS_MATRIX.md) gaps. Private immutable rules storage for hosted runners requires an approved internal distribution path.

## SEC-02-FIX release prerequisites

The local tests supersede the earlier untested status for factor replacement, proxy handling and time boundaries. Production remains NO-GO.

1. Security owner must provision a unique random 256-bit MFA key per environment from an approved secret manager. Separate reader and rotation permissions. Limit plaintext material to the runtime and keep logs, configuration dumps, CI and backups free of unprotected keys. Environment-variable injection alone is insufficient evidence of lifecycle control.
2. Before first release, implement versioned key identification and authenticated re-encryption, verify old and new reads during a controlled transition, check row counts and decryptability, test restore and rollback, and remove old-key access only after retention and recovery obligations are met. Never replace the current single key in place while enrolled seeds exist. Require incident revocation and verified re-enrollment if a key is compromised. Exercise lost-device and no-backup-code escalation with independent identity checks. There is no password-only recovery override.
3. Verify actual ingress routing, source address preservation, reserved subnet availability, isolation and proxy header replacement. Validate clock synchronization and alert on drift across all replicas and PostgreSQL. Test high availability, shard saturation and alerting before rollout. Confirm enrollment readiness and coverage of sensitive routes added by concurrent main work.
4. Assign a maintainer to review and refresh both offline datasets, their licenses, provenance and integrity pins. Verify the two replacement forms in supported browsers and accessible assistive technology. Preserve SEC05-05 through SEC05-07, image release gates, immutable rule distribution and signing prerequisites.
