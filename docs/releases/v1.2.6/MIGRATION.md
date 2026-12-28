# Study streaks: database design

This page was written before the migration. It covers `20261228131500_study_streaks.sql`, the only database change in v1.2.6. The rules for students are in [MOTIVATION.md](../../MOTIVATION.md).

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
| Function `private.record_study_day()` and four triggers | Records the day in the same transaction as the saved work |
| Functions `study_summary(zone)` and `take_milestones()` | Reading the streak, and recording achievements. Each is a thin public function that calls a private one |

No table, policy, existing function or table permission changes. No row is changed or added when the migration runs.

### Which saves count

| Trigger | Counts when |
| --- | --- |
| New rating | The rating isn't empty |
| Changed rating | The value differs from before and isn't empty |
| New paper attempt | Always: this table holds marked papers only. A planned paper is a calendar entry and becomes an attempt when it gets a mark |
| Task finished | `completed_at` goes from empty to a time. Only `set_planner_completion` can do that, and it accepts study sessions, tasks and assignments |

Triggers were chosen over changes to the three write paths because papers have no function of their own, and because students who still run v1.2.4 are then counted too.

Two kinds of save are left out. Imports of an earlier backup give every record an operation ID that is a version 8 UUID, while the app's own saves use random version 4 IDs. Changes made without the student's own sign-in, such as administration or a restore, have no `auth.uid()`.

A problem while recording a day never blocks the study work. The trigger catches it, writes a warning to the database log and lets the save finish.

### Dates and time zones

- The moment is always the server's. A wrong device clock changes nothing, and a client can't send a date.
- The zone is the one the student's device last reported through `study_summary`. It is kept in `user_preferences.timezone` after a check against the database's list of zones. Reminder settings stay as they are.
- The date is fixed when the day is recorded. Later travel doesn't move past days.
- A date can't be more than 14 hours ahead of UTC or 12 behind. Anything else, including an unknown zone, falls back to the UTC date.

Trade-offs: with two devices in different zones, the one that opened the app last decides. Until the new version has been opened once, days are counted in UTC. Travelling west can bring the same date twice, which counts once. Travelling east can skip a date and end a streak.

### Repeats and several devices

A retry, a second tab or a second device at the same moment meets the unique index and adds nothing. The second save waits for the first to finish, then goes on. A date is held by one short transaction that needs nothing else from the waiting one, so they can't block each other for good.

### Achievements

An achievement and its message are separate facts:

- **Reached:** a row in `user_milestones`, unique for each account and code. It is never removed or repeated.
- **Taken for display:** `acknowledged_at`. One device sets it and shows the message.

Streaks of 7, 14, 30, 60 and 100 days are added by the trigger when the day is recorded. The achievements from v1.2.5 are added by `take_milestones`, which works them out from the saved records. It takes no input, so a browser can't claim anything.

If a browser closes between taking and showing, that message is lost but the achievement stays. This is deliberate: a missing message is better than a repeated one. No design can promise exactly one message when browsers and connections fail.

### Existing students

Nothing is filled in for the past. Ratings and tasks keep only their latest change, so earlier days are missing, and the local date of older records is unknown. A rebuilt history would show wrong streaks. Counting starts with the first study activity after the migration, and the app says so.

The first call of `take_milestones` for an account records everything already reached and reports nothing as new. A row with the code `start` marks that this has happened. The list v1.2.5 keeps in the browser is never sent to the server. It can only silence a message.

## Security

| Rule | How |
| --- | --- |
| No client writes | Clients still have no insert, update or delete on either table |
| Own account only | Every function takes the account from `auth.uid()`. None accepts an account ID. The trigger ignores a row whose owner isn't the signed-in student |
| Least privilege | Private functions run as their owner with an empty `search_path`. Everyone's execute right is withdrawn. `authenticated` gets the two entry points, guests get none |
| Input | Only a zone name arrives, and it must be in the database's list |

## Older app versions

v1.2.4 and v1.2.5 don't call the new functions, and their saves work as before. v1.2.6 also works without the migration: the counter and card stay hidden, and achievements use the browser list as in v1.2.5. The order of the two steps is therefore safe either way, but the migration should come first.

## Cost

Each account gets at most one small row a day. The first save of a day adds a few index lookups. Later ones add two. The app asks for the summary when it opens, after the first save of the day and when the student returns after a while. It never polls.

## Applying it to production

Only the owner does this, after approving the migration. Each step needs the one before it.

1. Connect the drive with the second copy. Run `npm run backup -- create`, then `npm run backup -- status`. Stop unless the new backup is verified and **both** copies are intact.
2. Check out the reviewed commit of v1.2.6. Look at what is waiting. The answer must name `20261228131500_study_streaks.sql` and nothing else:

   ```powershell
   npx.cmd supabase db push --dry-run
   ```

3. Apply it and confirm when it asks. Never add `--include-seed`. If a table stays busy for 5 seconds, it stops with an error. Then go back to step 2:

   ```powershell
   npx.cmd supabase db push
   ```

4. Check with a read-only query that there are 23 migrations, four new triggers and no unexpected change in policies or records.
5. Merge v1.2.6. Students get it through "Update now", as always.
6. Make a new backup. A backup can only be restored to a project with the same migrations.

Students can keep working during all of this. Between steps 3 and 5 their study days are already counted, in UTC and unseen.

## Undoing it

[undo-study-streaks.sql](../../../supabase/ops/undo-study-streaks.sql) removes the triggers and functions in one transaction. The app goes back to the behaviour of v1.2.5. The recorded days and achievements stay, so nothing is lost and the feature can return later. The column and the index are harmless and also stay.
