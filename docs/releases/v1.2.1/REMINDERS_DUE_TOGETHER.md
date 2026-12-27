# Reminders due at the same time

This page describes v1.2.0 to v1.2.2. The change proposed at the end has been built. See [Reminders](../../REMINDERS.md) for how it works and how to tell whether a database has it.

An audit after v1.2.0 asked whether several reminders due together could get lost. They were measured on 25 December 2026. The real dispatch functions ran in the isolated QA database with only their clock replaced, inside a transaction that was rolled back. The shipped service worker then received simulated messages in Edge. No real device or push service was involved.

## What happens

The job runs each minute. For one device it sends one reminder, then waits at least two minutes. A reminder that hasn't been sent ten minutes after its time expires.

| Due for one device | Sent | Expired unsent | Sent in minute |
| --- | ---: | ---: | --- |
| 1 | 1 | 0 | 0 |
| 4 in the same minute | 4 | 0 | 0, 3, 6, 9 |
| 5 in the same minute | 4 | 1 | 0, 3, 6, 9 |
| 8 in the same minute | 4 | 4 | 0, 3, 6, 9 |
| 12, one minute apart | 7 | 5 | 0, 3, 6, 9, 12, 15, 18 |
| 3 in the same minute, first send must be retried | 3 | 0 | 0 (retry), 1, 4, 7 |

Each device has its own queue, so a second device doesn't slow the first. Each reminder is queued once per device and is never sent again after it was accepted. A failed send doesn't hold up the others.

**All devices together:** each run handles 20 deliveries, so at most 200 devices can be served for the same minute. With 250 students and one reminder each, 200 were sent and 50 expired. This matters most for the daily summary at 8 am. It is far above the planned pilot.

## What the student sees

Every alert has the same words, because it never names a task. All alerts share one entry. While that entry is in the notification list, a later one replaces it without a new pop-up. If the student clears it, the next one appears with the same words, up to three more times in the ten minutes.

So no information is lost when a reminder expires, because the planner lists everything. The real drawbacks are repeated alerts and the shared limit.

## Decision for v1.2.1

The settings page now says that reminders due together look the same and that the planner lists them all. Delivery is unchanged.

A better behaviour is one alert that covers everything already waiting for that device. In the same simulation, 8 reminders gave one alert and none expired. This needs a new database function on the hosted project and changes the delivery rules, so it is a **separate change that needs the owner's approval**:

1. When a delivery is accepted, mark the other waiting deliveries for that device as covered.
2. Extend the database tests for simultaneous, retried and quiet-hour cases.
3. Back up, apply the migration, and repeat the real delivery check on production.

It would also raise the shared limit in practice, because each device would use one place in the queue. Reconsider the limit itself before about 150 devices use the same summary time.
