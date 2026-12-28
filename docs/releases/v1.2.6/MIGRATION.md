# Study streaks: database design

This page was written before the migration and revised after an independent review. It covers `20261228131500_study_streaks.sql`, the only database change in v1.2.6. The rules for students are in [MOTIVATION.md](../../MOTIVATION.md).

## What was there

| Object | State before |
| --- | --- |
| `activity_events` | Owner may read, nobody but the service role may write. Unique on `(user_id, source_operation_id)`. No code writes to it |
| `user_milestones` | Owner may read, nobody but the service role may write. Unique on `(user_id, milestone_code)`. `acknowledge_milestone` can set `acknowledged_at`. No code adds a row |
| `user_preferences.timezone` | Default `UTC`. The owner may change it. The app neither reads nor writes it. Reminders use their own setting, `notification_preferences.reminder_timezone` |

Streaks lived in the browser until the move to accounts. The tables were created for them, but the old browser code was disconnected and then removed before anything wrote to the tables.

Study work is saved in three ways: ratings through `set_syllabus_progress`, marked papers by a direct insert into `paper_attempts`, and finished tasks through `set_planner_completion`.

## What changes

| Change | Why |
| --- | --- |
| Column `activity_events.study_date`, a check, and a unique index on `(user_id, study_date)` for `study_day` rows | One row for each account and local day. The index makes repeats impossible, whatever the cause |
| Function `private.study_date(zone, moment)` | The one place that turns a server time into a local date |
| Function `private.record_study_day()` and four `after` triggers | Records the day in the same transaction as the saved work, then its streak achievements |
| Function `private.begin_milestones()` and three `before` triggers | Starts an account's list of achievements just before its first rating or paper is stored |
| Functions `study_summary(zone)` and `take_milestones(show, device)` | Reading the streak, and recording and handing out achievements. Each is a thin public function that calls a private one |
| Functions `lock_study`, `start_milestones`, `reached_milestones` and `record_streaks`, all private | One writer at a time for each account, and one definition for each kind of achievement |

No table, policy, existing function or table permission changes. No row is changed or added when the migration runs.

### Which saves count

| Trigger | Counts when |
| --- | --- |
| New rating | The rating isn't empty |
| Changed rating | The value differs from before and isn't empty |
| New paper attempt | Always: this table holds marked papers only. A planned paper is a calendar entry and becomes an attempt when it gets a mark |
| Task finished | `completed_at` goes from empty to a time. Only `set_planner_completion` can do that, and it accepts study sessions, tasks and assignments |

The work must also belong to something the student still studies. A rating counts for a learning outcome that isn't deleted, not for a chapter or subtopic. Its subject must be neither archived nor deleted, and the same goes for papers and for tasks that have a subject. A deleted rating, paper or task never counts.

Triggers were chosen over changes to the three write paths because papers have no function of their own, and because students who still run v1.2.4 are then counted too.

Two kinds of save are left out. Imports of an earlier backup give every record an operation ID that is a version 8 UUID, while the app's own saves use random version 4 IDs. Changes made without the student's own sign-in, such as administration or a restore, have no `auth.uid()`.

A problem never blocks the study work, and a problem with an achievement never costs the study day. The trigger works in two steps that fail separately: first the day, then the streak achievements. Each failure becomes a warning in the database log. A missing achievement is added by the next study day or the next call of `take_milestones`, because both look at all recorded days.

### Dates and time zones

- The moment is always the server's. A wrong device clock changes nothing, and a client can't send a date.
- The zone is the one the student's device last reported through `study_summary`. It is kept in `user_preferences.timezone` after a check against the database's list of zones. Reminder settings stay as they are.
- The date is fixed when the day is recorded. Later travel doesn't move past days.
- A date can't be more than 14 hours ahead of UTC or 12 behind. Anything else, including an unknown zone, falls back to the UTC date.

Trade-offs: with two devices in different zones, the one that opened the app last decides. Until the new version has been opened once, days are counted in UTC. Travelling west can bring the same date twice, which counts once. Travelling east can skip a date and end a streak.

After travelling west a day later than today can already be recorded. "Today is done" then still means today's own date. The current streak is the run that today can extend. It includes the later date if the two touch.

### Repeats and several devices

A retry, a second tab or a second device at the same moment meets the unique index and adds nothing.

Two saves can also carry neighbouring dates at the same moment, around midnight or between time zones. Neither would see the other's date, so both would miss the streak they complete together. Each account therefore has one advisory lock. It is taken before any day or achievement is written, so whoever waits sees what the other one saved, and two saves can't block each other for good. A save waits at most 1 second for each lock, and never longer than about 4 seconds in all. If it can't get the account's lock, it stores its day without it, and the streak follows as described above.

### Achievements

An achievement and its message are separate facts:

- **Reached:** a row in `user_milestones`, unique for each account and code. It is never removed or repeated.
- **Taken for display:** `acknowledged_at`. One device sets it and shows the message.

`take_milestones` first records everything the saved records and study days show. That needs no input. Then it hands out only the codes the device asks for in `show`, and only those still waiting. A device asks for what its own save earned. A device that only looks on asks for nothing, so it can record an achievement but never takes the message away from the device that earned it.

Asking can't create an achievement: codes that aren't recorded are ignored. `device` is a random ID that lasts as long as the page. It is stored with the achievement, so a device whose answer got lost can ask again and gets the same answer. No other device does. If two devices study on the day a streak is reached, either of them may show it, but only one.

Streaks of 7, 14, 30, 60 and 100 days are worked out from the longest run among all recorded days, not by counting back from today. The order in which the days arrive doesn't matter. A streak is only handed out on the student's day on which it was reached, or within 15 minutes.

If a page is closed or reloaded before the message appears, that message is lost but the achievement stays. This is deliberate: a missing message is better than a repeated one. No design can promise exactly one message when browsers and connections fail.

### Existing students

Nothing is filled in for the past. Ratings and tasks keep only their latest change, so earlier days are missing, and the local date of older records is unknown. A rebuilt history would show wrong streaks. Counting starts with the first study activity after the migration, and the app says so.

An account's list starts just before its first rating or paper after the migration is stored, or with the first call of `take_milestones` if that comes earlier. Everything the records show at that moment is stored as already announced. A row with the code `start` marks that this has happened. The save itself comes after it, so what it earns is news even if the app had no time to ask for anything yet. The list v1.2.5 keeps in the browser is never sent to the server. It can only silence a message.

## Security

| Rule | How |
| --- | --- |
| No client writes | Clients still have no insert, update or delete on either table |
| Own account only | Every function takes the account from `auth.uid()`. None accepts an account ID. The trigger ignores a row whose owner isn't the signed-in student |
| Least privilege | Private functions run as their owner with an empty `search_path`. Everyone's execute right is withdrawn. `authenticated` gets the two entry points, guests get none |
| Input | A zone name, which must be in the database's list. Codes and a device ID, which can only mark the student's own recorded achievements as shown |

## Older app versions

v1.2.4 and v1.2.5 don't call the new functions, and their saves work as before. v1.2.6 also works without the migration: the counter and card stay hidden, and achievements use the browser list as in v1.2.5. The order of the two steps is therefore safe either way, but the migration should come first.

## Cost

Each account gets at most one small row a day. The first save of a day adds a few index lookups. Later ones add three. The app asks for the summary when it opens, after each save that can count as study, when the date or time zone of the device changes, and when the student returns after a while. It never polls.

## Applying it to production

Only the owner does this, after approving the migration. Each step needs the one before it.

1. Connect the drive with the second copy. Run `npm run backup -- create`, then `npm run backup -- verify` and enter the passphrase, then `npm run backup -- status`. Stop unless status names **this new file** as opened today, reports the second copy as intact and lists nothing to do. That an earlier backup was opened doesn't count.
2. Check out the reviewed commit of v1.2.6. Look at what is waiting. The answer must name `20261228131500_study_streaks.sql` and nothing else:

   ```powershell
   npx.cmd supabase db push --dry-run
   ```

3. Apply it and confirm when it asks. Never add `--include-seed`. If a table stays busy for 2 seconds, it stops with an error and changes nothing. Then go back to step 2:

   ```powershell
   npx.cmd supabase db push
   ```

4. Check with a read-only query that there are 23 migrations, seven new triggers and no unexpected change in policies or records.
5. Merge v1.2.6. Students get it through "Update now", as always.
6. Make a new backup. A backup can only be restored to a project with the same migrations.

Students can keep working during all of this. Between steps 3 and 5 their study days are already counted, in UTC and unseen.

## Undoing it

[undo-study-streaks.sql](../../../supabase/ops/undo-study-streaks.sql) removes the triggers and functions in one transaction. Run the whole file in the project's SQL editor. The app goes back to the behaviour of v1.2.5 by itself. The recorded days and achievements stay, together with the column and the index, which are harmless.

While the script waits for a busy table, saves to it wait too. It therefore gives up after 2 seconds for each of the three tables and changes nothing. Run it again then. Running it twice changes nothing more.

## Bringing it back

The migration history still lists the migration after an undo, so `db push` would not run it again. Don't change the history. Bring the functions back with a new migration instead:

1. Make and verify a backup, as in step 1 above.
2. Find the cause of the undo, and decide whether the functions need a correction.
3. On a branch, copy the migration to a file with a current date. Correct the copy if necessary, never the original:

   ```powershell
   Copy-Item supabase/migrations/20261228131500_study_streaks.sql "supabase/migrations/$((Get-Date).ToUniversalTime().ToString('yyyyMMddHHmmss'))_restore_study_streaks.sql"
   ```

4. Let CI run it. There the copy runs directly after the original, on an empty database. That works because every statement can run again.
5. Apply it like the first one, with `db push --dry-run` and `db push`. The dry run must name this one file.

All study days and achievements from before the undo are still there and count at once. Work done in between isn't added, because its date was never recorded, so a streak can have a gap. Achievements reached in between are recorded without a message, unless the student earns one again in an open page.

Both paths were rehearsed on the local database, see [the checks](VALIDATION.md).
