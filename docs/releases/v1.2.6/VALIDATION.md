# How v1.2.6 was checked

Checked on 28 and 29 December 2026, on a Windows computer with Node 24 and Edge, using made-up records only. The migration ran on an isolated local database and in CI, never on the hosted project. No hosted account was created and no hosted record was read or changed.

Five independent reviews found defects: eight in the first version (`5650a92`), eleven in the second (`0c71b65`), three in the third (`04c3ce2`), three in the fourth (`864e412`) and one in the fifth (`f48ab7e`), together with a gap in the tests that had hidden it. The [sixth](#sixth-review) (`54f857f`) found no defect in ordinary use. It named one dependency that isn't needed and two statements that promised too much. All defects were reproduced on the reviewed version, and all have permanent tests. Twice the design itself was the cause, so that part was replaced instead of patched: [messages](#what-was-simplified) after the second review and the [recording of achievements](#fourth-review) after the fourth. The [fifth](#fifth-review) kept that design and extended it to study days.

| Check | Result |
| --- | --- |
| Types and lint | No type errors. No lint errors and 5 known warnings |
| Unit tests | 344 of 344 |
| [Browser suite](../../OPERATIONS.md#which-checks-run-where) on the production build | 149 of 149, one of them only when repeated: its browser had not closed in time on the overloaded computer. Alone, that test passed 10 of 10 times |
| Database rules | 344 of 344. The database lint found nothing |
| Several devices at the same moment | 39 of 39, see [waiting](#waiting) |
| [Study days and achievements when devices save in every order](#every-order) | 276 of 276 fixed cases. 32 longer and 1,080 shorter random runs agree with an independent model |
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

Everything that uses the database was repeated on the final version of the migration. The app itself has not changed since the corrections of the second review, and its build is the same byte for byte. So the browser suite and the update tests, which work with made-up answers instead of a database, were not repeated on this computer after the fifth review. Their results are those of `f48ab7e`.

## Sixth review

The sixth review found the order of study days and achievements sound. It named one dependency that isn't needed and two statements in these documents that promised too much, and it asked for a stricter check on the hosted project. The owner has accepted the dependency, and the best effort when a change doesn't get its turn, for the controlled student pilot. Both are exceptions, not guarantees. **Only documents have changed since the reviewed version `54f857f`.** The migration, the undo script, the app, the tests, the packages and the build settings are the same byte for byte, so the results on this page still apply.

| Finding | What the documents say now |
| --- | --- |
| A rating depends on both tables of outcomes, although it belongs to one of them | [What each save needs](MIGRATION.md#waiting), and what it costs if the shared table is locked. The permanent tests don't cover this case. It was measured separately |
| A change is judged without the order after every error that is caught while it takes its turn, not only after three seconds | [Three things that can go wrong](MIGRATION.md#if-recording-fails), and which of them undoes the student's work |
| Nothing settles which of the two PostgreSQL aborts if an account is deleted during a save | [Either can be hit](MIGRATION.md#waiting) |
| In the check on the hosted project, one kind of save could have hidden a fault in another | [Each kind](MIGRATION.md#the-signed-in-check) is the first study save of an account of its own |

To make sure that the new wording is true, this was tried on local copies of the database, with v1.2.5 as well where possible. These are observations in constructed cases:

| Case | Result |
| --- | --- |
| The rating of the student's own outcome is changed while something has locked the shared table `syllabus_nodes` as a whole | Stored after 1,008 ms, its achievement recorded, its study day missing. With `f48ab7e` the same |
| PostgreSQL finds a deadlock while a save waits for its turn | The error (`40P01`) is caught. The save is stored after 1.0 second with a study day that was judged without the order. Its achievements are missing at first |
| An account is deleted while a save is still writing and then needs the account as well. The save had waited first | PostgreSQL aborted the save after 1.0 second, and nothing of it was stored. The deletion went on. With v1.2.5 the same |
| The same, but the deletion had waited first | PostgreSQL refused the deletion after 1.0 second. The save was stored. With v1.2.5 the same |

The signed-in check for the hosted project was rehearsed on the local stack, with the unchanged code of the app and the time zone `Pacific/Kiritimati`. A rating, a marked paper and a finished task were each the first study save of a made-up account. All three were stored with 30 December while it was still 29 December in UTC, and the summary said the same. Two faults put in on purpose were noticed: a time zone that gets lost on the way, and another kind of save that comes first. With the lost time zone, the number in the app still looked right. Two of the five runs had to be repeated: once the local tools answered too slowly, and once the made-up task had the wrong date.

The migration was also applied with the line endings of a Windows checkout. It made exactly the same functions and triggers.

## Fifth review

With `f48ab7e` a save decided whether it was study while it wrote the work, and only then took its turn. If another device changed the same subject or outcome in between and was saved first, that answer was out of date. The achievements, worked out later under the lock, followed the real order. So the two could contradict each other.

This was replayed on a local PostgreSQL database in 56 overlaps: a changed rating, a first rating, a paper or a task on one device, a change of the same subject or outcome on the other, both ways round, and also with one of the two undone. The student had studied for six days, and the save was the last open outcome where there was one. In each case both had finished their work before either was saved.

| Meanwhile, and saved before the study | `f48ab7e` | Now |
| --- | --- | --- |
| The subject is archived | The day and the streak of seven were recorded, although the work didn't count any more | Neither. No achievement either |
| The subject is deleted | The same | The same |
| The outcome is turned into a chapter | The same | The same |
| The subject is restored | Ten outcomes, chapter and subject were recorded, but not the day and the streak | All of it, with the time of the study save |
| Anything that is undone, or saved after the study | Right | Right |

12 of the 56 overlaps were wrong. All 56 are right now. A changed rating and a finished task can't overlap with the deletion of their subject in this way, because both need the same record. PostgreSQL then lets one wait for the other.

The cause was the same for ratings, papers and tasks: the state of the subject and the outcome was looked at too early. Now the triggers look at the change alone, and everything else is decided [at the last step](MIGRATION.md#how-study-days-and-achievements-are-recorded).

### Why the tests had missed it

- **The model took the recorded study days as given.** It worked out achievements from them, so a wrong day looked right. Now the days are only compared. The model sees the committed changes in their real order, with the server's time and the time zone of the request. From these it works out which saves were study, their dates in JavaScript's own calendar, the current and the best streak, the last 7 and 30 days, all achievements, and which save reached each.
- **The cases with an archived subject used another one.** There are 144 cases now in which the same subject or outcome changes, and random runs in which this happens all the time.
- **The deletion of an account recorded nothing new.** The test reversed the only confident rating. Now a new study day and a new achievement want to be recorded while the deletion is waiting. The test checks that the save really waits for the account, the exact warnings, the saved work, and that nothing is left when the account is gone.

The same 286 cases were run with `f48ab7e`, and 53 fail. 33 of them show the reported defect. In one more, a save that had wrongly been left out never waited for its turn, although its result was right. Four are random runs, where it depends on chance. The other 15 want what is new: a locked table costs only what needs it, and a change tries once (9), a new day and a new achievement meet the deletion of the account (3), a date is stored only once and credited to the first save (2), and a task that is finished and reopened in one step is no study (1).

In 280 short random rounds, one device studies, another one archives, restores or deletes the same subject, and a third does anything. `f48ab7e` had 37 rounds with a study day too many or missing, 3 with an achievement of another time, and 12 in which only another save was credited with the day. The new version agreed with the model in all 280, and in 800 more.

### Found by our own checks

- **The revised tests hid a fault at first.** To write down the real order, their log used the lock of the account. So a change that had forgotten to take its turn still seemed to wait, and three of the [faults put in on purpose](#faults-put-in-on-purpose) went unnoticed. The log has a lock of its own now, and all three are caught.
- **A table that only the study day needs could cost the achievements.** If something had locked it as a whole, the new version took that for a locked account and didn't try to record them. It now waits for the tables first.
- **A table that a save doesn't need could cost its study day.** The first complete version of this correction (`0d943c5`) looked at ratings, papers and tasks for every save. If something had locked the papers as a whole, a rating lost its study day, which didn't happen with `f48ab7e`. No review has seen that version. It came up when the accepted limits were compared with the code. Now each save looks only at the tables of its own kind of work, and eleven new cases lock tables of the other kinds in turn. One dependency that isn't needed is left, see [the sixth review](#sixth-review).
- **The deletion of an account and a save can end in a deadlock.** In the tested case, the deletion had already waited for most of a second when the save came to its last step. The deletion ended with an error and had to be repeated, and the save was stored with everything it reached. That it hits the deletion [isn't guaranteed](#sixth-review). This was so with `f48ab7e` too, but only for a new achievement on a date that counted already. Students can't delete accounts in the app.

## Fourth review

The reviewed version recorded achievements right before a change could take them away, or when a device asked. Both looked while other changes of the student could still be unfinished. Each finding was replayed step by step on a local PostgreSQL database, with a connection for each device and an order that the test sets. With `864e412`, six of these eight cases went wrong. All eight are right now. The times are from the check of `f48ab7e`.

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

The [design page](MIGRATION.md#how-study-days-and-achievements-are-recorded) explains the new design, why its order is the real one, and which [other designs](MIGRATION.md#other-designs-that-were-tried) were tried.

### Defects of our own

Three more turned up in our own checks after the fourth review. No review had mentioned them.

- **The migration could stop a student's work.** It took its tables one after the other, in the opposite order of a subject deletion. Replayed statement by statement, a student's deletion was refused after 1.0 second. The migration and the undo script now take all tables at once or none. In the same replay, both now go through in less than half a second.
- **The calculation of the achievements could take seconds after a large import.** PostgreSQL looks at the size of its tables only now and then, and until then it plans for what they held before. With 3,000 outcomes in tables that it believed to be almost empty, it compared every outcome with every rating. One calculation took up to 7 seconds with `864e412`. At the last step of a save, no time limit would have ended it. The calculation now tells PostgreSQL to avoid that kind of plan, and it took 10 to 40 ms in the same state. That steers PostgreSQL, it doesn't forbid the plan. A permanent test wants such a save in less than half a second, also with other plans, and it fails with the old calculation. That is no upper limit for every import or for the hosted database.
- **A failed recording gave its lock back too early.** This was in the first version of the new design (`cd7ec9e`), which no review has seen. The lock was taken in the part of the function that catches errors, and PostgreSQL gives back what such a part has locked when it fails. So the next change no longer waited for this one and could still count a rating that was being reversed. In the replay nine, eight and nine confident outcomes were saved, and the goal of ten was recorded. The lock now has a part of its own and stays until the change is visible. Two permanent tests fail with the earlier version.

### Every order

- **Fixed cases.** Two changes are put into every order in which they can start and be saved: a study save and a change of the same subject or outcome, a rating and a reversal, the last two outcomes, papers or days, two deletions or moves, an import, and a subject that is archived, restored or deleted while the student studies another one. Other cases undo, cancel, refuse or repeat a change, save across midnight, delete the whole account, lock whole tables, use two accounts, or start from the records of an existing student. One device sends no time zone, like the older versions.
- **What takes part.** 15 kinds of changes have to wait for the last step of another one. 8 kinds don't.
- **Random runs.** Five devices make 40 changes each in a random order, and some are undone. In shorter rounds, three devices go through their steps in an order that the test draws. A trigger that exists only in the test writes down the order in which the changes were really saved, with a lock of its own. The model replays them one by one. The database agreed in all 32 longer runs and in all 1,080 shorter rounds. Meanwhile another connection checked again and again that no goal was true in the saved records and missing in the list.

## Cost of recording

Measured on the local database without a network. The three versions took turns after every single change, and everything was measured in three runs. Whatever else the computer was doing therefore hit all of them alike. It was in ordinary use. Typical and longest time in milliseconds. These are observations on one computer, not guarantees.

An ordinary workspace with 300 outcomes, 40 papers and 200 study days:

| Change | v1.2.5 | `f48ab7e` | Now |
| --- | --- | --- | --- |
| First study save of a date, not confident | 6 / 8 | 10 / 19 | 7 / 10 |
| First study save of a date, confident | 7 / 20 | 11 / 24 | 11 / 25 |
| Confident rating | 7 / 55 | 11 / 46 | 10 / 39 |
| Reversal | 6 / 26 | 10 / 18 | 9 / 21 |
| New paper | 6 / 10 | 10 / 15 | 9 / 13 |

A very large one with 1,900 to 3,900 outcomes, 300 papers and five years of daily study:

| Change | v1.2.5 | `f48ab7e` | Now |
| --- | --- | --- | --- |
| First study save of a date, not confident | 8 / 33 | 20 / 109 | 13 / 62 |
| First study save of a date, confident | 7 / 27 | 17 / 58 | 18 / 75 |
| Confident rating | 9 / 96 | 22 / 119 | 16 / 70 |
| Reversal | 8 / 17 | 20 / 68 | 17 / 59 |
| New paper | 8 / 41 | 21 / 51 | 17 / 48 |
| Deleted paper | 8 / 42 | 22 / 109 | 17 / 64 |
| Moved outcome | 7 / 59 | 18 / 45 | 14 / 31 |
| 200 new outcomes | 20 / 56 | 38 / 77 | 32 / 111 |
| Archived or restored subject | 8 / 18 | 21 / 36 | 17 / 35 |
| Deleted chapter with 25 outcomes | 15 / 21 | 29 / 99 | 24 / 70 |
| Deleted subject with 1,250 outcomes | 141 / 218 | 162 / 432 | 175 / 308 |
| Other rating on a date that counts already | 9 / 56 | 10 / 96 | 10 / 61 |
| New name for an outcome | 8 / 43 | 8 / 34 | 8 / 30 |
| Rating in another subject while a large one is being deleted | 29 / 332 | 62 / 129 | 56 / 109 |
| Three devices that save confident ratings without a pause | 10 / 100 | 63 / 165 | 58 / 276 |
| Eight devices that do the same | 13 / 65 | 175 / 484 | 139 / 308 |
| Eight devices at once with the first saves of a date | 11 / 29 | 110 / 416 | 34 / 276 |

Turn by turn, a change that takes part in recording typically took 1 to 4 ms longer than in v1.2.5 in the ordinary workspace and 6 to 11 ms in the very large one. Deleting a subject with 1,250 outcomes took about 30 ms longer. Against `f48ab7e`, also turn by turn, every kind of change typically took as long or less. Other ratings and new names show no clear difference between the versions, and the new triggers add nothing to the deletion of a whole account.

Devices that save at the same moment wait for each other. That is the price of the right order, and the app never sends two saves at once itself. The longest wait of eight devices that save without a pause was 0.3 seconds. The summary typically took 8 ms in the ordinary workspace and 21 ms in the very large one. In all measurements and tests, no change was refused because of achievements or streaks. The one exception is the [deletion of an account](MIGRATION.md#waiting) that a test provokes on purpose.

The migration recorded exactly what the records of 100 made-up students show, more than 800 achievements from 33,000 outcomes and chapters and 24,000 ratings. It took 0.3 and 0.6 seconds when PostgreSQL knew the size of its tables, and 2.0 and 2.3 when it didn't.

None of this gives an upper limit for a complete import, for a request to the hosted database, or for every plan that PostgreSQL can choose.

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
| 8. Two saves on the same date | The second one waited 3 seconds. When the first one was undone, the study day was lost | The second one waits only while the first one is at its last step, normally for milliseconds. It keeps its day, whether the first one is stored or undone |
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
| 4. A failed achievement removed the study day | The day is stored in a part of its own, and a failure of the achievements leaves it alone. The other way round it is the same |
| 5. An old summary stayed on screen | It is dropped, and another one is requested after every study save |
| 6. "Today" meant different things after travelling west | All places use today's own date |
| 7. Work on deleted or archived material counted | It doesn't, also when it is archived or deleted at the same moment |
| 8. Streaks of the last account stayed in memory | Removed at once. A late answer changes nothing |

The two corrections of operation are unchanged: `backup status` judges only the newest backup by its own content, and the undo script gives up after a limited wait.

## What was simplified

After the second review, the messages got a simpler design. The version before gave each achievement to one device. For that the browser made claims, and the database kept a starting point, device IDs and a mark for each message handed out. Each of these could fail, come late, or outlive the visit it belonged to.

Nothing is handed out any more. An achievement is stored with the time of the save that earned it, and a tab celebrates those with the time of one of its own saves. Everything else is reading, which can fail or repeat without consequences. The app has one function to call instead of two, and it takes no inputs. Its code for streaks and achievements went from 433 to 276 lines.

The database part shrank as well, to 175 lines, and has grown again since: 386 lines with 9 functions and 11 triggers. That is the price for recording every study day and achievement at the right moment. A lock for each account, dropped after the second review, came back after the fourth. It has another task now and another place: it puts the changes in order, as the last step of each. Messages don't depend on it.

## Waiting

Measured in repeated runs on the local database, with real connections that were held open on purpose. These are observations, not guarantees. What the limits mean is explained in the [design](MIGRATION.md#waiting).

| While a save runs | The save took | Result |
| --- | --- | --- |
| Another save on the same date is at its last step | As long as that one still needs | One study day, stored once |
| The whole table of achievements is locked | 509 to 588 ms | The change is stored, and so is its study day. What it reached is recorded later |
| The table of study days is locked as a whole, or another one that only the day needs | 1,008 to 1,054 ms | The save is stored without its day, and its other achievements are recorded. The next study save on that date adds the day. If there is none, it stays missing |
| The shared table of outcomes is locked while the rating of the student's own outcome is changed | 1,008 ms | The same. The rating [wouldn't need this table](MIGRATION.md#waiting), but the check does |
| A table of another kind of work is locked | 6 to 553 ms | The day and its streak are recorded. If the other achievements need that table, they follow later |
| A table is locked that the day and the achievements both need, such as that of the outcomes while a rating is changed | about 1,510 ms | The save is stored, and both follow later |
| Somebody is deleting the account | 515 to 519 ms if a day or an achievement is new, otherwise about 10 ms | In the tested order the save is stored, which [isn't guaranteed](#sixth-review). If the deletion is undone, the next save adds the day and a summary the achievements |
| Another device stops at its last step and stays there | 3,047 ms | The save is stored with its study day, judged by what could be seen. What else it reached is recorded later |

Each of these tables was locked in turn for five kinds of saves, with `f48ab7e` as well. The new version recorded every study day that `f48ab7e` recorded and never waited clearly longer.

The last case in the table was made on purpose by holding a device at that step. It can't be ruled out in ordinary use, because a long queue of changes, a busy server or a slow disk can take three seconds as well. In all measurements here the longest wait of a queue was far below that, see [the cost](#cost-of-recording). How often it happens in production isn't known.

Ten connections at once stored 200 ratings, 8 papers and 8 tasks of one student. They made one study day. Every achievement was stored once, and one of the ten could announce it.

The time of a save is exact to the microsecond. Two devices that save in the same one can't be told apart, so both show the message. The connections of the tests run in step on one computer, so it happened to them now and then.

## Undo and recovery

The rehearsal used a made-up student with a streak of seven days. While one table was busy, the undo gave up after 5.1 seconds. Nothing had changed, and the other tables could be used all the time. The undo then removed all 11 triggers and 9 functions. Days and achievements stayed the same to the letter, ratings were still saved, and a second undo changed nothing. While the feature was off, the student completed a subject.

A copy of the migration brought back exactly the same functions, rules, columns and triggers. The subject was recorded with the time of its last rating. The streak of seven days was there again, the next day made it eight, and every achievement had kept its time. On a database without the feature, the migration and its copy ran one after the other with the same result. What a student reaches and loses again while the functions are gone can't be brought back, because nothing wrote it down.

## Faults put in on purpose

A copy of the migration was broken on purpose, one fault at a time, and the tests had to notice:

| Where | Faults | Noticed by |
| --- | --- | --- |
| Study days, achievements and their order | 62 | Changes in every order: all 62 |
| Several devices at the same moment | 9 | The older test for that: all 9 |
| What counts, dates, streaks and separation of accounts | 43 | The database rules: all 43 |

The unchanged migration passed each time. Among the new faults are a study day that is decided with the work or before the turn, without a turn, from the time at the end, or by the first row alone, a second wait for a deleted account, imports, reopened tasks, days that fail together with achievements, and saves that need more tables than their own. Three faults were also tried with the random runs alone. They noticed that the lock was missing and that study days were decided too early, but not that only reversals were left out of the order. For that the fixed cases are needed.

The app has not changed since the corrections of the second review. Its 38 faults were tried then, and the tests caught all of them.

## Changed tests

For the fifth review:

- **Two devices that rate at the same moment** both stored the date, and the tests allowed that. Now it must be stored once if both got their turn. A date that has two rows still counts once.
- **Which save gets the credit for a day** is compared now. Before, only the achievements were.
- **The rules that list triggers and functions** have the new names. The test for the trigger on study days went with that trigger, and the new ones have their own.
- **The cases that wait** look for the lock of the account itself. Before, any lock was enough.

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
- **The hosted database.** It gets the migration only after the owner's approval. Its gateway answers an OPTIONS request without an account that browsers may send the new header. That doesn't show that a signed-in save with it goes through, or that the time zone arrives. [The signed-in check](MIGRATION.md#the-signed-in-check) for that is mandatory before the release and needs the owner's separate approval. So far it was only rehearsed locally. The times above come from a local computer, so they say nothing about the hosted one.
- **A streak over several real days.** Earlier days were put into the test database.
