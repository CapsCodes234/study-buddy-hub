# How v1.2.6 was checked

Checked on 28 December 2026, on a Windows computer with Node 24 and Edge, using made-up records only. The migration ran on an isolated local database and in CI, never on the hosted project. No hosted account was created and no hosted record was read or changed.

| Check | Result |
| --- | --- |
| Types and lint | No type errors. No lint errors and 5 known warnings |
| Unit tests | 296 of 296, 31 of them new |
| [Browser suite](../../OPERATIONS.md#which-checks-run-where) on the production build | 130 of 130, 25 of them new. The header was changed afterwards, see below. The final code passed all 130 in CI and on its preview |
| Database rules | 280 of 280, 82 of them new |
| Eight devices of one student at once | 200 ratings, 8 papers and 8 tasks made one study day. Each achievement was stored once and given to one device |
| Subject catalogue, backup tool, runtime package audit | Passed, no known vulnerabilities |
| The app in a browser with the real database functions | Passed: a streak of seven days, two devices, a second account in the same browser, and a finished task |
| v1.2.4 with the changed database | Works as before, and its ratings count as study |
| Existing signed-in journeys with the changed database | 9 of 9 |
| Undoing the migration | The script ran and refused a second run. All 198 earlier database tests passed |
| Update from v1.2.4 through v1.2.5, and from v1.2.4 directly | Both worked for a signed-in student. Sign-in, theme, records and typed text in a second tab were kept. No earlier achievement was announced |
| Update of an installed v1.2.4, on local copies | Worked. All stored files came from the new build |
| Manifest and reminder worker | Identical to v1.2.4 |
| Size compared with v1.2.5 | 3.4 KB more to download, compressed |

With 100 students and five years of daily study in the local database, a summary took about 5 ms and recording achievements for 1,500 outcomes about 5 ms. Recording a day added less than 1 ms to later ratings of that day.

## Faults put in on purpose

Fourteen faults were put into the migration, for example counting imports, ending a streak at midnight or letting guests in. The tests caught 13. The last one, a streak achievement that ignored missed days, led to one more test, which catches it.

## Problems found and fixed

- **An unknown state was treated as "no list".** While the account's achievements were still loading, the app would have used the browser's list. A new unit test found it.
- **The header wrapped to three rows** on phones up to 355 pixels wide, and in CI, where letters are wider, on tablets too. Now the app's name gives way instead. The test also checks wider letters, and it fails with the earlier layout.
- **Tick marks in the 30-day view** were visible to screen readers. They are hidden now.

The first CI run of this version failed because of the header. Its database, concurrency and unit tests passed.

## Not checked

- **Real phones and tablets, Safari and Firefox.** Sizes, touch and time zones were simulated in Edge.
- **A real screen reader.**
- **The hosted database.** It gets the migration only after the owner's approval.
- **A streak over several real days.** Earlier days were put into the test database.
