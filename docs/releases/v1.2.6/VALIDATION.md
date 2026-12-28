# How v1.2.6 was checked

Checked on 28 December 2026, on a Windows computer with Node 24 and Edge, using made-up records only. The migration ran on an isolated local database and in CI, never on the hosted project. No hosted account was created and no hosted record was read or changed.

Three independent reviews found defects: eight in the first version (`5650a92`), eleven in the second (`0c71b65`) and three in the third (`04c3ce2`). All were real and were reproduced on the reviewed version. All have permanent tests. Most of the eleven had one cause, so the design was [made simpler](#what-was-simplified) instead of patched again. The three of the last review concern [achievements that nobody had asked for yet](#third-review).

| Check | Result |
| --- | --- |
| Types and lint | No type errors. No lint errors and 5 known warnings |
| Unit tests | 344 of 344 |
| [Browser suite](../../OPERATIONS.md#which-checks-run-where) on the production build | 149 of 149 |
| Database rules | 331 of 331. The database lint found nothing |
| Several devices at the same moment | 39 of 39, see [waiting](#waiting) |
| Subject catalogue, backup tool, runtime package audit | Passed, no known vulnerabilities |
| The app in a browser with the real database functions | 8 of 8: ratings, a task and a paper, lost answers, two writing devices in both orders, two time zones there and back, and late answers after a change of account |
| v1.2.4 and v1.2.5 with the changed database | Both work as before. They send no time zone, and their ratings count as study in UTC |
| Existing signed-in journeys with the changed database | 9 of 9 |
| The migration on a database that already holds a student's records | Every existing row stayed the same. Earlier achievements were recorded with their own times and not announced |
| Undoing the migration and bringing it back | 19 of 19 steps, see [below](#undo-and-recovery) |
| Update from v1.2.4 through v1.2.5, from v1.2.5, and from v1.2.4 directly | All three worked for a signed-in student. Sign-in, theme, records and typed text in a second tab were kept. No earlier achievement was announced |
| Update of an installed v1.2.5, on local copies | Worked. All 51 stored files came from the new build |
| Size compared with v1.2.5 | 3.1 KB more to download, compressed |

## What was simplified

The reviewed version gave each achievement to one device. For that the browser made claims, and the database kept a starting point, device IDs, a mark for each message handed out, and a lock for each account. Each of these could fail, come late, or outlive the visit it belonged to. Findings 1 to 5, 9 and 10 below are such cases, and so were the first two of the first review.

Nothing is handed out any more. All rows of one save carry the same server time, so an achievement is stored with the time of the save that earned it. A tab celebrates those with the time of one of its own saves. Everything else is reading, which can fail or repeat without consequences.

| | Reviewed version | Now |
| --- | --- | --- |
| Functions and triggers in the database | 11 and 7 | 7 and 11 |
| Functions the app can call, and their inputs | 2, with a zone, codes and a device ID | 1, without inputs |
| Locks for each account | 1 | None |
| Lines in the migration | 285 | 242 |
| Lines of app code for streaks and achievements | 433 | 276 |

After the second review it was 5 functions, 4 triggers and 175 lines. The rest came with the third review.

No requirement was dropped for it. The time zone now comes with each request instead of being remembered.

## Third review

Achievements were only worked out when a device asked for the summary. Until then they existed only as the records that had earned them. All three findings follow from that, or from trusting a time in those records. They were reproduced with the real migration on a local PostgreSQL database, where every save was a transaction of its own. The reviewed version failed 12 of the 17 new checks. All 17 pass now, and they run in CI. The [design page](MIGRATION.md#before-something-changes) explains the correction.

| Checked, each before the first summary | Reviewed version | Now |
| --- | --- | --- |
| A confident outcome is saved, then the rating reversed. No summary and no time zone, as in v1.2.4 and v1.2.5 | Achievement lost | Kept, with the time of the save that earned it |
| A chapter and a subject are completed, then one rating reversed | Both lost | Both kept, each with its own time |
| Five papers are marked, then all deleted | Both paper goals lost | Both kept |
| Eleven confident outcomes, then four reversed | The goal of ten lost, the first outcome credited to a later save | Both kept, with the first and the tenth save |
| A subject is deleted or archived, or gets another outcome | Lost | Kept |
| The outcome is rated confident again later | Counted from the later save | The first time stays, and there is one row |
| The last open outcome is deleted or moved, or a subject restored | Credited to an earlier study save and announced | Recorded with the time of the change, not announced |
| Two saves at the same moment reach ten outcomes, a chapter and a subject together, then a rating is reversed | All three lost | Kept. If one of the two saves is undone, nothing is recorded |
| A save or a reversal is undone or refused | Nothing wrong recorded | The same |
| The table of achievements is locked | Saves unaffected, but a reversal lost the achievement | Saves unaffected. A reversal goes through after about half a second. What is still true is recorded later, what the reversal took away is lost, see [the limit](MIGRATION.md#before-something-changes) |
| Two changes need each other's rows | Achievements lost | Both changes go through and the achievements are kept |
| A request names its own time for a paper | Accepted | Replaced by the server's time. The date of the paper stays, and a restored backup keeps its times |

## Second review

"Before" is the version reviewed then, "after" the present one.

| Finding | Before | After |
| --- | --- | --- |
| 1. Signing out and in again repeated a streak message | The second visit showed "7-day study streak!" again | It shows only what the second visit earned |
| 2. A lost answer, then a refresh | No message, however long one waited | The message comes with the next answer, once |
| 3. A streak that ended long ago | Offered as new on the first day of the next streak | Recorded with the day it was reached, and not announced |
| 4. The first achievement when the list could not be started | A busy lock made the save wait 2 seconds, and the achievement counted as history | There is no start and no lock. After three failed answers the message still came, and the rating saved in the meantime was untouched |
| 5. Two devices that both save | The one that asked first got the message for the other one's outcome | Each knows its own, whoever asks first |
| 6. Back in a time zone whose answer was still kept | A save in Honolulu was dated for Kiritimati, a day later | The date where the save was made |
| 7. The last 7 and 30 days | Ended with a later date recorded before travelling west | Always end today. The later date is mentioned in words |
| 8. Two saves on the same date | The second one waited 3 seconds. When the first one was undone, the study day was lost | The second one doesn't wait (4 to 61 ms) and keeps its day, whether the first one is stored or undone |
| 9. A save that ends after signing out | Its claim became part of the next visit, with a message | It goes with the visit in which it began |
| 10. Inputs of the functions | A missing device ID used the message up. 100,000 codes were accepted | There are no inputs. The time zone header was tested empty, unreadable, unknown, invented and very long |
| 11. The database isolation test | A step deleted the other account's records before they were compared | The other account keeps 45 days, 12 outcomes, 6 papers and its achievements during the whole test. Both accounts are compared in both directions |

## First review

These corrections are still in place, and their tests still pass.

| Finding | Now |
| --- | --- |
| 1. The first achievement was lost while the account's list started | Nothing has to start. The message appears when the first answer arrives |
| 2. A device that looked on took the message | Looking on takes nothing, on devices and in tabs |
| 3. Dates out of order missed their streak | Reached for all five lengths, in either order |
| 4. A failed achievement removed the study day | The save records the day only. Achievements are worked out later |
| 5. An old summary stayed on screen | It is dropped, and another one is requested after every study save |
| 6. "Today" meant different things after travelling west | All places use today's own date |
| 7. Work on deleted or archived material counted | It doesn't |
| 8. Streaks of the last account stayed in memory | Removed at once. A late answer changes nothing |

The two corrections of operation are unchanged: `backup status` judges only the newest backup by its own content, and the undo script gives up after a limited wait.

## Waiting

Measured in repeated runs on the local database and in CI, with real connections that were held open on purpose. The longest times come from a busy computer. These are observations, not guarantees.

| While a save runs | The save took | Result |
| --- | --- | --- |
| Another save on the same date is still open, then stored or undone | 4 to 61 ms | The day is kept either way |
| Another device is recording achievements | 4 to 126 ms | The day is kept |
| The whole table of study days is locked | 1,003 to 1,059 ms | The save is stored without its day. The next study save on that date adds it. If there is none, the day stays missing. |

| The whole table of achievements is locked, and a confident rating is reversed | 514 to 526 ms | The reversal is stored |
| A rating is reversed while the subject is being deleted on another device | The deletion took 545 to 586 ms | Both are stored |

Ten connections at once stored 200 ratings, 8 papers and 8 tasks of one student. They made one study day, and every achievement was stored once. In about half of the runs one of the nine achievements stayed without a message, and once two did. That happens when a save on one device starts before a save on another and ends after it, and the achievement needs both. The other device has already looked by then.

The time of a save is exact to the microsecond. Two devices that save in the same one can't be told apart, so both show the message. This happened in 5 of 20 runs, because the connections of the test run in step on one computer. With eight devices made to finish a task at the same moment, it happened to 4 of 90 made-up students. For the other 86, one device showed it.

For a student with five years of daily study and 1,500 outcomes, a summary took 12 to 31 ms. A save that adds something took 1 to 2 ms longer than without the triggers. Measured once each, with 1,475 confident outcomes: reversing a rating took 14 to 16 ms, deleting a chapter with its outcomes 42 ms, adding 200 outcomes 28 ms, and deleting the whole subject 0.6 seconds.

## Undo and recovery

The rehearsal used a made-up student with a streak of seven days. A busy table stopped the undo after 1.0 second and nothing had changed. The undo then removed all 11 triggers and 7 functions. Days and achievements stayed the same to the letter, ratings were still saved, and a second undo changed nothing. A copy of the migration brought back exactly the same functions, rules, columns and triggers. The streak of seven days was there again, the next day made it eight, and every achievement had kept its time. On a database without the feature, the migration and its copy ran one after the other with the same result.

## Faults put in on purpose

36 faults were put into the migration and 38 into the app, at least one for each finding that concerns them. The tests catch all of them. One got through at first. With it, a chapter would have been announced late, when its last open outcome was deleted after another save. It has a test now.

The test with several devices was tried against four more: the unique index of the reviewed version, a lock for each account, no time limit for a locked table, and every device being told that its own save earned the achievement. It catches all four. Eleven more went into the correction of the third review, such as a missing trigger, a longer wait and a change that credits the earlier save. All are caught.

## Changed tests

- **Tests for "no message" were too easy.** They kept trying until a message had disappeared, so they could pass although one had been shown. Now they look once, after a moment. With this stricter check they still pass.
- **The database test for streaks was rewritten,** because most of the functions it tested are gone. Checks for the starting point, for handing out messages and for device IDs went with them. The rules for study days, dates and achievements are still tested, and the isolation test is stricter than before.
- **The test with several devices had a mistake of its own,** and CI found it after the push. To see whether another session had begun, the test read a list that Postgres doesn't renew within a transaction. If it looked too early, it waited in vain and failed. In local runs it had always looked late enough. Now it looks again each time, and it passes whichever session begins first.
- **The same test claimed that no message ever appears on two devices.** It allows that now for two saves in the same microsecond, and for nothing else.
- **The test with a second device that only looks on** counted the message at the end. On a slow connection the message had closed by then, after its 8 seconds. The test now rests the pointer on it, as a student could, and still wants exactly one message with the right text.
- **A helper of the database rules** moved the stored times back while a student was signed in. That counts as a change now, so the helper works without a student, as maintenance does. The rules themselves are the same, and two cover the new functions as well.
- **A second row for one date is allowed now.** The tests require that the date counts once.
- **After travelling west** the squares and counts must end today. The earlier test wanted the later date among them.
- **A server without the functions is asked once after each study save.** Earlier the app stopped asking.

## Not checked

- **Real phones and tablets, Safari and Firefox.** Sizes, touch and time zones were simulated in Edge.
- **A real screen reader.**
- **The hosted database.** It gets the migration only after the owner's approval. Its gateway allows the new header, which was asked without an account.
- **A streak over several real days.** Earlier days were put into the test database.
