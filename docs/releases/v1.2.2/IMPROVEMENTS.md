# What changed in v1.2.2

v1.2.2 makes opening the app more dependable and much smaller to download. No study screen was added or redesigned. It adds no database migration, package, paid service or tracking, and reminders are delivered as before.

## For students

- **The app tries again by itself.** If your account can't be loaded at first, you see "Trying again…" and then your workspace, not an error.
- **It says what is wrong.** Being offline, a slow connection, missing access and a missing profile each have their own message.
- **It continues when you're back online.** If you open the app offline, it says so at once and opens by itself when the connection returns.
- **Less data.** A first visit downloads about 80% less.

## Opening the app

- **Problem:** The app asked for the profile only once. One failed answer showed an error, even if the next request would have worked. With no answer at all, the loading screen stayed for good.
- **Change:** Failures that can pass are repeated once after 1.5 seconds. Missing permission, a missing profile or another account's data are never repeated. If the saved sign-in differs from the expected one, the app looks once more before it refuses. A save is never repeated either.
- **Privacy:** If the server refuses a refresh, the records are hidden until a refresh succeeds. Losing the connection on **Retry** doesn't bring them back. A form that is open keeps its text, as in v1.2.1.
- **Trade-off:** If the server keeps answering with an error, the message appears only after the second attempt, so at least 1.5 seconds later than before.

| When the app opens and… | v1.2.1 | v1.2.2 |
| --- | --- | --- |
| the profile request fails once | error at once | "Trying again…", then the workspace after about 2 s |
| there is no connection to the server | 76 requests, error after 15 s | 20 requests, message after about 4 s |
| the profile request gets no answer | loading screen for good | **Try again** after 10 s, message after about 30 s |
| the device is offline and comes back online | error after 8 s, the student has to press **Retry** | message at once, then the workspace opens by itself |
| the saved sign-in has expired and can't be renewed for lack of a connection | public page after 25 s, as if signed out | stays on the opening screen, then opens by itself |

The [rules for each kind of failure](https://github.com/CapsCodes234/study-buddy-hub/pull/13) are in pull request #13.

## Less to download

| Measured in Edge with local copies of both versions | v1.2.1 | v1.2.2 |
| --- | ---: | ---: |
| First visit | 95 requests, 3,127,666 B | 71 requests, 614,962 B |
| Of which icons | 2,592,141 B | 92,469 B |
| Stored on the device for offline use | 71 files, 2,595,207 B | 48 files, 1,087,351 B |

- **Problem:** The app icon was a 1 MB file that every first visit loaded twice. The app also stored 23 pictures on each device but showed only one.
- **Change:** Smaller icon files with the same dimensions, and only the one that is shown gets stored.
- **Trade-off:** The largest icon isn't an exact copy. Each colour value differs by at most 2 of 255 levels. The [original is kept](../../OPERATIONS.md#where-the-icon-comes-from) with a note on where it comes from.

Loading times weren't measured. A smaller download matters most on slow or paid connections.

## Behind the scenes

- **Old screens removed.** 129 source files that the app no longer opened are gone, with their tests and 29 packages that only they used. This didn't change the app's scripts. The style file is about half as large. [Details](https://github.com/CapsCodes234/study-buddy-hub/pull/11)
- **More checks for opening the app.** 38 new unit tests and 20 new browser tests, most of them for failures while the app opens.

## Considered and left out

| Proposal | Why not now |
| --- | --- |
| One alert for several reminders that are due together | Ready for review in [#10](https://github.com/CapsCodes234/study-buddy-hub/pull/10). It changes functions in the hosted database, so it needs a verified backup and the owner's approval first |
| Updating the Supabase project | A newer version removes one cause of refused sign-ins. The app now recovers from it, and an update needs a backup first |
| Replacing the picture at `/favicon.ico` | It shows another product's logo, a heart shape. No page uses it. Choosing one mark for the app is a brand decision |
