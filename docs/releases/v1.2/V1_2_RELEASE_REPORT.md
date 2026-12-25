# v1.2 release report

25 December 2026. This report covers the whole release, from the v1.1.0 baseline to the reminder corrections. It is part of the commit being released, so it can't contain that commit's own production results. The [release page](https://github.com/CapsCodes234/study-buddy-hub/releases) adds the final commit, the deployment and the checks made on it.

## Who did what

The owner set the scope, the limits and the release gates. Two coding agents worked on the release one after the other.

| Work | Done by |
| --- | --- |
| Catalogue, stages, imports, navigation, planner, reminders, migrations, hosted setup, [PR #7](https://github.com/CapsCodes234/study-buddy-hub/pull/7) and the first production checks | Codex, 22 and 23 December |
| Fresh checks of that state: commit, deployment, 21 migrations, contents of the 33 original tables, scheduler, Edge Function, database access rules, types, lint, unit tests, catalogue and build | Claude, 25 December |
| New investigation of late and missing alerts | Claude |
| New code: saved notification icon, reminder consent when the app opens offline, alert checks based on the browser's own log, test cleanup that survives a dropped connection ([PR #8](https://github.com/CapsCodes234/study-buddy-hub/pull/8)) | Claude |
| Kept without repeating, because the code behind it didn't change: database and Edge Function tests, academic browser journeys, the cached v1.1 upgrade, accessibility scans and performance measurements | Codex |

## A. Summary

Students can find their course in a larger catalogue, bring in a syllabus and check it by stage, and turn a learning outcome into a scheduled task with an optional private reminder. The application has been live since 23 December. The stable release waited, because scheduled reminders hadn't been shown to appear reliably. On 25 December two application defects were found and corrected, along with a test that reported delivered alerts as missing.

## B. Baseline and recovery

- Start: v1.1.0 at `5523afdb9517d577be415ff326a460b6fad3a5ad` with 17 migrations.
- PR #7 merged normally on 23 December at 12:58 UTC. Candidate `5b0b3de` and main `7d8c451` have the same tree, `9bb9984`.
- On 25 December the work continued from `7d8c451`. Main, the remote and production matched, and the database had the expected 21 migrations. Nothing had to be restored or repeated.

## C. Catalogue

The catalogue has 165 Cambridge entries: 60 advanced and 105 IGCSE. Of these, 158 are active and seven are kept for older records. All 57 rows supplied by the owner matched without corrections. Codes stay text, so leading zeros survive. [Catalogue record](V1_2_CATALOGUE.md).

## D. Onboarding

Students search by name, alias or code, filter by board, qualification and category, choose several subjects at once or create their own. Existing subject IDs didn't change.

## E. Academic stages

The stage stays on each outcome, so a chapter can cover both AS and A2. Shared and unclassified outcomes have their own filters and count once. No stage was guessed for existing work. [Stages and navigation](V1_2_ACADEMIC_STAGES.md).

## F. CSV imports

Students can map columns, correct a mismatched destination, select whole stages or topics and retry a partly saved import. Older three-column files still work. Repeating an import adds nothing. [Import review](V1_2_IMPORT_ARCHITECTURE.md).

## G. PDF extraction

Searchable PDFs are read in the browser and every proposed row can be edited or left out before saving. Headings, formulas and exam details need a check by the student. Scans need a prepared CSV or manual entry.

## H. Syllabus navigation

A topic list covers the whole syllabus. One topic opens at a time, with at most 50 outcomes on a page. Links to a single outcome open the right topic. Tested with 1,200 outcomes.

## I. Planner

Tasks have a priority, a date, a reminder and an optional link to an outcome. They can be completed, reopened, rescheduled and deleted. Changes made in a second browser are kept. [Planner](V1_2_PLANNER.md).

## J. Notification architecture

One database job checks every minute and calls the Edge Function only when something is due. The function verifies a short-lived signature, encrypts each message and hands it to the browser's push service. The app's single service worker displays it. The alert never contains the task's text. Details, limits and the reasons for each choice are in [Study reminders](V1_2_NOTIFICATION_ARCHITECTURE.md).

## K. Notification validation

| Kind of evidence | Result |
| --- | --- |
| Simulated push events, in unit tests and in the built app | Pass. The alert appeared in 0.3 seconds or less with icon downloads blocked. |
| Messages accepted by the Windows push service | All scheduled messages in the runs below. Acceptance alone doesn't prove arrival. |
| Real messages displayed by desktop Edge | See the runs below. Edge ran without a visible window, so nobody saw these alerts on a screen. |
| Android, iPad, lock screen, browser fully closed | Not checked. The [pilot check-in](V1_2_PILOT_FEEDBACK.md) covers them. |

Scheduled reminders in real Edge sessions. Times are seconds between the scheduler minute and the displayed alert. The runs of 23 December read the list of open notifications. The later ones follow the browser's event log, which also proves arrival.

| Run, UTC | Target | First browser, minimized | Second browser, app tabs closed |
| --- | --- | --- | --- |
| 23 Dec 07:30 | Preview of `5b0b3de` | Displayed | Displayed |
| 23 Dec 13:03 and 13:08 | Production, `7d8c451` | Not seen by the test | Not seen by the test |
| 23 Dec 13:53 | Production, `7d8c451` | Not seen by the test | 3.6 |
| 23 Dec 13:58 | Production, `7d8c451` | 1.6 | 1.6 |
| 25 Dec 19:50 | Production, `7d8c451` | 2.2 | 2.3 |
| 25 Dec 20:06 | Production, `7d8c451` | 11.4, waiting for the icon | 1.1 |
| 25 Dec 20:38 | Preview of `6ea78d5`, corrected | 1.1 | 1.1 |
| 25 Dec 20:46 | Preview of `6ea78d5`, corrected | 0.9, page also frozen | 1.5 |

The cause of the unseen and late alerts is described in [Study reminders](V1_2_NOTIFICATION_ARCHITECTURE.md). Runs that never got as far as a reminder are listed in the [acceptance record](V1_2_VALIDATION.md).

## L. PWA and tablet

A real cached v1.1.0 browser kept typed text when the update was cancelled and moved to v1.2.0 after confirmation. Public pages fit from 320 to 1366 pixels in light and dark. Touch and tablet sizes were emulated on a desktop. A physical tablet hasn't been checked.

## M. Interface and accessibility

Repeated course names now show their code. Pending saves, failed saves, keyboard focus, long dialogs and the first device connection were corrected. Four targeted accessibility scans found no violations. They don't certify the whole app. [Tablet and interaction review](V1_2_UX_AUDIT.md).

## N. Performance

In three runs each on one computer, saving and showing 1,200 outcomes took a median of 1,844 ms. The same app needed 3,348 ms before the database's topic hierarchy check was made faster, and v1.1 needed 6,219 ms. Timings varied with the load on that computer and don't predict a tablet. [Measurements](V1_2_PERFORMANCE.md).

## O. Database and migrations

Four additive migrations took the hosted project from 17 to 21. The catalogue was added by a script that only inserts missing rows. Two encrypted exports were made before the change and checked by decrypting them. The corrections of 25 December needed no migration, no new function version and no configuration change. [Deployment and recovery](V1_2_OPERATIONS.md).

## P. Security and privacy

- Row-level security, account isolation, private reminder text and signed scheduling were tested before the hosted change. Unsigned and wrongly signed calls get 401, an unknown origin gets 403.
- On 25 December the Supabase security advisor was read and each finding checked. All 28 database functions that signed-in students can call check the student's identity, fix their search path and refuse anonymous calls. The one function flagged for anonymous use is an event trigger, which can't be called through the API. Six private tables have no policies on purpose, so no student can read them directly.
- Supabase's check for leaked passwords is off, because [it needs a paid plan](https://supabase.com/docs/guides/auth/password-security).
- No keys, endpoints or student records are in this repository. No tracking was added.

## Q. Validation ledger

| Check | Command | Result |
| --- | --- | --- |
| Types | `npm run typecheck` | Pass, 25 December |
| Lint | `npm run lint` | 0 errors, 16 known warnings, 25 December |
| Unit tests | `npm test` | 262 passed in 33 files, 25 December |
| Catalogue | `node scripts/cambridge.mjs --check` and `node --test scripts/cambridge.test.mjs` | 165 entries, 2 passed, 25 December |
| Dependencies | `npm audit` | 0 vulnerabilities, 25 December |
| Build | `npm run build` | 67 files saved for offline start, 1,081 KiB, 25 December |
| Database | `npx supabase test db --local` | 134 assertions, 22 December, unchanged since |
| Edge Function | Deno tests in `supabase/functions/study-reminders` | 3 passed, 22 December, unchanged since |
| Academic journeys | `npx playwright test` with the `imports`, `student` and `workspace` specs | Passed on preview and production, 23 December |
| Reminders | `npx playwright test e2e/reminders.spec.ts` with `SBH_NATIVE_PUSH=1` and `SBH_SCHEDULED_PUSH=1` | See section K |

The [acceptance record](V1_2_VALIDATION.md) has the runs, the failures and their causes.

## R. GitHub and production

| Step | Reference |
| --- | --- |
| First candidate | `5b0b3dec58a60868f3b0584d897625bf2946249b`, [CI](https://github.com/CapsCodes234/study-buddy-hub/actions/runs/51275421240), preview `dpl_6w87SF3FJhXCaHs9MrpgJejwnBbD` |
| First merge | `7d8c451429a908d88adc38032f47cdbde2f6a100`, [CI](https://github.com/CapsCodes234/study-buddy-hub/actions/runs/51338108068), production `dpl_J6PL8a7RFVgQPYMyzkxP1rHGXHzC` |
| Corrected application | `6ea78d5eeec67ca92432ca56f3d8d3fc2f256c69`, [CI](https://github.com/CapsCodes234/study-buddy-hub/actions/runs/51844185717), preview `dpl_6hJAgnBdXCyvcSKrw3R6uNSSTNCa` |
| Final merge, production deployment and tag | On the [release page](https://github.com/CapsCodes234/study-buddy-hub/releases) |

The version stays 1.2.0, because no stable v1.2.0 had been published.

## S. Independent engineering decisions

- Reuse subjects, outcomes and planner records instead of adding parallel ones. This kept existing IDs and made the migrations additive.
- Run the scheduler in the database. The hosting plan's own scheduler is too coarse for reminders.
- Fix the causes instead of adding retries, a second notification channel or longer waits. In every hosted run that recorded arrival, the message had arrived once.
- Take the icon from the app's cache, not from a longer cache time on the server. A cache time wouldn't help the first download or an expired copy.
- Keep repeated sends silent. The cost is that a new reminder quietly replaces an older one that is still in the notification list.
- Judge reminders by the browser's own event log and require exactly one display. The earlier check could hide an alert that was on screen.

## T. Student pilot readiness

The [first-session guide](V1_2_PILOT_GUIDE.md) and the [check-in](V1_2_PILOT_FEEDBACK.md) are ready. Before relying on reminders, check them once on the student's own device: installed app, permission, time zone, a test and three timed tasks. The pilot hasn't started.

## U. Remaining limitations

- Reminder delivery depends on the browser, the connection, battery settings and the push service. In a local test with 162 real messages, one that had been accepted didn't arrive while it was observed. Students should keep their own record of exam dates.
- Physical Android and iPad devices, lock screens and a fully closed browser are unverified.
- A device that is offline for more than two minutes misses that alert. A browser that changes its subscription while the app is closed has to be connected again.
- Cambridge O Level and Pearson courses need custom subjects until their sources are verified.
- Scanned PDFs, quizzes, flashcards, spaced repetition and offline saving aren't part of this release.
- The hosted project is on a free plan. It can pause when unused, and its quotas need a weekly look during the pilot.
- The security advisor suggests moving the `pg_net` extension out of the public schema. This is housekeeping for a later migration.

## V. Infrastructure and handover

The hosted scheduler stays on for students who opt in. The local databases are stopped, and their volumes, the encrypted exports and the migration history are kept. Synthetic accounts are removed after every test run and the removal is checked in the database.

## W. Usage

No paid plan, add-on or service was used. Working allowances are recorded in the private engineering log, because the last readings come after this file is merged.

## X. Release decision

| Gate | State in this commit |
| --- | --- |
| Local checks, CI and preview acceptance of the corrected application | Passed |
| Normal merge, CI on main and the production deployment | Checked after the merge |
| Real scheduled reminders on production, contents of the original tables, cleanup | Checked after the merge |
| Tag and stable release | Only if every gate above passes |

If a gate fails, no v1.2.0 release appears and v1.1.0 stays the latest stable version.
