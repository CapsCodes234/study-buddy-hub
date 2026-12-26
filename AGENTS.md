# Study Buddy Hub: agent instructions

Shared by Codex and Claude Code. The owner's latest message takes precedence over this file. Live repository and production state take precedence over any record.

## Authorized targets

| Target | Identity |
|---|---|
| Repository | `CapsCodes234/study-buddy-hub`, default branch `main` |
| Production | https://study-buddy-hub.vercel.app/ |
| Vercel | project `study-buddy-hub`, scope `capscodes234s-projects` |
| Supabase | project `rrvtqzjzzbidkrezqxbr`, organization `study-buddy-hub-dev` |

Do not inspect or change any other project, repository or organization.

## Toolchain and checks

Use npm and Node 24, matching CI. On the owner's Windows computer Node 24 is at `.qa/toolchain/node_modules/node-win-x64/bin/node.exe`, while plain `node` is version 26. In PowerShell use `npm.cmd`, `npx.cmd` and `vercel.cmd`. Do not change the execution policy.

| Check | npm script | Arguments for Node 24 directly |
|---|---|---|
| Types | `npm run typecheck` | `node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit`, then the same with `tsconfig.node.json` |
| Lint | `npm run lint` | `node_modules/eslint/bin/eslint.js .` |
| Unit tests | `npm test` | `node_modules/vitest/vitest.mjs run` |
| Build | `npm run build` | `node_modules/vite/bin/vite.js build` |
| Catalogue and backup tool | none | `scripts/cambridge.mjs --check`, then `--test scripts/cambridge.test.mjs scripts/backup.test.mjs` |
| Browser, made-up records | `npm run test:smoke` | `node_modules/@playwright/test/cli.js test -c playwright.smoke.config.ts` |
| List hosted browser tests | `npx playwright test --list` | `node_modules/@playwright/test/cli.js test --list` |

On the owner's computer, set `SBH_BROWSER=msedge` for browser tests. The smoke suite uses an in-memory backend and can't reach the hosted project. The tests in `e2e/` create synthetic accounts on the target they point at. Running them against production needs the owner's approval. [Operations](docs/OPERATIONS.md#which-checks-run-where) lists what CI covers.

## Boundaries

- Never print, copy or commit credentials, keys, push endpoints or student records. Do not open `.env.local`, any `.env` file under `.qa/`, `.dpapi` files or any database backup.
- Do not send the owner's private academic documents to an AI provider without the owner's authorization. This includes reading them into an agent session.
- Preserve academic data, all seven original Docker volumes, backups and migration history. Never reset, prune or delete them. Leave Docker stopped unless the task needs it.
- Never run `supabase/seed.sql` against the hosted project. Hosted migrations need an additive design, a verified backup and owner approval. Use the [backup guide](docs/BACKUP_AND_RECOVERY.md). Never open a production backup or ask for its passphrase.
- Inspect the hosted database with the read-only Supabase MCP. `supabase db query --linked` creates or refreshes a temporary login role on the hosted database.
- Do not weaken row-level security, authentication, notification privacy or app update protection. Do not add telemetry.
- Spend nothing. No paid plans, add-ons, credits or extra usage.
- Do not modify any published tag or release.

## Git and releases

- Work on a focused branch from current `main`. Use a pull request, passing CI and a normal merge. No force pushes, admin merges or history rewrites.
- Merging to `main` deploys to production, so confirm the owner has authorized it first.
- Publish a stable release only after every mandatory gate passes, tagged at the exact verified production commit.

## Working with another agent

1. Only one agent changes this working tree at a time. `.qa/V121_STATE.md` names the active agent and task.
2. Before starting, read that page and the latest entries in `.qa/V121_LOG.md`, then compare Git, production and hosted state with them.
3. Never discard, stash or overwrite changes you did not make. Ask the owner about them.
4. After each milestone, rewrite `.qa/V121_STATE.md` to match the present and append a dated UTC entry to `.qa/V121_LOG.md`: agent, branch, commit, completed work, evidence, infrastructure state, test data cleanup, blockers and the exact next step.
5. Do not repeat valid checks unless a change affects them.
6. Follow the usage safeguards recorded for your own provider. One provider's limits or exceptions never apply to the other.

## Records

`.qa/` is private, ignored by Git and exists only on the owner's computer. Append to logs and never rewrite history. The state page is the one file to rewrite.

- Latest state: `.qa/V121_STATE.md`. History: `.qa/V121_LOG.md`. The owner's request: `.qa/V121_REQUEST.md`
- Architecture, operations and recovery: `docs/ARCHITECTURE.md`, `docs/OPERATIONS.md`, `docs/BACKUP_AND_RECOVERY.md`
- Release evidence: `docs/releases/v1.2.1/` and the GitHub releases
- Closed v1.2.0 records: `docs/releases/v1.2/`, `.qa/V12_ACTIVE.md`, `.qa/V12_CONTINUATION.md` and `.qa/V12_MASTER_REQUEST.md`

## Reporting

Report only what you observed. Separate checks run now from historical results, and say what failed or was skipped. For notifications, keep simulated events, provider acceptance, observed desktop display and physical device delivery distinct. Provider acceptance does not prove display. Never weaken an assertion to pass a gate.
