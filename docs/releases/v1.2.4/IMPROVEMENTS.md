# What changed in v1.2.4

v1.2.4 invites visitors to install Study Buddy Hub. It adds no migration, package, paid service or tracking. The app's manifest, icons, reminders and update behaviour are unchanged.

## For visitors

- **A small card on the welcome page.** It appears about six seconds after the page is ready, in a corner on larger screens and at the bottom on phones. It never blocks the page or takes the keyboard focus.
- **Install app** opens the browser's own dialog. On iPhones and iPads, in Safari on a Mac and in Firefox on Android it shows the steps instead.
- **Not now** is respected. The card stays away for 90 days in that browser. Cancelling the browser's dialog, pressing Escape in the card or closing the steps counts as the same answer.

## For students

**Settings → Study reminders → Install on a phone, tablet or computer** now has an Install app button when the browser offers installation. The written steps are still there for every device.

## When the card appears

| Situation | Card |
| --- | --- |
| Chrome, Edge, Samsung Internet and others, once the browser offers installation | Yes, with the browser's dialog |
| The same browsers without an offer, which usually means the app is installed already | No |
| iPhone, iPad, Safari 17 or later on a Mac, Firefox on Android | Yes, with steps |
| Firefox on a computer and other browsers that can't install it | No |
| Inside the installed app, on sign-in and sign-up, and for signed-in students | No |
| While a menu or dialog is open, or the tab is in the background | It waits |
| While an app update is offered | The update comes first |

## Limits

- Safari and Firefox don't tell a website that it is installed. Someone who installed the app there can see the card once more in the browser, until they answer it.
- The answer is stored in the browser under `study-tracker:install-invitation`, as a time and nothing else. Clearing site data forgets it.
- The app holds back the browser's own installation banner, so that it can't cover a form. The browser's menu and address bar still offer installation.
