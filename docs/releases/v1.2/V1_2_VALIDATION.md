# Acceptance record for v1.2

## 22 December 2026 • local release checks

- Start from d9c8cac. The original seven Docker volumes and twelve container identities matched the prior shutdown record. Only the isolated QA cluster and its services resumed. The development database remained stopped. QA began with 21 migrations, 165 Cambridge subjects, zero accounts and an active signed scheduler.
- The preserved v1.1 production-mode bundle saved and rendered 1,200 outcomes in 1,081 ms and loaded them again in 1,204 ms on schema 21. This single compatibility observation supplements the [repeated measurements](V1_2_PERFORMANCE.md). Two v1.1 journeys exercised mapped CSV, PDF corrections, download replay, notes, confidence, results, planner, reflection, persistence and account isolation. An initial selector expected one Mathematics label. The legacy UI shows course codes. Rerunning against the original 9709 and 9626 IDs passed both journeys. All fixtures were removed. No code changes to v1.1.
- Verified all 165 identities and both catalogue generation tests. The [catalogue record](V1_2_CATALOGUE.md) distinguishes 60 advanced and 105 IGCSE courses, grading variants and historical entries. Cambridge O Level and Pearson catalogues remain deferred pending source verification. Use custom subjects for those courses. The owner-file QA exercise covered three A2 CSVs with 459 outcomes and six components, zero replay additions and previews of all three searchable PDFs. No owner files were used on hosted services.
- Node 24.24.0 was first on PATH. Windows used the system Node 26.13.1 to launch npm 11.6.2 for the initial clean install (743 packages and a valid top-level dependency tree). TypeScript passed. ESLint had zero errors and 16 existing warnings. Vitest passed 255 tests in 32 files using one worker. The production build precached 67 entries totalling 1,080.01 KiB. The local cached v1.1 to v1.2 transition preserved typed text on cancelled reload, applied the confirmed update without clearing storage and protected a sibling draft during a subsequent worker update.
- Database lint reported no public or private schema errors. All 134 assertions across 11 suites passed on the unchanged 21 migrations. The tests cover owner isolation, private device access, queue leases and retry, quiet hours, reminder cancellation and hierarchy integrity. The unchanged Edge handler passed three Deno tests, including unauthorized requests, provider restrictions, retries and expired devices. Three worker tests simulate the privacy binding, malformed pushes, renewal signal and click routing. See [notification validation](V1_2_NOTIFICATION_ARCHITECTURE.md) for real Edge delivery and test limits.
- Runtime npm audit returned zero findings. The development audit flagged [GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84) through jsdom. Updated the test-only lock resolution to parse5 8.1.1 and its dependency entities 9.0.0. Installed only the two updated packages, verified their dependency tree and ran a jsdom entity parsing smoke test and both npm audits explicitly under Node 24.24.0. Both audits reported zero vulnerabilities. Require fresh CI on the patched lockfile before integration.
- Read-only hosted checks confirmed 17 migrations. Both logical exports passed the database completion marker, Windows user encryption and byte-for-byte decryption verification. Schema and COPY data covered 35 relations including migration history. No live data entered QA. See [capacity and recovery](V1_2_OPERATIONS.md). Local results do not imply hosted acceptance.

## Browser regression checkpoint

The serial production-mode QA run on 22 December passed seven of nine cases. Registration, password recovery, backup replay, install metadata, offline navigation, responsive and keyboard checks, native Web Push, permission handling, touch and account switching passed. In a temporary Edge profile the browser received a real test push, lost its subscription through an explicit unsubscribe, then renewed after reload with a matching local fingerprint. Sign-out removed the binding and the server registration. Tablet tests used emulated touch in portrait and landscape with a second phone-sized session. No physical-device claim is made.

Two cases required a fresh run before candidate acceptance. After PDF review, the topic picker listed one Graphs outcome and one Functions outcome. The old assertion searched Graphs after reload. The test now opens Functions, checks that Graphs closes, then checks the exact formula and the duplicate replay. In the two-profile scheduler case the second window showed the prompt to finish the app update and reload when registration was attempted before the worker was active. Dispatch had not begun. The delivery test now waits for an active registration before a connection gesture. Check first-install usability separately under slow precaching. The earlier genuine scheduled delivery remains useful evidence. The initial corrections passed targeted lint.

## Corrected journeys and first connection

23 December 2026 UTC. The updated QA production build passed all three targeted browser journeys in 2.8 minutes. Import opened Functions, closed Graphs, preserved the formula and skipped the replay. Real Edge renewal and the two-profile scheduler run passed. One window was minimized but the page still reported visible. All Study Buddy tabs were closed in the second running browser. Cron succeeded with HTTP 200. Device connection now waits for service worker readiness before enabling the permission gesture. An additional QA test delayed readiness explicitly and checked permission denial, unsupported mode, preference failure and recovery. It passed. Targeted ESLint was clean. The original seven passes and the corrected reruns cover all nine cases. No QA users, devices or delivery rows remained. Production acceptance and physical-device checks are separate.

## Hosted preview and production

23 December 2026 UTC. The preview of `5b0b3de` passed the import, student and workspace journeys, the immediate and scheduled reminders, the app worker with its 67 saved files and the public pages at six widths. After the normal merge, production `7d8c451` passed the import journey, the immediate reminder, the tablet journey and the planner in two browsers. A real cached v1.1.0 browser kept typed text when the update was cancelled and moved to v1.2.0 after confirmation.

The scheduled reminder didn't pass on production. At 13:03 and 13:08 the push service accepted both messages, but the test saw no alert. At 13:53, 16 seconds after leaving the app, it saw one of two. At 13:58, after 48 seconds, it saw both. The stable release was held back. All synthetic records were removed, and the contents of the 33 original tables matched the digests taken before the migration.

## Reminder corrections

25 December 2026 UTC. [Study reminders](V1_2_NOTIFICATION_ARCHITECTURE.md) explains the causes. The checks were these.

Production `7d8c451`, before the corrections:

- 19:50, minimized. Both browsers displayed the scheduled alert, 2.2 and 2.3 seconds after the scheduler minute. The test then failed because the device list didn't load after a page reload.
- 20:06, minimized. Passed in full. One alert appeared only after 11.4 seconds, because the browser waited 10.8 seconds for the icon.
- Minimized and frozen, in the same two runs. Failed both times before a reminder was due, once at sign-in and once while the app was still downloading.

Corrected application, commit `6ea78d5`:

- [CI](https://github.com/CapsCodes234/study-buddy-hub/actions/runs/51844185717) passed the clean install, both audits, the catalogue, 262 unit tests in 33 files and the build. Lint reported no errors and the 16 known warnings. A new worker test fails on the old worker, because the alert asked for a download. Six new tests with the real sign-in library cover an offline start, an outage, a sign-out in another tab, a rejected sign-in and another account.
- The built app was also run locally with the production headers and stalled icon downloads. In three runs the alert appeared after 0.22 to 0.28 seconds without an icon request. After an offline start with an expired sign-in, the device stayed connected for the whole 100-second check. The old build disconnected it after 43 seconds.
- Preview `dpl_6hJAgnBdXCyvcSKrw3R6uNSSTNCa`, immediate. Passed. The alert appeared 0.26 seconds after the message arrived.
- Preview, minimized. Passed in full. Both alerts appeared 1.1 seconds after the scheduler minute. The same connection had just needed 19 seconds to download that icon for the app.
- Preview, minimized and frozen. The first attempt lost its connection while the second browser was being connected, before a reminder was due. The next attempt passed in full, with alerts 0.9 and 1.5 seconds after the scheduler minute and 16 seconds after leaving the app. This is the case that showed one of two alerts on 23 December.
- Preview, offline start with an expired sign-in. The device stayed connected for the whole check.

The failures before or after a reminder point to this computer's internet connection. In the 20:06 run and on the preview, the browser logged failed or very slow requests while a separate monitor lost pings to both hosting providers. The 19:50 run had no such log. The server had answered its last requests with 200, so the connection is the likely cause there, not a proven one. On this day, no alert was missed or repeated in any run that got as far as a reminder.

Every run ended with a check in the database that no synthetic account, device or delivery was left. One account stayed for eight minutes after a dropped connection stopped its cleanup. It was removed with the same identity checks, and the cleanup now repeats a request that got no answer.
