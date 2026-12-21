# SEC-09 release blockers carried from SEC-01-FIX

Release state **NO-GO**. Verify closure before enabling deployment or attaching a release attestation.

| Blocker | Evidence and closure requirement |
|---|---|
| SEC05-06 unresolved image advisories | [Package-level advisory evidence](SEC01_IMAGE_ADVISORIES.csv) and [expiring review dispositions](../../scripts/security/image-dispositions.json). The selected Debian PostGIS scan has six Critical matches. Caddy, ClamAV, PostGIS and Valhalla also have open High matches. Upgrade or establish documented vendor and runtime applicability for each residual, verify chosen digests, rerun clean release scans, and repeat the isolated migration, backup/restore and health checks. |
| SEC05-07 artifact provenance | Upstream image inputs are digest-pinned and local final builds produced SBOMs. Published image identities, signatures or attestations, deployment-time verification and rollback evidence remain pending. Bind the reviewed source SHA, SBOM and image digest to signed provenance in SEC-09 and verify against the expected signer. |

Review-time CI dispositions preserve visibility of existing findings. The release image gate fails on the same findings.
