# How v1.2.6 was checked

Checked on 28 and 29 December 2026, on a Windows computer with Node 24 and Edge, using made-up records only. The migration ran on an isolated local database and in CI, never on the hosted project. No hosted account was created and no hosted record was read or changed.

Four independent reviews found defects: eight in the first version (`5650a92`), eleven in the second (`0c71b65`), three in the third (`04c3ce2`) and three in the fourth (`864e412`). All were reproduced on the reviewed version, and all have permanent tests. Twice the design itself was the cause, so that part was replaced instead of patched: [messages](#what-was-simplified) after the second review and the [recording of achievements](#fourth-review) after the fourth.

| Check | Result |
| --- | --- |
| Types and lint | No type errors. No lint errors and 5 known warnings |
| Unit tests | 344 of 344 |
| [Browser suite](../../OPERATIONS.md#which-checks-run-where) on the production build | 149 of 149, one of them only when repeated: its browser had not closed in time on the overloaded computer. Alone, that test passed 10 of 10 times |
| Database rules | 338 of 338. The database lint found nothing |
| Several devices at the same moment | 39 of 39, see [waiting](#waiting) |
| [Achievements when devices save in every order](#every-order) | 115 of 115 fixed cases, and 48 random runs that agree with a model |
| Subject catalogue, backup tool, runtime package audit | Passed, no known vulnerabilities |
| The app in a browser with the real database functions | 8 of 8: ratings, a task and a paper, lost answers, two writing devices in both orders, two time zones there and back, and late answers after a change of account |
| v1.2.4 and v1.2.5 with the changed database | Both work as before. They send no time zone, so their ratings count as study in UTC. What they reach is recorded, and it stays when they reverse the rating |
| A save that the database refuses at its very last step, with v1.2.4, v1.2.5 and v1.2.6 | The app says that it couldn't confirm the change and shows the stored rating again. Nothing was stored, and the next attempt worked |
| Existing signed-in journeys with the changed database | 9 of 9 |
| The migration on a database that already holds a student's records | 11 of 11. Every existing row stayed the same. Earlier achievements were recorded with their own times and not announced |
| Undoing the migration and bringing it back | 22 of 22 steps, see [below](#undo-and-recovery) |
| Update from v1.2.4 through v1.2.5, from v1.2.5, and from v1.2.4 directly | All three worked for a signed-in student. Sign-in, theme, records and typed text in a second tab were kept. No earlier achievement was announced |
| Update of an installed v1.2.5, on local copies | Worked. All 51 stored files came from the new build |
| Size compared with v1.2.5 | 3.1 KB more to download, compressed |

Everything that uses the database was repeated on the final version of the migration. The browser suite and the update tests work with made-up answers instead of a database. They were run again for the new design. The app itself has not changed since the corrections of the second review, and its build is the same byte for byte.

## Fourth review

The reviewed version recorded achievements right before a change could take them away, or when a device asked. Both looked while other changes of the student could still be unfinished. Each finding was replayed step by step on a local PostgreSQL database, with a connection for each device and an order that the test sets. With `864e412`, six of these eight cases went wrong. All eight are right now.

| Case | `864e412` | Now |
| --- | --- | --- |
| A rating is being reversed. Meanwhile another one completes ten outcomes, a chapter and a subject, and is saved first | The goal of ten and the subject were never recorded | Everything is recorded, with the time of the save that reached it |
| The same, but the save of the tenth had started before the reversal | The goal of ten was never recorded | Recorded |
| The same, but the reversal is saved first, so there never were ten | Not recorded, as it should be | The same |
| Two devices delete the last two open outcomes of a chapter | Chapter and subject were credited to the earlier rating | Credited to the deletion that was saved last |
| A chapter is being deleted and has to wait half-way. Meanwhile another outcome becomes the tenth | The goal of ten was credited to the deletion | Credited to the rating |
| A subject is deleted, and another device deletes an outcome in it | PostgreSQL found a deadlock and refused to delete the subject after 1.0 second | Both go through, after 59 and 4 ms |
| A subject is deleted, and another device reverses a rating in it | Both went through, after 595 and 526 ms | Both go through, after 40 and 6 ms |
| A subject is deleted while the table of achievements is locked | Four attempts to record, 2.0 seconds | One attempt, 0.5 seconds |

The [design page](MIGRATION.md#how-achievements-are-recorded) explains the new design, why its order is the real one, and which [other designs](MIGRATION.md#other-designs-that-were-tried) were tried.

### Defects of our own

Three more turned up in our own checks. No review had mentioned them.

- **The migration could stop a student's work.** It took its tables one after the other, in the opposite order of a subject deletion. Replayed statement by statement, a student's deletion was refused after 1.0 second. The migration and the undo script now take all tables at once or none. In the same replay, both now go through in less than half a second.
- **The calculation of the achievements could take seconds after a large import.** PostgreSQL looks at the size of its tables only now and then, and until then it plans for what they held before. With 3,000 outcomes in tables that it believed to be almost empty, it compared every outcome with every rating. One calculation took up to 7 seconds with `864e412`. At the last step of a save, no time limit would have ended it. The calculation can't be planned that way any more and took 10 to 40 ms in the same state. A permanent test wants such a save in less than half a second, and it fails with the old calculation.
- **A failed recording gave its lock back too early.** This was in the first version of the new design (`cd7ec9e`), which no review has seen. The lock was taken in the part of the function that catches errors, and PostgreSQL gives back what such a part has locked when it fails. So the next change no longer waited for this one and could still count a rating that was being reversed. In the replay nine, eight and nine confident outcomes were saved, and the goal of ten was recorded. The lock now has a part of its own and stays until the change is visible. Two permanent tests fail with the earlier version.

### Every order

- **Fixed cases.** Two changes are put into every order in which they can start and be saved: a rating and a reversal, the last two outcomes, papers or days, two deletions or moves, a study save and a change of the syllabus, an import, and a subject that is archived, restored or deleted. Other cases undo, cancel, refuse or repeat a change, delete the whole account, lock the table of achievements, use two accounts, or start from the records of an existing student. One device sends no time zone, like the older versions.
- **What takes part.** 15 kinds of changes have to wait for the last step of another one. 7 kinds don't.
- **Random runs.** Five devices make 40 changes each in a random order, and some are undone. A trigger that exists only in the test writes down the order in which the changes were really saved. A simple model replays them one by one and works out which achievements must exist, and with which times. The database agreed in all 48 runs. Meanwhile another connection checked again and again that no goal was true in the saved records and missing in the list.

## Cost of recording

Measured on the local database without a network, for a very large workspace: 1,900 to 3,900 outcomes, 300 papers and five years of daily study. The three versions took turns for three rounds. Typical and longest time in milliseconds. These are observations on one computer, not guarantees.

| Change | v1.2.5 | `864e412` | Now |
| --- | --- | --- | --- |
| Confident rating | 7 / 17 | 7 / 37 | 18 / 36 |
| Reversal | 7 / 26 | 21 / 48 | 18 / 47 |
| Other rating | 6 / 17 | 7 / 20 | 7 / 19 |
| New paper | 7 / 10 | 8 / 29 | 19 / 34 |
| Deleted paper | 9 / 14 | 27 / 84 | 22 / 62 |
| New name for an outcome | 9 / 43 | 42 / 101 | 7 / 10 |
| Moved outcome | 8 / 21 | 36 / 116 | 19 / 41 |
| 200 new outcomes | 38 / 62 | 33 / 80 | 42 / 221 |
| Archived or restored subject | 7 / 18 | 31 / 38 | 24 / 30 |
| Deleted chapter with 25 outcomes | 12 / 218 | 41 / 70 | 33 / 68 |
| Deleted subject with 1,250 outcomes | 143 / 180 | 254 / 452 | 186 / 238 |
| Rating in another subject while that one is being deleted | 18 / 143 | 11 / 28 | 40 / 289 |
| Three devices that save confident ratings without a pause | 9 / 46 | 9 / 41 | 80 / 159 |
| Eight devices that do the same | 12 / 56 | 13 / 126 | 173 / 534 |

With 300 outcomes, 40 papers and 200 study days, a confident rating took 11 to 14 ms (v1.2.5: 7 to 9), a reversal 11 to 14 ms (6 to 8) and a new paper 12 to 16 ms (7 to 8). The longest was 37 ms (v1.2.5: 64).

Confident ratings and new papers cost more than with `864e412`, because they are recorded at once now. Reversals and most changes to the syllabus typically cost less. Only devices that save at the same moment have to wait for each other, and the app never sends two saves at once itself. The first save of a day took 37 to 41 ms (v1.2.5: 17 to 19), and the summary typically 28 ms. In all measurements and tests, no change of a student was refused because of achievements or streaks.

The migration took 0.3 to 0.6 seconds for 100 made-up students with 33,000 outcomes and chapters and 24,000 ratings, and up to 2.2 seconds while other tests were running. PostgreSQL had looked at the size of its tables before some of these runs and not before others. Each time it recorded exactly what their records show, more than 800 achievements.

## Third review

Achievements were only worked out when a device asked for the summary. Until then they existed only as the records that had earned them. All three findings follow from that, or from trusting a time in those records. The reviewed version failed 12 of the 17 checks that were added. All 17 pass, also after the change of the design.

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
| The table of achievements is locked | Saves unaffected, but a reversal lost the achievement | Every change goes through after about half a second. What it reached is recorded later. If its evidence is gone by then, it is lost, see [the limits](MIGRATION.md#if-recording-fails) |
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
| 8. Two saves on the same date | The second one waited 3 seconds. When the first one was undone, the study day was lost | The second one doesn't wait (23 to 95 ms) and keeps its day, whether the first one is stored or undone |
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
| 4. A failed achievement removed the study day | The day is stored first, on its own. Achievements follow at the end of the save, and a failure there leaves the day alone |
| 5. An old summary stayed on screen | It is dropped, and another one is requested after every study save |
| 6. "Today" meant different things after travelling west | All places use today's own date |
| 7. Work on deleted or archived material counted | It doesn't |
| 8. Streaks of the last account stayed in memory | Removed at once. A late answer changes nothing |

The two corrections of operation are unchanged: `backup status` judges only the newest backup by its own content, and the undo script gives up after a limited wait.

## What was simplified

After the second review, the messages got a simpler design. The version before gave each achievement to one device. For that the browser made claims, and the database kept a starting point, device IDs and a mark for each message handed out. Each of these could fail, come late, or outlive the visit it belonged to.

Nothing is handed out any more. An achievement is stored with the time of the save that earned it, and a tab celebrates those with the time of one of its own saves. Everything else is reading, which can fail or repeat without consequences. The app has one function to call instead of two, and it takes no inputs. Its code for streaks and achievements went from 433 to 276 lines.

The database part shrank as well, to 175 lines, and has grown again since: 301 lines with 7 functions and 12 triggers. That is the price for recording every achievement at the right moment. A lock for each account, dropped after the second review, came back after the fourth. It has another task now and another place: it puts the changes in order, as the last step of each. Messages don't depend on it.

## Waiting

Measured in repeated runs on the local database, with real connections that were held open on purpose. These are observations, not guarantees.

| While a save runs | The save took | Result |
| --- | --- | --- |
| Another save on the same date is still open, then stored or undone | 23 to 95 ms | The day is kept either way |
| The rating reversed while the subject is being deleted on another device | The deletion took 51 to 89 ms | Both are stored |
| The whole table of achievements is locked | 508 to 534 ms | The change is stored. What it reached is recorded later |
| The whole table of study days is locked | 1,517 to 1,520 ms | The save is stored without its day. The next study save on that date adds it. If there is none, the day stays missing |
| Another device stops at its last step and stays there | 3,013 to 3,025 ms | The save is stored, and what it reached is recorded later. The app can't cause this, because nothing it does lies between that step and the end of a save |

Ten connections at once stored 200 ratings, 8 papers and 8 tasks of one student. They made one study day. Every achievement was stored once, and one of the ten could announce it.

The time of a save is exact to the microsecond. Two devices that save in the same one can't be told apart, so both show the message. The connections of the tests run in step on one computer, so it happened to them now and then.

## Undo and recovery

The rehearsal used a made-up student with a streak of seven days. While one table was busy, the undo gave up after 5.1 seconds. Nothing had changed, and the other tables could be used all the time. The undo then removed all 12 triggers and 7 functions. Days and achievements stayed the same to the letter, ratings were still saved, and a second undo changed nothing. While the feature was off, the student completed a subject.

A copy of the migration brought back exactly the same functions, rules, columns and triggers. The subject was recorded with the time of its last rating. The streak of seven days was there again, the next day made it eight, and every achievement had kept its time. On a database without the feature, the migration and its copy ran one after the other with the same result.

## Faults put in on purpose

A copy of the migration was broken on purpose, one fault at a time, and the tests had to notice:

| Where | Faults | Noticed by |
| --- | --- | --- |
| Recording achievements and its order | 31 | Changes in every order: all 31 |
| Several devices at the same moment | 9 | The older test for that: all 9 |
| What counts, dates, streaks and separation of accounts | 36 | The database rules: all 36 |

The unchanged migration passed each time. Two faults were also tried with the random runs alone. They noticed that the lock was missing, but not that only reversals were left out of the order. For that the fixed cases are needed.

The app has not changed since the corrections of the second review. Its 38 faults were tried then, and the tests caught all of them.

## Changed tests

For the fourth review:

- **Two devices whose saves overlap** could leave an achievement without a message. The test allowed that. Now every achievement must be announced.
- **An achievement that needs two overlapping saves** has the time of the one that is saved last. The tests wanted the later start before, which only a look at both could tell.
- **A save while the table of achievements is locked** didn't touch that table before. Now it does, so the test wants a warning in the log, the stored rating, and the achievement later with the right time. A reversal at that moment must no longer cost the subject that was completed before.
- **Another device that is recording** has now reached its last step in the test. Before, it had an unfinished summary open.
- **The database rules** run in one transaction that is undone at the end, so a last step would never come. They ask for it after each statement. The rule that a save alone records nothing became the opposite.
- **The migration on existing records** was expected to add no rows. It now adds their achievements and nothing else.
- **The new random runs** each had to reach more than five achievements, or prove too little. One run reached exactly five by chance and failed, although the database was right. The bar is the same, but all runs have to reach it together, on average.
- **The new test for a large import** noticed slow calculations only sometimes, depending on what had run before in the same database. It now imports as a student whom PostgreSQL's statistics don't know yet. It tries a plan from before the import, a new one, and one without each kind of join. This way it noticed both slow forms every time.
- **The test with several devices** looked for waiting sessions in all databases of the server. Run in three databases at once, it could take a session of another run for its own and fail. A waiting session in another database, put there on purpose, had the same effect. Now only its own database counts.

Before that:

- **Tests for "no message" were too easy.** They kept trying until a message had disappeared, so they could pass although one had been shown. Now they look once, after a moment. With this stricter check they still pass.
- **The database test for streaks was rewritten,** because most of the functions it tested are gone. Checks for the starting point, for handing out messages and for device IDs went with them. The rules for study days, dates and achievements are still tested, and the isolation test is stricter than before.
- **The test with several devices had a mistake of its own,** and CI found it after the push. To see whether another session had begun, the test read a list that Postgres doesn't renew within a transaction. If it looked too early, it waited in vain and failed. Now it looks again each time, and it passes whichever session begins first.
- **The same test claimed that no message ever appears on two devices.** It allows that now for two saves in the same microsecond, and for nothing else.
- **The test with a second device that only looks on** counted the message at the end. On a slow connection the message had closed by then, after its 8 seconds. The test now rests the pointer on it, as a student could, and still wants exactly one message with the right text.
- **A helper of the database rules** moved the stored times back while a student was signed in. That counts as a change now, so the helper works without a student, as maintenance does.
- **A second row for one date is allowed now.** The tests require that the date counts once.
- **After travelling west** the squares and counts must end today. The earlier test wanted the later date among them.
- **A server without the functions is asked once after each study save.** Earlier the app stopped asking.

## Not checked

- **Real phones and tablets, Safari and Firefox.** Sizes, touch and time zones were simulated in Edge.
- **A real screen reader.**
- **The hosted database.** It gets the migration only after the owner's approval. Its gateway allows the new header, which was asked without an account. The times above come from a local computer, so they say nothing about the hosted one.
- **A streak over several real days.** Earlier days were put into the test database.
