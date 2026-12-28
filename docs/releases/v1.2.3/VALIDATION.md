# How v1.2.3 was checked

v1.2.3 changes three database functions, the words of the alert and one sentence in the settings. The reminder function that sends the messages is the one deployed on 23 December 2026. The first checks ran on 27 December 2026, before the migration. The owner then installed the migration on the hosted project and tried it with a real phone. Results from the preview and from the new app in production are in the [GitHub release](https://github.com/CapsCodes234/study-buddy-hub/releases/tag/v1.2.3).

## Before the migration

Only made-up records were used. The live project was only read, to compare its functions with the repository.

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

**The way back.** The undo script restored exactly the functions that were live before the migration. The 134 rules of v1.2.2 passed, and the new app still received real push messages. Run a second time, the script refuses and changes nothing. An alert that is on its way while the functions change is finished correctly in both directions.

No test needed a second try.

## After the migration

The owner made and opened a new backup, then installed the migration on 27 December 2026. The live app was still v1.2.2. All checks of the hosted project since then were read-only.

- **Database:** 22 migrations. The three functions match the repository exactly. Every other function and access rule is as before, and no table had gained or lost a row.
- **Three tasks for the same minute:** On 28 December 2026 the owner set three reminders for 01:03 GMT. Two devices were connected: the installed app in Chrome on an Android phone, and Edge on a Windows laptop.

| Result | Evidence |
| --- | --- |
| The reminder appeared on the phone at 01:03, and the planner still listed all three tasks | Seen by the owner |
| Each of the two devices got one message for all three reminders, and the push service accepted both | Hosted database and logs |
| No second message, retry or expired reminder by 01:16. A reminder expires after ten minutes | Hosted database and logs |
| All 523 runs of the reminder job from 27 December 16:34 to 28 December 01:16 succeeded | Hosted database |

Test notifications also appeared on the phone, in Samsung Internet and in the installed app.

**Accepted isn't the same as shown.** For the phone, the owner saw the alert. For the laptop, only the acceptance by the push service is known, and that doesn't prove that the laptop showed it.

## Not checked

- **The new words of the alert on a phone.** The live app was still v1.2.2, which says "You have a study reminder. Open your planner."
- **Whether the scheduled reminder appeared on the laptop.**
- **A scheduled reminder in Samsung Internet.** It had signed out before 01:03.
- **Failed and late messages on the hosted project.** None occurred. CI and QA cover them.
- **iPhones, tablets, lock screens and a browser that is fully closed.**
- **Safari and Firefox.** The browser suite ran in Edge, and in Chrome on CI.

## Before the student pilot

These steps belong to the owner:

1. Keep a [second copy of the backups](../../BACKUP_AND_RECOVERY.md#set-up-once) on another drive or in a synced folder.
2. Try sign-in, one study session and one timed reminder on the phones students will use.
3. Consider [protecting the main branch](../../OPERATIONS.md#protecting-the-main-branch).
