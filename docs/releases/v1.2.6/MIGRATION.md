# Study streaks: database design

This page was written before the migration and revised after three independent reviews. It covers `20261228131500_study_streaks.sql`, the only database change in v1.2.6. The rules for students are in [MOTIVATION.md](../../MOTIVATION.md).

## What was there

| Object | State before |
| --- | --- |
| `activity_events` | Owner may read, nobody but the service role may write. Unique on `(user_id, source_operation_id)`. No code writes to it |
| `user_milestones` | Owner may read, nobody but the service role may write. Unique on `(user_id, milestone_code)`. `acknowledge_milestone` can set `acknowledged_at`. No code adds a row |

Streaks lived in the browser until the move to accounts. The tables were created for them, but the old browser code was disconnected and then removed before anything wrote to the tables.

Study work is saved in three ways: ratings through `set_syllabus_progress`, marked papers by a direct insert into `paper_attempts`, and finished tasks through `set_planner_completion`.

## What changes

| Change | Why |
| --- | --- |
| Column `activity_events.study_date`, a check, and an index on `(user_id, study_date)` for `study_day` rows | The student's own date of a study day. The index lets a save see at once whether its day is there already |
| Function `private.study_date(moment)` | The one place that turns a server time into the student's date |
| Function `private.record_study_day()` and four `after` triggers | Adds the day in the same transaction as the saved work, and does nothing else |
| Function `private.reached_milestones(account)` | Works out from the stored records what has been achieved, and by which save |
| Function `private.keep_milestones()` and six triggers | Records what has been reached before a change can take it away, see [below](#before-something-changes) |
| Function `private.stamp_paper()` and a `before insert` trigger | A student's new paper gets the server's time in `created_at`, whatever the request says |
| Function `study_summary()` | Records new achievements, then returns the streaks, the last days and all achievements. A thin public function that calls a private one |

No table, policy, existing function or table permission changes. No row is changed or added when the migration runs.

### Which saves count

| Trigger | Counts when |
| --- | --- |
| New rating | The rating isn't empty |
| Changed rating | The value differs from before and isn't empty |
| New paper attempt | Always: this table holds marked papers only. A planned paper is a calendar entry and becomes an attempt when it gets a mark |
| Task finished | `completed_at` goes from empty to a time. Only `set_planner_completion` can do that, and it accepts study sessions, tasks and assignments |

The work must also belong to something the student still studies. A rating counts for a learning outcome that isn't deleted, not for a chapter or subtopic. Its subject must be neither archived nor deleted, and the same goes for papers and for tasks that have a subject. A deleted rating, paper or task never counts.

Triggers were chosen over changes to the three write paths because papers have no function of their own, and because students who still run an older version are then counted too.

Two kinds of save are left out. Imports of an earlier backup give every record an operation ID that is a version 8 UUID, while the app's own saves use random version 4 IDs. Changes made without the student's own sign-in, such as administration or a restore, have no `auth.uid()`.

A problem never blocks the study work. If the day can't be added, the save goes through and the database log gets a warning. The next study save on that date adds it. If there is none, the day stays missing. So a study day isn't guaranteed for every save.

### Dates and time zones

- The moment is always the server's. A wrong device clock changes nothing, and a client can't send a date.
- The app sends the device's time zone with every request that needs a date, in the header `x-time-zone`. The database remembers no zone, so none can be out of date, and two devices in different zones can't disturb each other.
- The date is fixed when the day is recorded. Later travel doesn't move past days.
- A date can't be more than 14 hours ahead of UTC or 12 behind. Anything else gives the UTC date: no zone, an unknown one or an unreadable header.

Trade-offs: a device that still runs an older version sends no zone, so its days are counted in UTC. Travelling west can bring the same date twice, which counts once. Travelling east can skip a date and end a streak.

After travelling west a day later than today can already be recorded. "Today is done" then still means today's own date, and the last 7 and 30 days still end today. The current streak is the run that today can extend. It includes the later date if the two touch.

### Repeats and several devices

A save first looks whether its day is there. Two saves at the same moment can't see each other, so both may store the day. That is deliberate. A unique index would make the second save wait until the first one has ended, and its day would be missing if it gave up waiting and the first one then failed. So a date can have two rows, and every date is counted once.

Nothing takes a lock for an account, and no save waits for another save's study day. Streaks are worked out when they are read, from all days there are. Two saves with neighbouring dates therefore complete a streak whichever comes first.

One wait is left. If something locks the whole table `activity_events`, such as another migration, a save waits up to 1 second for it. Then it goes through without its day.

### Achievements

Everything one save stores carries the same time, the start of its transaction. `user_milestones` keeps that time with each achievement:

| Achievement | Carries the time of |
| --- | --- |
| 10 confident outcomes | the tenth of them, in the order of their ratings |
| 5 marked papers | the fifth recorded |
| Chapter or subject | the last of its outcomes to be rated |
| Streak of 7 days | whichever of its first 7 days was stored last |

`study_summary()` adds what is new and always returns the whole list. A row is never removed or repeated, and its time never changes.

The times come from the server only. `set_syllabus_progress` and the study days set their own. Papers are inserted directly by the app, so a request could name any `created_at`. A trigger now replaces it for signed-in students. `attempt_date`, the date of the paper, stays as the student entered it. Existing papers are not changed, and neither are papers in a restored backup, which runs without a student. A time that a made-up request stored before the migration can't be recognised afterwards.

### Before something changes

The saved records are the evidence of an achievement. They hold it from the moment of the save, in the same transaction, whether or not a device ever asks. The first version of this design overlooked that a later change can destroy the evidence before anyone has asked. So the database records what has been reached right before such a change:

| Change | Recorded before it | Recorded after it |
| --- | --- | --- |
| A confident rating is changed, saved again or removed | Yes | |
| A paper is deleted | Yes | |
| Outcomes or chapters are added | Yes | |
| Outcomes or chapters are moved or deleted | Yes | Yes |
| A subject is archived, restored or deleted | Yes | Yes |

What is recorded before the change carries the times of the saves that earned it. What is new after it was completed by the change itself, for example by deleting the last open outcome of a chapter, and carries the time of the change. No study save has that time, so no device announces it as its own.

- **Why not at each save.** Two saves at the same moment can't see each other. If together they complete a chapter, neither would record it without a lock for the account. Before a later change, both are stored and visible. Saves that add a rating, a paper or a task also stay as they were: they never touch the table of achievements.
- **Older versions** never ask for a summary. Their changes are covered, because this happens in the database.
- **A change that fails or is undone** takes its recording with it. The records are still there then, and so is the evidence.
- **Overlapping changes.** If a goal is reached on one device in the same milliseconds in which another device reverses a rating it needs, the order decides. When the reversal counts as first, the goal was never reached.

No lock for an account is needed. Recording can wait for another transaction that is adding the same achievement, or for a lock on the whole table. It gives up after half a second and the student's change goes through. PostgreSQL looks for deadlocks after a full second, so it never has to end a student's change because of this.

**The remaining limit.** If recording fails, the achievement is lost only if all of this comes together: no device has asked since it was earned, the change takes its evidence away, and the table of achievements is locked for more than half a second or recording fails for another reason. The database log gets a warning. The alternative would be to refuse the student's change. After a failure where the evidence remains, the next change or summary records it. If only the recording after a change to the syllabus fails, a chapter it completed later carries the time of its last rating.

The app remembers the times of the saves that this page has finished. An achievement with one of these times is news in this tab and gets a message. All others are known without one, whether they come from another device, an import or last month. So no device has to claim, collect or confirm anything. An answer that is lost, repeated or read by another device changes nothing: the next one says the same.

A save is looked at once, by the first answer that was asked for after it. If that answer comes late, a streak that has ended since is not announced.

If a page is closed or reloaded before the message appears, that message is lost but the achievement stays. The same can happen if two devices save at the same moment and an achievement needs both saves. If their saves begin in the very same microsecond, nothing tells them apart, and both devices show the message.

### Existing students

Nothing is filled in for the past. Ratings and tasks keep only their latest change, so earlier days are missing, and the local date of older records is unknown. A rebuilt history would show wrong streaks. Counting starts with the first study activity after the migration, and the app says so.

The first summary records what the student has already achieved, with the times of those earlier saves. None of them was made by the open page, so nothing old is announced.

## Security

| Rule | How |
| --- | --- |
| No client writes | Clients still have no insert, update or delete on either table |
| Own account only | Every function takes the account from `auth.uid()`. None accepts an account ID from outside. The triggers for study days ignore a row whose owner isn't the signed-in student |
| Least privilege | Private functions that write run as their owner with an empty `search_path`. Everyone's execute right is withdrawn. `authenticated` gets the entry point, guests get nothing |
| Input | None. A client can influence only the zone in the header, and with it the date by at most one day. It can't set the time of an achievement |

## Older app versions

v1.2.4 and v1.2.5 don't call the new function, and their saves work as before. v1.2.6 also works without the migration: the counter and card stay hidden, and achievements use the browser list as in v1.2.5. The order of the two steps is therefore safe either way, but the migration should come first.

## Cost

Each account gets one small row a day. A save that counts takes about 1 to 2 ms longer. Changes that can take an achievement away work out all achievements first, see [the measured times](VALIDATION.md#waiting). The app asks for the summary when it opens, after each save that can count as study, when the date or time zone of the device changes, and when the student returns after a while. While the summary fails, a visible page asks again once a minute.

## Applying it to production

Only the owner does this, after approving the migration. Each step needs the one before it.

1. Connect the drive with the second copy. Run `npm run backup -- create`, then `npm run backup -- verify` and enter the passphrase, then `npm run backup -- status`. Stop unless status names **this new file** as opened today, reports the second copy as intact and lists nothing to do. That an earlier backup was opened doesn't count.
2. Check that the hosted gateway lets browsers send the new header. v1.2.6 sends it with study saves, so a refusal would stop the saves themselves. All four lines must contain `x-time-zone`. Otherwise stop:

   ```powershell
   "rpc/set_syllabus_progress", "rpc/set_planner_completion", "paper_attempts", "rpc/study_summary" | ForEach-Object { "$_ : " + (Invoke-WebRequest -UseBasicParsing -Method Options -Uri "https://rrvtqzjzzbidkrezqxbr.supabase.co/rest/v1/$_" -Headers @{ Origin = "https://study-buddy-hub.vercel.app"; "Access-Control-Request-Method" = "POST"; "Access-Control-Request-Headers" = "x-time-zone" }).Headers["Access-Control-Allow-Headers"] }
   ```

3. Check out the reviewed commit of v1.2.6. Look at what is waiting. The answer must name `20261228131500_study_streaks.sql` and nothing else:

   ```powershell
   npx.cmd supabase db push --dry-run
   ```

4. Apply it and confirm when it asks. Never add `--include-seed`. If a table stays busy for 1 second, it stops with an error and changes nothing. Then go back to step 3:

   ```powershell
   npx.cmd supabase db push
   ```

5. Check with a read-only query that there are 23 migrations, 11 new triggers and no unexpected change in policies or records.
6. Merge v1.2.6. Students get it through "Update now", as always.
7. Make a new backup. A backup can only be restored to a project with the same migrations.

Students can keep working during all of this. Between steps 4 and 6 their study days are already counted, in UTC and unseen.

## Undoing it

[undo-study-streaks.sql](../../../supabase/ops/undo-study-streaks.sql) removes the triggers and functions in one transaction. Run the whole file in the project's SQL editor. The app goes back to the behaviour of v1.2.5 by itself. The recorded days and achievements stay, together with the column and the index, which are harmless.

While the script waits for a busy table, saves to it wait too. It therefore gives up after 1 second for each of the five tables and changes nothing. Run it again then. Running it twice changes nothing more.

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

All study days and achievements from before the undo are still there and count at once. Work done in between adds no study day, because its date was never recorded, so a streak can have a gap. Achievements reached in between are recorded with the times of their saves and without a message.

Both paths were rehearsed on the local database, see [the checks](VALIDATION.md).
