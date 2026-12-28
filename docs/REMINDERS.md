# Reminders

How reminders are sent from v1.2.3 on, once migration `20261226204500_group_waiting_reminders` is installed, how to put it live and how to take it back. The [notification design](releases/v1.2/V1_2_NOTIFICATION_ARCHITECTURE.md) explains the parts and the privacy rules, which haven't changed.

To see whether a database has it, run this. `true` means that one alert covers several reminders.

```sql
select position('carrier' in prosrc) > 0 as grouped from pg_proc
where oid = 'public.claim_push_deliveries()'::regprocedure;
```

## What a student gets

One alert on each connected device for everything that is due at that moment. The planner lists the tasks, and the alert never names them. After an alert, a device rests for at least two minutes. A reminder that hasn't been sent ten minutes after its time expires.

| Due for one device | v1.2.0 to v1.2.2 | v1.2.3, grouped |
| --- | --- | --- |
| 1 | 1 alert | 1 alert |
| 4 in the same minute | 4 alerts within 9 minutes | 1 alert |
| 8 in the same minute | 4 alerts, 4 reminders expired | 1 alert |
| 12, one minute apart | 7 alerts, 5 reminders expired | 5 alerts |
| 3 in the same minute, first attempt fails | 3 alerts within 7 minutes | 1 alert, after 1 minute |
| 4 in the same minute, push service fails for 5 minutes | 2 alerts, 2 reminders expired | 1 alert, after 5 minutes |
| 4 on each of 250 devices, all in the same minute | 200 reminders sent, 800 expired | 800 reminders sent, 200 expired |

These numbers were measured on 26 December 2026. v1.2.0, v1.2.1 and v1.2.2 use the same database functions. The real functions ran in the isolated QA database with only their clock replaced and with simulated answers from the push service.

## Rules

1. **Every task keeps its own reminder.** The database queues one entry for each reminder and device. The planner isn't changed.
2. **One alert covers what is waiting for one device of one student.** The oldest entry that is ready carries the alert. The others are held together with it.
3. **Settings are read again just before sending.** Completed, moved or archived items, categories that are off, quiet hours and disconnected devices drop out.
4. **Nothing counts as sent until the push service has accepted the alert.** Then all entries it covers are marked as sent. This doesn't prove that the device showed it.
5. **After a failed attempt every entry keeps waiting.** Only the carrier has used one of its three attempts.
6. **What becomes due after an alert was prepared gets the next one.**
7. **An alert is held for 90 seconds.** If the function stops before it answers, the reminders are free again. If the answer comes later than that, the device may get a second alert. Both show as one entry in the notification list.

In `private.notification_deliveries`, entries of one alert share the same `sent_at`. The carrier has at least one attempt. The others can have none. The `attempted` and `accepted` counts in `net._http_response` are alerts, not reminders.

## Putting it live

The migration replaces three functions. It changes no table, right, record or setting. It needs the owner's approval, like every hosted migration.

1. Make and verify a [backup](BACKUP_AND_RECOVERY.md#routine).
2. In the project folder, on a commit that has the migration, list what would be applied. This changes nothing:

   ```powershell
   npx.cmd supabase db push --dry-run
   ```

   It must name only `20261226204500_group_waiting_reminders.sql`. Stop if it names anything else. Then apply it and confirm when it asks:

   ```powershell
   npx.cmd supabase db push
   ```

   Never add `--include-seed`. Reminders don't need a pause. An alert that is on its way is finished correctly.
3. Run the query above. Then add three tasks with reminders for the same minute and expect one alert.
4. Deploy the app. It has new words for the alert and the settings page.
5. Make a new backup. A backup can only be restored to a project with the same migrations.

Do the database first. Until then the new settings page would promise something that doesn't happen yet.

| Already in use | With the new functions |
| --- | --- |
| App and service worker of v1.2.0, v1.2.1 and v1.2.2 | Work. The alert says "You have a study reminder. Open your planner." |
| Reminder function deployed on 23 December 2026 | Works without a new deployment. It makes the same calls and gets the same values |
| Connected devices, settings and queued reminders | Stay as they are |
| New app with the old functions | Works, with one alert for each reminder |

## Taking it back

Run [undo-grouped-reminders.sql](../supabase/ops/undo-grouped-reminders.sql) as one script in the SQL editor. It brings back the functions that v1.2.0 to v1.2.2 were released with, changes no record and stops if grouping isn't installed. The app can stay as it is, but its settings page then still promises one notification. To stop all alerts at once instead, [pause the job](OPERATIONS.md#pause-reminders).

Reminders covered by an alert that is on its way at that moment may be announced once more. Afterwards, add a migration with the same functions, so that the repository and the database agree.

## Limits

- Each run serves 20 devices, so 200 devices can be served for the same minute. Before, the limit counted reminders. Devices that waited equally long are picked at random. Raise the limit before about 150 devices use the same time for the daily summary.
- If the function can't save one answer, it stops. The other alerts of that run are free again after 90 seconds.
- An accepted alert can still be hidden by the browser, the system or its focus settings.

## Tests

[12_grouped_reminders.test.sql](../supabase/tests/database/12_grouped_reminders.test.sql) checks the rules. [reminder-race.mjs](../supabase/tests/reminder-race.mjs) runs several workers, students and devices at the same time. It needs a local database without accounts, and no local reminder function may be running:

```bash
node supabase/tests/reminder-race.mjs supabase_db_study-buddy-hub
```
