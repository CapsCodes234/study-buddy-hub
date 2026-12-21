# Persistent execution log

## Final validation continuation · 21 December 2026 14:13 UTC

Resumed from clean 7bbdcd6 on codex/v1-1-student-workspace. Fetched PR #6 and verified CI and Vercel green at that SHA. Main and production unchanged at b854cce. Both Postgres stacks and REST endpoints available. No reset. Scoped CLI confirmed all 17 migration pairs. No hosted mutation.

The review found a CSV round-trip issue with spreadsheet prefixes and two dim custom markers in dark mode. Added explicit per-cell protection metadata for reversible exports, adjusted the palette and expanded tests. Both TypeScript projects passed on the updated clean installation. Lint passed with 16 warnings. Updated operations, architecture and import instructions.

Check .qa/12gate-results.log, .qa/12qa.log and .qa/12pwa.log before repeating any tests. Run .qa/perf12.mjs against the local QA preview only to finish performance evidence and synthetic screenshots. Final integration requires the new candidate CI and preview, safe merge, main and production checks and the official release. The owner-only .qa/V11_HANDOVER.md and subsequent dated entries carry the final disposition.

Always check the lowest remaining usage window. Above 20% continue with frequent checkpoints. At about 20% begin controlled shutdown and stop initiating major work. At 15% only finish checkpoints, safe targeted validation, commit and handover. Finish before 9%. At or below 9% stop all tools, commands and work immediately. If usage is unavailable, disclose it and checkpoint conservatively.

21 December 2026 · codex/v1-1-student-workspace from b854cce. Baseline and reproduction complete. No migration, deployment or user data change. Stable v1.0.0 is recoverable. No interrupted validation. Next implement and test indexed CSV mapping and independent records, followed by local PDF analysis and import review.

From 1766876 on codex/v1-1-student-workspace. Indexed CSV, canonical review, downloadable contracts, prompts, formula protection and insert planning ready. Browser UI still on its old dialog. All three sources parse with the expected counts. No database or production change. Next connect the browser PDF reader and unified review, then exercise actual persistence and retries.

f8ae845 pushed for the CSV pipeline. PDF.js reads local text with a dedicated worker and ordered page review. Structure tests caught a marks line misidentified as an outcome. Corrected it and passed 22 import tests, including multi-column, generic, numbered, scan rejection and CSV round-trip cases. Text analysis on the three private documents finds 21 IT groups, 25 Physics groups and 6 Maths groups. These are proposals, not completeness claims. No OCR, uploads, database changes or deployment. Next finish import dialog wiring and verify in production-mode Edge.

4e488f2 plus unified review UI. Real Edge read all six private source files locally. All 459 outcomes and six components persisted, survived refresh and replayed as duplicates. One marked local account removed. No hosted action. Next address navigation, subject accents and the verified multi-selection race, then rerun browser acceptance.

05ff6c0 pushed. Navigation now uses a subject picker and a short path for exactly one subject. Subject management, notes and analytics routes added. Selection refresh deferred to batch completion. Retired subject-wide overrides, kept global preference migration and stable accents. TS and 67 route/subject tests passed, lint no errors. Real two-build app upgrade and subsequent deferred/multi-tab upgrade passed in Edge. No hosted migration, production remains v1.0.0. Full validation and clean install in progress. New journey reached PDF editing and timed out locating a prefilled textarea via its label. Changed to an accessible role query and rerunning. Next inspect results and finish release checks.

## Resume here · 21 December 2026 UTC

Controlled shutdown started near 20%. Branch codex/v1-1-student-workspace, draft PR #6. Checkpoint commits 1766876, f8ae845, 4e488f2, 05ff6c0, b3096f1 and this follow-up (use git rev-parse HEAD). The corrected imports and responsive journey passed separately. v1.0.0 production is unchanged. No migration or infrastructure mutation. The Supabase connector had an OAuth refresh error, scoped CLI access succeeded. Keep QA source files private. No synthetic accounts pending.

Exact next action after checking allowance and synchronizing is to inspect .qa/11gate-results.log, compare the clean archive at b3096f1 with HEAD and rerun final checks for the planner change, including npm run typecheck and all five Edge journeys on the local QA build. Inspect the new synthetic .qa screenshots, update public screenshots and architecture/operations, finish responsive, performance, duplicate and security review and git diff against b854cce. Then check the final PR checks, Vercel project and preview SHA, run both workspace and imports specs against verified preview, merge only after all gates, verify main CI and production SHA, run hosted smoke and cleanup, check release history and publish v1.1.0 only if eligible. Use local .qa/V11_HANDOVER.md for final refs and any interrupted jobs. Do not repeat completed audits.

## Superseding checkpoint · 21 December 2026

Application commit f33a34ba944a869d2e76581817aad2024311d4dd pushed and validated. The clean checks, all five local journeys together, two PWA transitions, security and contrast review, large syllabus measurements, three real synthetic screenshots and documentation are complete. See V1_1_VALIDATION.md, V1_1_UX_AUDIT.md and V1_1_PERFORMANCE.md. Application and database remain unchanged by this documentation commit.

Resume after checking allowance, clean tree, remote head and PR #6. Verify the new head's CI and the exact preview project and commit. Run both workspace and import browser tests against that preview and confirm cleanup. Continue through protected merge, main CI, production verification, release history and publication only with sufficient allowance for safe verification. Local handover continues in .qa/V11_CONTINUATION.md. Production stays at v1.0.0.
