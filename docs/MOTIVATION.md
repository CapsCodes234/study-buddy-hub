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

1. The student rates an outcome Confident, or saves a new marked paper, in this tab.
2. The server accepts the save.
3. The records are read again and contain it.
4. The achievement is new for the account.

A streak can also be completed by a finished task. It is announced in the tab whose save completed it, on the day it is reached.

Everything earned by one save shares one message, and of several counts only the highest is named. All other changes are noted without a message: work from another device, imports, restored subjects, and outcomes that were deleted or moved.

An achievement stays on the list when it is lost. Rating an outcome down and up again, or adding an outcome to a finished chapter and finishing it again, doesn't repeat it.

## The account's list

The database keeps the list for the account. When the records show something that isn't on it, the app calls `take_milestones`. This function works out the achievements from the saved records and adds the new ones. Then it hands the app those that this tab has earned, if no other device has shown them yet.

Recording and showing are separate. A device or tab that only looks on can record an achievement, but its message stays reserved for the one whose save earned it.

The list starts just before the first rating or paper is stored, or when the app first looks. What the records show at that moment is history, so an existing student gets no flood of messages. What the save itself earns is news. Nothing in the app waits for the list: an achievement earned while it still loads is shown when it arrives. If the connection fails, the app tries again up to three times.

The browser also keeps a list, under `study-buddy-hub:achievements:<account ID>`. It dates from v1.2.5 and holds counts and record IDs, no names or other study content. Today it does two things:

- It silences what this browser already knew when the page was opened. It is never sent to the server and can't create an achievement.
- It decides alone if the database doesn't have the functions yet, as in v1.2.5. Then each browser has its own list.

**Limits.** If the page is closed or reloaded before the message appears, the message is left out. The achievement itself stays. A missing message was preferred to a repeated one.

## Study streaks

### What makes a study day

| Counts | Doesn't count |
| --- | --- |
| Rating an outcome for the first time, or changing the rating | Saving the same rating again, or removing it |
| Recording a marked paper, also from a plan | Planning a paper, correcting or deleting one |
| Finishing a study session, task or assignment in the planner | Adding, editing or reopening one |
| | Signing in, opening pages, reminders, imports, saves that failed or were repeated |

Any number of these on one date makes one study day. Reopening a task and finishing it again on another day counts for that day too. Streaks are personal encouragement, so nothing guards against someone who only wants a higher number.

### How the streak is counted

- The app shows "today is done" only if today's own date is recorded.
- A streak is a row of dates without a gap. It stays alive through the day after the last study day and ends when that day ends.
- Best streak and total study days stay when a streak ends.
- The date is the student's own, worked out from the server's clock and the time zone that the device last reported. A wrong clock on the device has no effect. Past days never move.
- Counting starts with this feature. Earlier work isn't included, because its dates can't be known reliably.

After travel west the same date can come twice and counts once. Travel east can skip a date and end a streak. Until a student has opened v1.2.6 once, days are counted in UTC.

### Where it appears

The header shows the current streak. Its button opens the details: best streak, all study days, today, and the last 30 days. The Study momentum card on the dashboard shows the last 7 days. Both use the same summary. They count days and draw no conclusions about results.

If the summary can't be loaded, both stay away and everything else works. The app asks again after the next study save and when the student comes back to it.
