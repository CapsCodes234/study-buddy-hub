# Achievements

Study Buddy Hub celebrates real progress with a short message. This page defines what counts and when a message appears. The code is in [src/features/achievements](../src/features/achievements).

## What counts

| Achievement | Definition |
| --- | --- |
| Confident outcomes: 1, 10, 25, 50, 100 | Learning outcomes rated Confident in the student's active subjects. Each outcome counts once, however often it is rated |
| Marked papers: 1, 5, 10, 25 | Past-paper attempts with a mark. A zero counts. Plans, unmarked papers and exams don't |
| Chapter completed | Every outcome listed in the chapter is rated Confident. A chapter that holds AS and A2 outcomes needs both. A stage filter on the screen changes nothing |
| Subject mastered | Every outcome in the subject is rated Confident. A subject without outcomes never counts |

"Mastered" describes the student's own ratings. It isn't an exam result.

A completed chapter with a planned deadline gets a message for finishing early, on the day or late. Deadlines are whole days and are compared with the date on the student's device. A deadline that was already ticked off gets the ordinary message. Celebrations never change a deadline, a task or a reminder.

## When a message appears

1. The student rates an outcome Confident, or saves a new marked paper, in this tab.
2. The server accepts the save.
3. The records are read again and contain it.
4. The achievement isn't on this browser's list yet.

Everything earned by one save shares one message, and of several counts only the highest is named. All other changes are noted without a message: work from another device, imports, restored subjects, and outcomes that were deleted or moved.

An achievement stays on the list when it is lost. Rating an outcome down and up again, or adding an outcome to a finished chapter and finishing it again, doesn't repeat it.

## The list in the browser

The list is stored in the browser under `study-buddy-hub:achievements:<account ID>`. It holds counts and record IDs, no names or other study content. Each account has its own. Tabs take turns to update it, where the browser supports that.

When there is no list, whatever the student has already achieved is noted silently. That happens after an update from an older version, on a new device and after clearing the site's data. It waits until all records have loaded, so a failed load isn't taken for an empty history.

**Limits.** The list belongs to one browser profile. An achievement that was reached, lost and reached again can be celebrated a second time on another device or after the site's data was cleared. If the records can't be read back after a save, the message is left out rather than risked twice.
