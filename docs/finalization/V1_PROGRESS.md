# V1 progress

## 19 December 2026 UTC

- Fetched and compared main, confirmed the live SHA, created `codex/v1-finalization` and verified the service identities. See [baseline](V1_BASELINE_AUDIT.md).
- Protected local PostgreSQL and Storage volumes with a cold copy. Inspected the 17-migration schema, access model, app entry points and persistence paths. Started the locked install and dependency audits.
- Pushed checkpoint `59d2c4a`. Existing Supabase stack recovered, Storage verified and application schemas passed lint. Baseline pgTAP 73/73 and original Node 24 tests 178/178. A second unlinked installation under .qa/rehearsal is replaying the migrations.
- Replayed all 17 migrations in the unlinked QA stack on port 55321. After a Storage timeout, the local run with unused vector buckets disabled passed all 73 tests. Upgraded the build and test dependencies, fixed the typecheck command, added recovery and account cache boundaries, wrote the first study repositories and connected the workspace router. The refreshed suite passed 185 tests on Node 24.

## 20 December 2026 UTC

- Resumed after an interruption. Fetched both main and the finalization branch with zero divergence. The last pushed checkpoint was `59d2c4a`. The workspace changes, including the last subject mutations and summary components, survived. No merge, staged changes, Git lock or unfinished install was present. The QA containers remained healthy. The main development volumes and cold recovery copy were present.
- Next, verify the main stack restart, checkpoint the build and session changes, then finish the dashboard, syllabus, planning, reflection, papers and settings routes that still need the new workspace props. Run the real typecheck and local browser flows against the unlinked QA database. No hosted schema or release changes have been made.
