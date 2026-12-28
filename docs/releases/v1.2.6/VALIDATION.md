# How v1.2.6 was checked

Checked on 28 December 2026, on a Windows computer with Node 24 and Edge, using made-up records only. The migration ran on an isolated local database and in CI, never on the hosted project. No hosted account was created and no hosted record was read or changed.

An independent review of the first version (`5650a92`) found eight defects. All eight were real and were reproduced on that version. All have tests now. The table under [Review findings](#review-findings) lists them.

| Check | Result |
| --- | --- |
| Types and lint | No type errors. No lint errors and 5 known warnings |
| Unit tests | 314 of 314, 18 of them new since the review |
| [Browser suite](../../OPERATIONS.md#which-checks-run-where) on the production build | 139 of 139, 9 of them new since the review |
| Database rules | 320 of 320, 40 of them new since the review. The database lint found nothing |
| Eight devices of one student at once, two more looking on | 200 ratings, 8 papers and 8 tasks made one study day. Each achievement was stored once and given to one device that saved. The other two got nothing |
| Two saves on neighbouring dates at the same moment | Streaks of 7, 14, 30, 60 and 100 days were reached whichever date came first. The saves were held open until they really overlapped |
| Subject catalogue, backup tool, runtime package audit | Passed, no known vulnerabilities |
| The app in a browser with the real database functions | 6 of 6: a streak of seven days, two devices, a first achievement before the first summary, a device that looks on first, a late summary, and a change of account during a request |
| v1.2.4 and v1.2.5 with the changed database | Both work as before, and their ratings count as study |
| Existing signed-in journeys with the changed database | 9 of 9 |
| Undoing the migration and bringing it back | 18 of 18 steps, see below |
| Update from v1.2.4 through v1.2.5, from v1.2.5, and from v1.2.4 directly | All three worked for a signed-in student. Sign-in, theme, records and typed text in a second tab were kept. No earlier achievement was announced |
| Update of an installed v1.2.5, on local copies | Worked. All 52 stored files came from the new build |
| Manifest and reminder worker | Identical to v1.2.4 |
| Size compared with v1.2.5 | 4.5 KB more to download, compressed |

With 100 students and five years of daily study in the local database, a summary took about 5 ms, or about 75 ms when the device reported a new time zone. Recording achievements for 1,500 outcomes took 8 to 22 ms. Later ratings of a day took 1 to 3 ms longer than without the triggers.

## Review findings

"Before" is the reviewed version, "after" the corrected one. The browser tests ran on both builds.

| Finding | Before | After |
| --- | --- | --- |
| 1. The first achievement was lost while the account's list started | The database called it history. In the browser no message appeared while the first summary was on its way | The list starts just before the save. The message appears when the summary arrives, without history |
| 2. A device that looked on took the message | The saving device got nothing. A second tab did the same through the browser's list | It records and takes nothing, in both orders, on devices and in tabs |
| 3. Dates out of order missed their streak | Seven days in a row without the achievement, also with two saves at once | Reached for all five lengths, in either order |
| 4. A failed achievement removed the study day | Six days instead of seven | The day stays, and the next look or study day adds the achievement |
| 5. An old summary stayed on screen | The first summary, requested before a save, replaced the newer state | It is dropped, and another one is requested after every study save |
| 6. "Today" meant different things after travelling west | "Today is done" while the squares showed today as open | All places use today's own date, and a new time zone is noticed while the app is open |
| 7. Work on deleted or archived material counted | A deleted outcome, a chapter, a deleted paper and an archived subject each made a study day | None does, nor does a task of an archived subject |
| 8. Streaks of the last account stayed in memory | Still there after another account signed in, also a request on its way | Removed at once. A late answer changes nothing |

Two problems of operation were corrected too. `backup status` reported "Last opened with your passphrase" for an earlier backup as if it covered the newest one. Now only the newest file itself counts, compared by its content. And the undo script waits a limited time for a busy table.

## Undo and recovery

The rehearsal used a made-up student with a streak of seven days. A busy table stopped the undo after 2.0 seconds and nothing had changed. The undo then removed all 7 triggers and 11 functions. Days and achievements stayed the same to the letter, ratings were still saved, and a second undo changed nothing. A copy of the migration brought back exactly the same functions, rules, columns and triggers. The streak of seven days was there again, the next day made it eight, and no old achievement was announced. On a database without the feature, the migration and its copy ran one after the other with the same result.

## Faults put in on purpose

28 faults were put into the migration, at least one for each finding that concerns the database, for example starting the list after the save or counting only back from today. The tests caught all of them. Twenty more were put into the app. The unit tests caught 18. The other two let an old summary arrive after a save, which only the browser tests noticed. Two unit tests were made stricter and catch them now.

## Problems found and fixed

- **A test that was too easy.** The first test for changing the account reloaded the page in between. Now it stays in the same page.
- **Time zones 25 hours apart** can differ by two dates for an hour a day. The travel test uses zones exactly 24 hours apart.
- **The race test overlapped only by chance** on a busy computer. Now each session waits until the other really holds or awaits the lock.

From the first version: an unknown list of achievements was treated as missing, the header wrapped with wide letters, and tick marks were visible to screen readers.

## Changed tests

Four existing tests expected behaviour that the review found wrong, and were changed. A rating made before the first look at the achievements must now be celebrated, not silenced. A second tab silences a message only if it has shown it. A later date alone no longer means that today is done. The summary is requested after every study save, not only the first of a day.

## Not checked

- **Real phones and tablets, Safari and Firefox.** Sizes, touch and time zones were simulated in Edge.
- **A real screen reader.**
- **The hosted database.** It gets the migration only after the owner's approval.
- **A streak over several real days.** Earlier days were put into the test database.
