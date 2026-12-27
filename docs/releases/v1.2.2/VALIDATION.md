# How v1.2.2 was checked

v1.2.2 changes the app, its icons, its checks and its guides. The database, the reminder function and the script that shows alerts are the same as in v1.2.1. These checks ran on 27 December 2026, before the merge. Results from the preview and from production are in the [GitHub release](https://github.com/CapsCodes234/study-buddy-hub/releases/tag/v1.2.2).

Only made-up records were used. No student account was opened or changed.

## Results

| Check | Result |
| --- | --- |
| Types and lint | No type errors. No lint errors and 5 known warnings, down from 15 in v1.2.1 |
| Unit tests | 190 of 190. v1.2.1 had 262: 110 went with the code they tested, and 38 are new |
| [Browser suite](../../OPERATIONS.md#which-checks-run-where) on the production build | 82 of 82. v1.2.1 had 62 |
| Real sign-in and database, on the isolated local QA stack | 7 of 7 sign-in checks and 9 of 9 journeys on the final code |
| Database rules and reminder function, in CI | 134 of 134 and 3 of 3 |
| Update of an installed v1.2.1, on local copies | Worked. Typed text was kept, also in a second tab. All 48 stored files came from v1.2.2 |
| Reminder icon, with a simulated message in a real browser | The right icon before, during and after the update, and without a connection |
| Package audit | No known vulnerabilities, development packages included |
| Subject catalogue and backup tool | 165 courses verified, 12 of 12 script tests |

**A test that failed now and then led to a real defect.** With two tabs open, signing in again in one could make the other say "Sign in again", although the sign-in was fine. The browser announces a sign-in to other tabs and updates their storage separately, and the app refused if the announcement came first. This came with the new recovery rules. It didn't happen in 13 rounds with v1.2.1. The app now looks once more after 1.5 seconds. Before the correction, 2 of the 7 rounds that hit this gap showed the wrong message. After it, 0 of 8 did. A new browser test holds the storage back on purpose. It fails without the correction.

**Two other tests were too fast for the app.** Two account menu tests closed the menu in the instant it appeared, before the menu library listens for that. The menu stayed open, and a second try always closed it. The tests now wait for that moment and still expect one key press or click to be enough. One syllabus search test ran out of time once on a busy computer. Repeated, it passed 8 of 8 times on v1.2.2 and 8 of 8 on v1.2.1.

One sign-in check makes the real data service refuse a sign-in as "issued at future", the fault that led to this release. The app asked again, and the workspace opened without an error.

## Not checked

- **Sign-in on the hosted project.** Those journeys create accounts there and need the owner's approval each time.
- **Real push messages on the final code.** Three such journeys passed on the local QA stack while this release was being built. They weren't repeated at the end, because nothing about delivery changed. The [limits from v1.2](../v1.2/V1_2_VALIDATION.md) still apply.
- **Phones, tablets and lock screens.** Phone sizes and touch were simulated in desktop Edge. No physical device was used.
- **A real installation with the new icons.** Edge reported no problem with the app's installation details. Apps that are already installed may keep their old icon.
- **Safari and Firefox.** The checks ran in Edge, and in Chrome on CI.
- **Loading times.** Only the amount of data was measured.

## Before the student pilot

These steps belong to the owner:

1. [Set up backups](../../BACKUP_AND_RECOVERY.md#set-up-once), make the first production backup and open it once with the passphrase. None exists yet.
2. Try sign-in, one study session and one timed reminder on the phones students will use.
3. Decide on [one alert for several reminders](https://github.com/CapsCodes234/study-buddy-hub/pull/10), after the backup.
4. Consider [protecting the main branch](../../OPERATIONS.md#protecting-the-main-branch).
