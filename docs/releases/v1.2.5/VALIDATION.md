# How v1.2.5 was checked

Checked on 28 December 2026, on a Windows computer with Node 24 and Edge, using made-up records only. No hosted account was created and no hosted record was read or changed.

| Check | Result |
| --- | --- |
| Types and lint | No type errors. No lint errors and 5 known warnings |
| Unit tests | 265 of 265, 60 of them new |
| [Browser suite](../../OPERATIONS.md#which-checks-run-where) on the production build | 105 of 105, 11 of them new. See the note below |
| Subject catalogue, backup tool, runtime package audit | Passed, no known vulnerabilities |
| CI on a clean machine | Passed, with 198 database, 3 reminder function and the reminder concurrency tests. The final candidate needed a [second attempt](#the-second-ci-attempt) |
| Update of an installed v1.2.4, on local copies | Worked. All stored files came from the new build, and typed text was kept in a second tab |
| The same update for a signed-in student with 3 subjects | Sign-in, dark theme, records and typed text were kept. No earlier achievement was announced. The next finished chapter was celebrated |
| Manifest and reminder worker | Identical to v1.2.4 |
| Size | 2.7 KB more to download, compressed |

The new tests cover every threshold, chapters that are complete, incomplete, empty or without outcomes, all four deadline cases, subject mastery, failed and repeated saves, corrected papers, changes from another device, two accounts, two tabs, blocked storage, a failed first load, and the message itself in both themes from 320 to 1280 pixels wide.

Five faults were put into the code on purpose. The tests caught four. The fifth, announcing earlier achievements when the first save is faster than the first note, led to one more test, which catches it.

## Failed runs

Three local runs had failures before the clean one: one of the new tests only, and two of the whole suite. They hit different tests each time, all by passing a time limit, while other programs used the computer or several suites ran at once. The two tests that failed in the first whole run then passed five repeats each on both v1.2.4 and v1.2.5. The others passed in the next run. A unit test of the welcome page also passed its time limit once, in the same situation.

One further failure was a missing function in the made-up backend, now added.

## The second CI attempt

*Added after the release.*

The code commit `c44573c` passed CI at the first try. The final candidate `d386757` only added this page, but its first attempt failed: Docker on GitHub's machine couldn't start the test database, because port 54322 was already in use. No database test had run. The other jobs had passed. Only the failed job was repeated, without any change, and it passed. The released commit `999b451` has the same files and passed at the first try.

## Not checked

- **Real phones and tablets, Safari and Firefox.** Sizes and touch were simulated in Edge.
- **A real screen reader.** The tests check the live region, the focus and the accessibility rules.
- **Signed-in use against the hosted project.**
