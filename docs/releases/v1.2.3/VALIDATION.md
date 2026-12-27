# How v1.2.3 was checked

v1.2.3 changes three database functions, the words of the alert and one sentence in the settings. The reminder function that sends the messages is the one deployed on 23 December 2026. These checks ran on 27 December 2026, before the migration and the merge. Results from the preview and from production are in the [GitHub release](https://github.com/CapsCodes234/study-buddy-hub/releases/tag/v1.2.3).

Only made-up records were used. The live project was only read, to compare its functions with the repository.

## Results

| Check | Result |
| --- | --- |
| Types and lint | No type errors. No lint errors and 5 known warnings |
| Unit tests | 190 of 190 |
| [Browser suite](../../OPERATIONS.md#which-checks-run-where) on the production build | 82 of 82 |
| Database rules, in CI and on the isolated QA stack | 198 of 198, 64 of them for grouping |
| Several workers, students and devices at once | 6 of 6 in CI, and twice in a row on QA |
| Real sign-in and database, on QA | 7 of 7 sign-in checks and 9 of 9 journeys |
| Reminder journeys with real push messages, on QA | 4 of 4 with the v1.2.2 app and 4 of 4 with the new one |
| Update of an installed v1.2.2, on local copies | Worked. Typed text was kept, also in a second tab. All 48 stored files came from v1.2.3 |
| Subject catalogue and backup tool | 165 courses verified, 12 of 12 script tests |

The checks on QA and the browser suite ran before the version number was set. The build with the number differs only in that line and in the fingerprint of the page that contains it.

**Three tasks for the same minute.** With the new functions, each of two Edge profiles showed one alert, and nothing more came in the next 195 seconds. With the functions of v1.2.2, the same test failed as it should, because each profile showed two alerts in that time.

**The way back.** The undo script restored exactly the functions that are live today. The 134 rules of v1.2.2 passed, and the new app still received real push messages. Run a second time, the script refuses and changes nothing. An alert that is on its way while the functions change is finished correctly in both directions.

No test needed a second try.

## Not checked

- **The migration on the hosted project.** The Supabase CLI applied it to a local database that already had the other 21 migrations, on 26 December 2026. That wasn't repeated.
- **Real push messages from the hosted project.** None was sent for these checks. "Showed" above means that the browser reported the notification, not that a person saw it.
- **Phones, tablets, lock screens and a browser that is fully closed.** No physical device was used.
- **Safari and Firefox.** The checks ran in Edge, and in Chrome on CI.

## Before the student pilot

These steps belong to the owner:

1. Keep a [second copy of the backups](../../BACKUP_AND_RECOVERY.md#set-up-once) on another drive or in a synced folder.
2. Try sign-in, one study session and one timed reminder on the phones students will use.
3. Consider [protecting the main branch](../../OPERATIONS.md#protecting-the-main-branch).
