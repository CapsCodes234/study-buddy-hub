# V1 operations and verification

Use [the README](../../README.md) for first startup and [the architecture guide](../architecture/V1.md) for the data model. Keep service credentials and real student records out of test runs, screenshots, issue reports and Git.

## Reproduce checks

CI uses the Node version in `.nvmrc`, a clean lockfile install, the runtime audit, ESLint, both TypeScript projects, Vitest and a production build. The release process also requires the full audit, database checks, browser tests and inspection of the target project. The development compiler may warn about Fast Refresh export conventions. Read the complete results.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm audit --omit=dev
npm audit
git diff --check
npx supabase test db --local
npx supabase db lint --local --schema public,private --level warning --fail-on error
```

### Local database

Use Docker Desktop and `npm run db:start`. This starts PostgreSQL, the API gateway, Auth, REST, Storage and the test mail service. The full default stack can time out on slower machines when several optional services initialize at once. Vector storage is unused. Check host memory, free space and filtered Docker health history before retrying. Keep database and Storage volumes intact. Avoid volume pruning and resets. Never substitute a linked hosted database for the QA stack.

The schema lives in the ordered migrations from 20260722000001 to 20260722000017. They cover extensions, security, catalogue, profiles, ownership constraints, study data, helper functions, versioned mutations, indexes and policies. No additional migration or bucket is needed for this frontend. Do not copy the draft SQL in docs into the database. The developer seed is for local use.

### Isolated end-to-end tests

The harness checks exact local targets. Use an unlinked copy under `.qa/rehearsal` with a separate Docker project ID. The following PowerShell example creates a new copy only. If one exists, inspect and reuse it instead.

```powershell
$dir = '.qa/rehearsal/supabase'
if (Test-Path -LiteralPath $dir) { throw 'Inspect the existing QA stack first' }
New-Item -ItemType Directory -Path $dir | Out-Null
Copy-Item -LiteralPath supabase/migrations,supabase/tests,supabase/seed.sql -Destination $dir -Recurse
$config = Get-Content -Raw -LiteralPath supabase/config.toml
$config = $config.Replace('project_id = "study-buddy-hub"', 'project_id = "study-buddy-hub-v1-qa"')
$config = $config -replace '\b5432([0-9])\b','5532$1'
Set-Content -LiteralPath "$dir/config.toml" -Value $config -Encoding utf8
npx.cmd supabase start --workdir .qa/rehearsal -x realtime,studio,edge-runtime,imgproxy,postgres-meta
npx.cmd supabase test db --local --workdir .qa/rehearsal
```

Do not copy the linked project's `.temp`, local backups or live credentials. Verify that local API, PostgreSQL and Mailpit ports are 55321, 55322 and 55324. Use the following in terminal one. Only the anonymous key goes into the Vite build.

```powershell
$qa = npx.cmd supabase status --workdir .qa/rehearsal -o json | ConvertFrom-Json
if ($qa.API_URL -ne 'http://127.0.0.1:55321' -or !$qa.ANON_KEY) { throw 'Verify local QA' }
$env:VITE_SUPABASE_URL = $qa.API_URL
$env:VITE_SUPABASE_PUBLISHABLE_KEY = $qa.ANON_KEY
$qa = $null
npm.cmd run build -- --outDir .qa/dist
npm.cmd run preview -- --outDir .qa/dist --host 127.0.0.1 --port 4173 --strictPort
```

In terminal two, use installed Edge or install the Playwright Chromium binary and omit the channel override.

```powershell
$env:SBH_BROWSER = 'msedge'
$env:SBH_TEST_ORIGIN = 'http://127.0.0.1:4173'
npm.cmd run test:e2e
```

The workspace test creates two uniquely marked accounts using a server-only client. It checks stored records on reload, error recovery, isolation on the same client, separate client reads and a new browser. The quality test covers multiple widths, axe, preferences and subject management. The lifecycle test registers through the UI, imports an older file twice and follows a recovery link from the local mailbox. It also checks static shell caching. Keep the original backup until the destination has been checked. Avoid overlapping test processes on a constrained host. Never upload traces, session files or authentication email links.

## Deployment

1. Confirm origin is CapsCodes234/study-buddy-hub and main has not diverged. Inspect changes and CI for the exact candidate. Use a preview before merging.
2. Verify the linked Supabase reference **rrvtqzjzzbidkrezqxbr** before every hosted action. Confirm migration history agrees with the repository. For a future change, establish a verified recovery path first, review SQL, rehearse locally with synthetic isolation tests, apply only compatible non-destructive changes and regenerate the client's types. Hosted backup availability must be checked independently of local Docker backups.
3. Use the existing Vercel project `study-buddy-hub` under `capscodes234s-projects`, Node 24, Vite, build command `npm run build`, output `dist`. Set the two public Supabase variables per environment. Do not use a VITE-prefixed secret or deploy the old AI integration. No Edge Function, inference service, mail API key in the client, or uploads bucket is required.
4. Configure Supabase Auth for the production site URL and allow the origin root and `/reset-password` callbacks. Local QA uses the separate project's loopback allowlist. Verify the email templates preserve the redirect. Real mail delivery and limits depend on the configured provider. Treat preview as production-sensitive if it shares the database. Prefer a separate staging backend when available.
5. Verify `vercel.json` deep links and security headers. The CSP permits the inline theme bootstrap by its SHA-256 hash. If that script changes, recompute the hash of the exact inline contents with LF endings and verify it against the deployed HTML. Keep the API host restriction in sync with the approved target. Service worker updates are offered with a reload action. Save open edits first.
6. Scope a hosted smoke run to the verified deployment and project, with explicit operator authorization and synthetic identities only. Run just `e2e/workspace.spec.ts`. The harness requires a confirmed origin, a target project match, server-side CLI authorization and positive marker verification before cleanup. Never paste service keys into environment templates, build logs or browser sessions. If a process stops, verify test identity and ownership before removing any residue.
7. Require passing candidate checks, review the final diff, fetch again and merge through GitHub. Verify main CI, the exact Vercel deployment SHA and production alias. Recheck sign-in, multiple accounts, persistence, sign-out and cleanup against production before creating the stable tag and release.

### Recovery and account removal

For a frontend regression, stop promotion, inspect the last known good deployment and choose a compatible previous deployment or a normal revert through review. The pre-v1 build used shared browser state and cannot display the new account records. Prefer a forward fix or a known-safe v1 build. Reverting Git does not reverse stored data or migrations. Do not reset the hosted database. If user data is affected, restrict further writes and involve the owner with the verified recovery plan.

A student can use **Settings → Request account deletion** to request a private channel. Do not solicit personal details on a public issue. Establish a verified maintainer channel, confirm control of the account email, explain the records involved, offer an export and obtain explicit final confirmation. An authorized operator must verify the project and exact account ID and perform the approved deletion through Supabase Auth. Check the account and related rows were removed. Document the result privately and explain any applicable backup retention. Never ask for a password or sign-in link. The user controls old device-local records and downloaded copies. Archiving a subject and signing out do not erase the account.
