# How v1.2.1 was checked

v1.2.1 changes the app, its checks and its guides. It has no database migration and doesn't change the reminder function or how alerts are delivered. These checks ran on 25 and 26 December 2026, before the merge. Results from the preview and from production are in the [GitHub release](https://github.com/CapsCodes234/study-buddy-hub/releases/tag/v1.2.1).

Only made-up records were used. No student account was opened or changed.

## Results

| Check | Result |
| --- | --- |
| Types and lint | No type errors. No lint errors and 15 known warnings, one fewer than v1.2.0 |
| Unit tests | 262 of 262 |
| [Browser suite](../../OPERATIONS.md#which-checks-run-where) on the production build | 62 of 62 |
| Real sign-in and database, on the isolated local QA stack | 11 of 11 journeys, one of them with a real push service. Three are new and cover what this release changed. The 2 scheduled reminder journeys were not repeated here |
| Database rules | 134 of 134 on the isolated QA database, and again on the restored copy |
| Update of an installed v1.2.0, on local copies | Worked. Typed text was kept, also in a second tab |
| Package audit | No known vulnerabilities, development packages included |
| Subject catalogue and backup tool | 165 courses verified, 12 of 12 script tests |
| Restore rehearsal | 290 made-up records in 35 tables and 386 definitions came back identical. A second restore into the same database was refused |

The browser suite covers sign-in, the password button, the account menu, chapter jumps, unsaved work, undo, slow and failed saves, automated accessibility checks on 14 pages in both themes, and widths from 320 to 1,280 pixels.

**A check that failed now and then led to a real defect.** In three full runs, some pages seemed up to 53 pixels too wide. The cause was the app's rule for reduced motion, which kept old values for one frame after every change. It is [fixed](IMPROVEMENTS.md#further-improvements), and the suite then passed twice in a row.

The 15 lint warnings stay for now. Twelve only affect hot reloading during development, and three are in old screens that the app no longer opens.

## Not checked

- **Phones, tablets and lock screens.** Phone sizes and touch were simulated in desktop Edge. No physical device was used.
- **Safari and Firefox.** The checks ran in Edge, and in Chrome on CI.
- **Screen readers and password managers.** The labels, roles, focus order and autofill hints they depend on were checked. No specific product was tried.
- **Scheduled reminders in the background.** Nothing about them changed since v1.2.0, whose [results and limits](../v1.2/V1_2_VALIDATION.md) still apply.

## Before the student pilot

A verified release doesn't mean the pilot is ready. These steps belong to the owner:

1. [Set up backups](../../BACKUP_AND_RECOVERY.md#set-up-once), make the first production backup and open it once with the passphrase. Until then there is no backup that works on another computer.
2. Try sign-in, one study session and one timed reminder on the phones students will use.
3. Decide whether [one alert should cover several reminders](REMINDERS_DUE_TOGETHER.md#decision-for-v121) that are due together.
4. Consider [protecting the main branch](../../OPERATIONS.md#protecting-the-main-branch).
