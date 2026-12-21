# Checks

21 December 2026. System Node 26.13.1, npm 11.6.2. Used local Node 24.24.0, npm 11.6.2 for tests. CI .nvmrc and Vercel select Node 24.

Baseline npm run typecheck passed both projects in 30.4 s. npm run lint 11.3 s, zero errors and 18 warnings. npm test 214/214 in 22 files, 53.5 s. npm run build -- --outDir .qa/v11-base passed in 18 s including the worker. npm audit returned zero findings in 5.3 s. Original parser and local browser independently rejected all three CSV files. The test account and associated profile were verified removed.

The v1.0 build on port 4173 passed all four Edge tests in 1.8 min, including recovery, legacy import, PWA shell, custom subject lifecycle, keyboard navigation, account switching and cleanup. Axe returned zero selected violations on four screens. Node 24 import checks passed 45/45 in two files. Fixed two uses of newer array/string APIs for the ES2020 target. Both TypeScript projects passed. Removed a lint error in the export guard, then reran targeted lint and all 45 cases successfully. Measured parser and mapping on the original files in 15.16 ms Mathematics, 10.34 ms Physics and 6.00 ms IT in one isolated Node run. Confirmed 14/14, 16/52, 10/38 topic/subtopic pairs respectively and all expected counts from the import specification.
