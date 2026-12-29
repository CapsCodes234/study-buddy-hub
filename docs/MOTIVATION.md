# Achievements and study streaks

Study Buddy Hub celebrates real progress with a short message and counts the days on which a student studies. This page defines what counts. The code is in [src/features/achievements](../src/features/achievements) and [src/features/streaks](../src/features/streaks). The database side is explained in [the design of the migration](releases/v1.2.6/MIGRATION.md).

## What counts

| Achievement | Definition |
| --- | --- |
| Confident outcomes: 1, 10, 25, 50, 100 | Learning outcomes rated Confident in the student's active subjects. Each outcome counts once, however often it is rated |
| Marked papers: 1, 5, 10, 25 | Past-paper attempts with a mark. A zero counts. Plans, unmarked papers and exams don't |
| Chapter completed | Every outcome listed in the chapter is rated Confident. A chapter that holds AS and A2 outcomes needs both. A stage filter on the screen changes nothing |
| Study streak: 7, 14, 30, 60, 100 days | Study days in a row, see [below](#study-streaks). Once for each account, also if the streak ends and is reached again |
| Subject mastered | Every outcome in the subject is rated Confident. A subject without outcomes never counts |

"Mastered" describes the student's own ratings. It isn't an exam result.

A completed chapter with a planned deadline gets a message for finishing early, on the day or late. Deadlines are whole days and are compared with the date on the student's device. A deadline that was already ticked off gets the ordinary message. Celebrations never change a deadline, a task or a reminder.

## When a message appears

1. The student rates an outcome, saves a new marked paper or finishes a planner task in this tab.
2. The server accepts the save and gives it a time.
3. The app asks which achievements the account has. Each comes with the time of the save that earned it.
4. If that is a save this tab has made since the student signed in or opened the page, the message appears.

Everything earned by one save shares one message, and of several counts only the highest is named. Everything else joins the list without a message: work from another device, imports, restored subjects, outcomes that were deleted or moved, and all that was achieved earlier.

If the list arrives late, a streak that has ended since is not announced. A deadline is compared with the day on which the chapter was finished.

An achievement stays on the list when it is lost. Rating an outcome down and up again, or adding an outcome to a finished chapter and finishing it again, doesn't repeat it.

It is recorded together with the save that reaches it, whether or not a device ever asks for the list. So it also stays if the rating is reversed, the paper deleted, the subject archived or the syllabus changed a moment later. A chapter that is completed by deleting or moving its last open outcome joins the list with the time of that change, without a message.

## The account's list

The database keeps the list for the account. Whenever a save could change what has been reached, it works that out from the saved records as the last step of the save and adds what is new. `study_summary` returns the whole list, with the streaks. Reading uses nothing up: every device gets the same answer, however often it asks, and knows from the times which achievements are its own.

If an answer is lost, the next one brings the message. The app asks again after the next study save, when the student comes back to it, and once a minute while the last answer failed and the page is visible. Saving never waits for a message or for the list to load.

The browser also keeps a list, under `study-buddy-hub:achievements:<account ID>`. It dates from v1.2.5 and holds counts, record IDs and times, no names or other study content. It is never sent to the server. Today it does two things:

- It remembers what v1.2.5 already celebrated in this browser.
- It takes the place of the account's list if the database doesn't have the function yet. The app then works out the achievements itself, by the same rules and without streaks, and each browser has its own list.

**Limits.** If the page is closed or reloaded before the message appears, the message is left out. The same happens if the answer to the save itself is lost, because the app then has to treat it as failed. If saves of two devices overlap and the achievement needs both, the device whose save is stored last shows the message. If they save in the very same microsecond, both do. So a message isn't guaranteed to appear exactly once. The achievement itself is stored once for the account in all these cases. Some [limits](releases/v1.2.6/MIGRATION.md#if-recording-fails) are left if the database can't record an achievement when it is reached. The next save or look at the list makes up for it, but by then the evidence can be gone, or the time can be that of another change.

## Study streaks

### What makes a study day

| Counts | Doesn't count |
| --- | --- |
| Rating an outcome for the first time, or changing the rating | Saving the same rating again, or removing it |
| Recording a marked paper, also from a plan | Planning a paper, correcting or deleting one |
| Finishing a study session, task or assignment in the planner | Adding, editing or reopening one |
| | Work in an archived or deleted subject, or on an outcome that has been deleted or turned into a chapter. A planner task needs no subject |
| | Signing in, opening pages, reminders, imports, saves that failed or were repeated |

Any number of these on one date makes one study day. It is the date on which the save began, also if midnight comes before it is finished.

If the subject or the outcome changes at the same moment, on another device for example, what counts is which of the two was saved first. A save that comes after the subject was archived makes no study day. If the subject is archived afterwards, the day stays. Restoring a subject brings its achievements to the list, but never a study day.

A study day can be missing after a failure in the database: when a table it needs is locked for more than about a second, or when somebody begins to delete the account and then undoes that. The save then normally goes through without its day, and the next study save on that date adds it. If there is none, the day stays missing. And a save that doesn't get its turn among the other saves of the account, normally because it has waited for three seconds, is judged by what the database can see at that moment, see [the limits](releases/v1.2.6/MIGRATION.md#if-recording-fails). How often any of this happens isn't known.

Reopening a task and finishing it again on another day counts for that day too. Streaks are personal encouragement, so nothing guards against someone who only wants a higher number.

### How the streak is counted

- The app shows "today is done" only if today's own date is recorded. The last 7 and 30 days end today.
- A streak is a row of dates without a gap. It stays alive through the day after the last study day and ends when that day ends.
- Best streak and total study days stay when a streak ends.
- The date is the student's own, worked out from the server's clock and the time zone that the device sends along with each save. A wrong clock on the device has no effect. Past days never move.
- Counting starts with this feature. Earlier work isn't included, because its dates can't be known reliably.

After travel west the same date can come twice and counts once. A date later than today can already be recorded then. It counts for the streak, and the app mentions it in words. Travel east can skip a date and end a streak. A device that still runs an older version sends no time zone, so its days are counted in UTC.

### Where it appears

The header shows the current streak. Its button opens the details: best streak, all study days, today, and the last 30 days. The Study momentum card on the dashboard shows the last 7 days. Both use the same summary. They count days and draw no conclusions about results.

If the summary can't be loaded, both stay away and everything else works, until one of the [next answers](#the-accounts-list) arrives.
