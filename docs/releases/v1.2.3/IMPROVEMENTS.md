# What changed in v1.2.3

v1.2.3 sends one alert for all reminders that are due on a device. It has one database migration, which replaces three functions. It adds no table, package, paid service or tracking. Apart from one sentence in the settings, no screen changed.

## For students

- **One alert instead of several.** Reminders that are due together arrive as one notification. Your planner lists them all.
- **Reminders due together no longer crowd each other out.** Before, the fifth reminder due in the same minute could expire without an alert.
- **Still private.** The alert never names a subject, task or note. It now says "Study reminder: open your planner to see what's due."

## Reminders due together

- **Problem:** Each reminder needed an alert of its own, and a device rests for at least two minutes after an alert. A reminder expires ten minutes after its time, so at most four of those due in the same minute were sent.
- **Change:** The oldest reminder that is ready carries the alert, and the others waiting for that device are covered by it. They count as sent only after the push service has accepted the alert. If an attempt fails, all of them keep waiting.
- **Trade-off:** The alert doesn't say how many reminders it covers. What becomes due after it was prepared gets the next alert, at least two minutes later.

| Due for one device | v1.2.2 | v1.2.3 |
| --- | --- | --- |
| 1 | 1 alert | 1 alert |
| 4 in the same minute | 4 alerts within 9 minutes | 1 alert |
| 8 in the same minute | 4 alerts, 4 reminders expired | 1 alert |
| 4 in the same minute, push service fails for 5 minutes | 2 alerts, 2 reminders expired | 1 alert, after 5 minutes |

Measured with the real database functions, a simulated clock and simulated answers from the push service. [Reminders](../../REMINDERS.md) has all cases, the rules and the limits.

## Tried on a real phone

The migration has been live since 27 December 2026. On 28 December the owner set three tasks for the same minute, while the live app was still v1.2.2.

- **Android phone:** the owner saw the reminder arrive on time. The database recorded one message for all three tasks.
- **Laptop:** the push service accepted one message for all three tasks. That doesn't prove that the laptop showed it.

[How v1.2.3 was checked](VALIDATION.md#after-the-migration) has the evidence and what is still open.

## Updating

The grouping happens in the database, so it also works for an app that is still on v1.2.2. Only the new words need the update. Connected devices, settings and planned reminders stay as they are.

The migration comes before the app. [Putting it live](../../REMINDERS.md#putting-it-live) has the order and the checks, and [Taking it back](../../REMINDERS.md#taking-it-back) the way back.

## Considered and left out

| Proposal | Why not now |
| --- | --- |
| Serving more than 20 devices in each run | One run now covers all waiting reminders of 20 devices. Before, it covered 20 reminders. Raise it before about 150 devices use the same time for the daily summary |
| Updating the Supabase project | A newer version removes one cause of refused sign-ins. The app recovers from it since v1.2.2, and an update is a separate change |
