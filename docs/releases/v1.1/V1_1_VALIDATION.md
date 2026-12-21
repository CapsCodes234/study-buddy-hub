# Checks

21 December 2026. System Node 26.13.1, npm 11.6.2. Used local Node 24.24.0, npm 11.6.2 for tests. CI .nvmrc and Vercel select Node 24.

Baseline npm run typecheck passed both projects in 30.4 s. npm run lint 11.3 s, zero errors and 18 warnings. npm test 214/214 in 22 files, 53.5 s. npm run build -- --outDir .qa/v11-base passed in 18 s including the worker. npm audit returned zero findings in 5.3 s. Original parser and local browser independently rejected all three CSV files. The test account and associated profile were verified removed.
