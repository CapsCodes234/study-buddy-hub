# How v1.2.4 was checked

Checked on 28 December 2026, on a Windows computer with Node 24 and Edge, using made-up records only. No hosted account was created and the hosted project wasn't contacted.

| Check | Result |
| --- | --- |
| Types and lint | No type errors. No lint errors and 5 known warnings |
| Unit tests | 205 of 205, 15 of them new |
| [Browser suite](../../OPERATIONS.md#which-checks-run-where) on the production build | 94 of 94 at the first try, 12 of them new |
| Subject catalogue and backup tool | Passed |
| Edge with its real installation offer and the real service worker | The card appeared. After Not now and a reload it stayed away, although Edge offered again |
| Update of an installed v1.2.3, on local copies | Worked. Typed text was kept, also in a second tab |
| Manifest and reminder worker | Identical to v1.2.3 |

The new browser tests cover the delay, accepting, cancelling, a refused dialog, dismissal across visits, the installed app, forms, open menus, app updates, Settings, and accessibility in both themes at six screen sizes from 320 to 1280 pixels wide.

## Not checked

- **Completing an installation.** The tests use a made-up answer from the browser's dialog, so that nothing is installed on the computer.
- **Real phones and tablets, Safari and Firefox.** Their detection and layout were tested with their browser names in Edge. The written steps weren't followed on a real device.
