# Persistent execution log

Always check the lowest remaining usage window. Above 20% continue with frequent checkpoints. At about 20% begin controlled shutdown and stop initiating major work. At 15% only finish checkpoints, safe targeted validation, commit and handover. Finish before 9%. At or below 9% stop all tools, commands and work immediately. If usage is unavailable, disclose it and checkpoint conservatively.

21 December 2026 · codex/v1-1-student-workspace from b854cce. Baseline and reproduction complete. No migration, deployment or user data change. Stable v1.0.0 is recoverable. No interrupted validation. Next implement and test indexed CSV mapping and independent records, followed by local PDF analysis and import review.

From 1766876 on codex/v1-1-student-workspace. Indexed CSV, canonical review, downloadable contracts, prompts, formula protection and insert planning ready. Browser UI still on its old dialog. All three sources parse with the expected counts. No database or production change. Next connect the browser PDF reader and unified review, then exercise actual persistence and retries.

f8ae845 pushed for the CSV pipeline. PDF.js reads local text with a dedicated worker and ordered page review. Structure tests caught a marks line misidentified as an outcome. Corrected it and passed 22 import tests, including multi-column, generic, numbered, scan rejection and CSV round-trip cases. Text analysis on the three private documents finds 21 IT groups, 25 Physics groups and 6 Maths groups. These are proposals, not completeness claims. No OCR, uploads, database changes or deployment. Next finish import dialog wiring and verify in production-mode Edge.

4e488f2 plus unified review UI. Real Edge read all six private source files locally. All 459 outcomes and six components persisted, survived refresh and replayed as duplicates. One marked local account removed. No hosted action. Next address navigation, subject accents and the verified multi-selection race, then rerun browser acceptance.
