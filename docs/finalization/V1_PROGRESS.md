# V1 progress

## 19 December 2026 UTC

- Fetched and compared main, confirmed the live SHA, created `codex/v1-finalization` and verified the service identities. See [baseline](V1_BASELINE_AUDIT.md).
- Protected local PostgreSQL and Storage volumes with a cold copy. Inspected the 17-migration schema, access model, app entry points and persistence paths. Started the locked install and dependency audits.
- Pushed checkpoint `59d2c4a`. Existing Supabase stack recovered, Storage verified and application schemas passed lint. Baseline pgTAP 73/73 and original Node 24 tests 178/178. A second unlinked installation under .qa/rehearsal is replaying the migrations.
- Replayed all 17 migrations in the unlinked QA stack on port 55321. After a Storage timeout, the local run with unused vector buckets disabled passed all 73 tests. Upgraded the build and test dependencies, fixed the typecheck command, added recovery and account cache boundaries, wrote the first study repositories and connected the workspace router. The refreshed suite passed 185 tests on Node 24.

## 20 December 2026 UTC

- Resumed after an interruption. Fetched both main and the finalization branch with zero divergence. The last pushed checkpoint was `59d2c4a`. The workspace changes, including the last subject mutations and summary components, survived. No merge, staged changes, Git lock or unfinished install was present. The QA containers remained healthy. The main development volumes and cold recovery copy were present.
- Checkpointed dependencies and sessions as `a14b2fb` and `347da6f`. The full restart timed out on Studio and Storage on a memory-constrained host. The required service subset passed normal startup, see `npm run db:start`. Both local stacks passed HTTP 200 for Auth, REST and Storage, pg_isready and a 17-migration count through 20260722000017. No volume reset or health bypass. The dashboard and overview now take authenticated workspace props.
- Checkpoint `a537a2d` contains the data layer and calculations. Implemented the dashboard, syllabus and CSV review, planner, reflection, papers, profile, export, custom subject edits and archive/restore screens. The real typecheck, lint (17 warnings) and Vite build passed. First browser check reached persisted study records and then timed out opening the offline note editor during development reload. Both synthetic accounts were verified removed.
- Next, repeat the two-user workflow against the fixed local production preview on 4173, validate custom subjects, account recovery, responsive and failure paths. Finish migration, accessibility, security, PWA, release docs and end-to-end verification. No hosted schema or release changes yet.
