# What changed in v1.2.1

v1.2.1 is a refinement of v1.2.0. It fixes three problems the owner reported and the further ones found while using every screen as a student would, on phones, tablets and computers, with a keyboard, in both themes and on a slow connection. It adds no database migration, paid service or tracking.

## For students

- **Clearer account menu.** No thick outline follows the pointer, and signing out is set apart.
- **Show password.** Check what you typed when you sign in, register or choose a new password.
- **Topics open where you expect.** A chapter's heading lands just below the header, even in a long syllabus.
- **Instant ratings and ticks.** Your choice shows at once while it saves. **Undo** a finished task or an archived subject.
- **Your typing is safe.** Closing a changed form asks first. Add several outcomes in a row without reopening the form.
- **Overdue work stands out** in the planner, and finished chapter deadlines stay available.
- **Search keeps up.** Letters you type in the syllabus search appear sooner, and none get lost.
- **Back returns to the same place** on the page.

## The three reported problems

![The account menu, a typed password and a chosen topic in v1.2.0 and v1.2.1](before-and-after.png)

### Account menu

- **Problem:** Hovering over an item drew a heavy dark outline and a solid teal block. The menu library focuses an item when the pointer moves over it, and the app's focus outline could not be switched off by a component.
- **Change:** One soft highlight for the pointer and a visible ring for keyboard users only. Name and email are easier to tell apart, sign out is separate, and the menu always fits the screen.
- **Checked:** Mouse, touch, arrow keys, Escape, focus return and automated accessibility checks in both themes.
- **Trade-off:** Every menu shares the new look, so the Subjects menu changed too.

### Passwords

- **Problem:** The app had no way to check a typed password, which is hard on a phone. Only Edge adds a button of its own. The minimum length was only a placeholder and disappeared while typing.
- **Change:** One shared field with a show and hide button for sign-in, registration and new passwords. It starts hidden, keeps the text and cursor, and hides again when the form is sent. The length rule stays visible.
- **Checked:** Each form with mouse, keyboard and touch, an incorrect password, and the hints that password managers rely on. No specific password manager was tested.
- **Trade-off:** Anyone looking at the screen can read a password while it is shown. Hiding again on submit limits that.

### Jumping to a chapter

- **Problem:** The app scrolled before the new chapter was on the page. In 14 of 16 cases tried, the heading ended up in the wrong place, and chapters on later pages of the list didn't open.
- **Change:** The app waits for the chapter it asked for, then places its heading below the header, whose real height is measured. **Go** returns to the open chapter.
- **Checked:** 16 of 16 cases now land 16 pixels below the header. Automated checks cover phones and computers, quick repeated choices, arrow keys, Back, filters and direct links.
- **Trade-off:** The jump is immediate, not animated, because the page content changes at the same moment.

## Further improvements

| Problem and evidence | Change | Checked | Trade-off |
| --- | --- | --- | --- |
| **Ratings seemed to fail.** On a slow connection a new rating jumped back to the old one for about 3 seconds, and keyboard focus was lost | The choice shows at once. If a student changes their mind, only the newest one is saved next. A failed save returns to the stored rating | Slow and failed saves, quick changes, keyboard focus | The screen is briefly ahead of the server. "Saving…" says so |
| **Forms threw work away.** Escape, Cancel or the close button discarded a long note without asking | A question appears only if something was changed | Every way to close, failed saves | One more click to discard on purpose |
| **Adding a syllabus by hand was slow.** Each outcome meant opening the form again and choosing the chapter again | **Save and add another** keeps the chapter and returns to the outcome field | Added several in a row with the keyboard | None found |
| **The planner hid problems.** A tick showed nothing for over a second, "overdue" was a small link, and completed deadlines could no longer be opened | Instant ticks with Undo, an overdue notice, and a list of completed deadlines | Undo, slow saves, keyboard order | A finished task leaves the list at once, so Undo stays for 8 seconds |
| **Pages lost your place.** Back went to the top. "Manage subjects" stopped 898 pixels too low on a phone | Back returns to the exact position. Links open at their section | Positions compared before and after, on phone and computer | The app, not the browser, restores the position |
| **Archiving was an unlabelled icon** with no way back except a separate list | Text buttons, and Undo after archiving | Archive, undo and restore | Slightly wider rows |
| **A dropped file replaced the app** and lost the import review | The import window reads a dropped file | CSV and unrelated files | None found |
| **The design drifted.** Item headings could be larger than their section title. Tabs overflowed their bar on touch screens. Messages ignored the app's theme. Three different screens appeared while loading | One heading scale, one focus ring, one loading screen, 44-pixel touch targets and messages that follow the theme | Accessibility checks on 14 pages in both themes, and widths from 320 to 1,280 pixels | Small visual changes across the app |
| **Syllabus search lost letters.** After opening a link to one outcome, "geometry" typed quickly on a slow phone became "y" | The box keeps every letter and shows it at once. The list follows | Fast typing with the processor slowed down 4 to 6 times. See [Speed](#speed) | The list can lag behind the text for a moment |
| **"Reduce motion" had a hidden cost.** Every change on every element became a transition of 0.01 ms, so the page kept its old layout for one more frame. Automatic width checks failed now and then because of it | Changes apply at once | A new check covers the landing page, the app and the switch in Settings | None found |
| **Dates looked ragged.** The dashboard wrote 04:30 pm where the planner wrote 16:30, and its dates had no common edge | One time format, aligned to the right | Dashboard and planner compared | Times always use the 24-hour clock |

## Speed

Measured with made-up records (335 outcomes) in Edge, at phone size and with the processor slowed down four times. First visits also had a simulated slow connection (1.6 Mbit/s, 150 ms delay). Medians, with the range in brackets: seven runs for typing, fifteen for first visits.

| | v1.2.0 | v1.2.1 |
| --- | ---: | ---: |
| A typical letter in the syllabus search appears after | 168 ms (136–208) | **80 ms** (64–80) |
| The slowest letter appears after | 272 ms (224–408) | **152 ms** (104–168) |
| The list is right after the last letter | 127 ms | 194 ms |
| First visit until the landing page is ready | 4.2 s (3.7–7.2) | 4.2 s (3.8–7.6) |
| First visit until the dashboard is ready | 4.9 s (4.6–8.9) | 5.0 s (4.2–11.8) |
| First visit until the syllabus is ready | 5.1 s (4.8–11.7) | 5.2 s (4.7–10.2) |

Typing is clearly faster, because the list now waits for the letters. Opening menus and forms takes as long as before. So do first visits: the small differences are far below the spread between runs. The very first text tended to appear about 0.05 seconds later. These are laboratory figures from one computer. They show differences between the versions, not what a particular phone will do.

## Behind the scenes

- **Checks that need no account.** A browser suite runs the production build against made-up records. CI also runs the reminder function and database tests. [What runs where](../../OPERATIONS.md#which-checks-run-where)
- **Backups.** An encrypted backup that opens on any computer, with a rehearsed restore. The owner still has to set it up. [Backup and recovery](../../BACKUP_AND_RECOVERY.md)
- **Reminders due together.** Measured and documented. Delivery is unchanged. [Findings](REMINDERS_DUE_TOGETHER.md)
- **Current guides.** [Architecture](../../ARCHITECTURE.md) and [Operations](../../OPERATIONS.md) replace links to older releases. Two v1.2 documents carry dated corrections: CI ran only the runtime package audit, and going back to v1.1 needs the reminders paused first.

## Considered and left out

| Proposal | Why not now |
| --- | --- |
| One alert for several reminders that are due together | It works in simulation, but changes a function in the hosted database and the delivery rules. It needs the owner's approval and a backup first |
| Remove about 19,800 lines of screens that the app no longer uses | They aren't sent to students. Such a large deletion deserves its own review |
| One brand mark for the landing page, header and icon | Three are in use. Choosing one is a brand decision |
| A styled question when leaving an import, and a question for the short custom subject form | The import window already asks through the browser. The form has few fields |
| Download the first page while the records are still loading | Three versions were measured. None was reliably faster than v1.2.0, and two doubled the number of files |
| Install icons and colours for more devices | Needs new artwork and a check on real phones |
| Quizzes, flashcards, spaced repetition, text recognition and offline editing | Outside this release. Each needs its own design |
