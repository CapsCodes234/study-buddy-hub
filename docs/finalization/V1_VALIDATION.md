# Validation evidence

## Baseline

- GitHub inventory, fetched Git refs, linked project deployment metadata and Supabase migration history agree with the [audit](V1_BASELINE_AUDIT.md). The Vercel connector returned 403. CLI inspection succeeded.
- Local cold restore comparison passed using read-only source volumes. The database archive occupied 78.7 MiB. Docker reported 942.8 GiB free inside its virtual filesystem. Host free space is the tighter limit.
- Hosted read-only advisors flagged six intentionally policy-free private tables, one anonymous and 29 authenticated definer grants, leaked password protection, 31 unindexed foreign keys and 30 unused indexes. Check intended grants and function bodies before interpreting these as defects.
- Baseline production npm audit reported ten issues (one critical, four high, five moderate). Remediation and retest pending.
- Original revision archived for isolated checks. npm ci installed 784 packages in 10 minutes. Full audit reported two critical, eight high, twenty moderate and one low. Baseline lint returned 17 warnings and no errors. The root typecheck passed but the actual app project failed on nine errors, including undeclared provider and icon names and outdated fixtures.
- On Node 26.13.1, the baseline had 154 passes and 24 failures in 20 files (undefined global storage and timeouts under load). Repeating the original suite on Node 24.24.0 with two workers passed all 178 tests in 90.40 seconds. The original production build passed, with an entry bundle of 368.53 kB (98.98 kB gzip), authenticated Index of 251.56 kB (64.80 kB gzip), and 44 precache entries totalling 1,238.50 KiB. Public production root HTTP 200 and expected project URL in the initial script.
- Supabase CLI 2.109.1 restored existing volumes, with the reported GoTrue and Storage version mismatch. Storage initially refused connections on 127.0.0.1 and Docker reported unhealthy while starting. The vector_store migration message was followed by a successful start. No blocked database session observed. Health checks then passed, including five consecutive probes and HTTP 200 on the Storage status endpoint. No health check bypass, reset, relink or volume deletion. This supports slow startup as the likely previous failure mode. The original failed container was unavailable for conclusive retrospective diagnosis.
- Local history showed all 17 migrations. All 73 pgTAP tests across eight files passed. Unscoped lint also examined pgTAP extension internals and flagged temporary relations and compatibility code. Lint restricted to public and private returned zero findings. Hosted CLI history matched the connector. The physical backup listing was empty, with PITR disabled. No hosted writes required for the baseline.

## Development checkpoints

- Unlinked fresh rehearsal replayed all migrations plus seed. The first storage startup ended unhealthy just after the vector database step. With storage.vector disabled the repeat startup passed normal health checks and 73/73 pgTAP tests in eight files. No feature uses vector storage. Timing remains a possible contributing factor.
- Updated lockfile install, full and runtime npm audits both zero findings. Node 24.24.0 and Vitest 4.1.12 passed 185/185 tests in 20 files in 107.12 s before the workspace screen changes. This is intermediate evidence only.
