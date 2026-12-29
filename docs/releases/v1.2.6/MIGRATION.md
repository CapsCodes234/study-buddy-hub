# Study streaks: database design

This page was written before the migration and revised after four independent reviews. It covers `20261228131500_study_streaks.sql`, the only database change in v1.2.6. The rules for students are in [MOTIVATION.md](../../MOTIVATION.md).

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
| Function `private.record_milestones()` and seven deferred triggers | Records what has been reached as the last step of a change, see [below](#how-achievements-are-recorded) |
| Function `private.stamp_paper()` and a `before insert` trigger | A student's new paper gets the server's time in `created_at`, whatever the request says |
| Function `study_summary()` | Returns the streaks, the last days and all achievements, and makes up for a recording that failed. A thin public function that calls a private one |

No table, policy, existing function or table permission changes, and no existing row. The migration adds rows to one table only: `user_milestones` gets what students have reached so far, see [existing students](#existing-students).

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

No save waits for another save's study day. Streaks are worked out when they are read, from all days there are. Two saves with neighbouring dates therefore complete a streak whichever comes first.

If something locks the whole table `activity_events`, such as another migration, a save waits up to 1 second for it, and up to half a second more at its last step. Then it goes through without its day.

### Achievements

`user_milestones` keeps each achievement once, with the time of the change that reached it. Everything one change stores carries the same time, the start of its transaction.

| Achievement | Reached by |
| --- | --- |
| 10 confident outcomes | the save that made it ten |
| 5 marked papers | the save of the fifth |
| Chapter or subject | the save of its last open outcome, or the change to the syllabus that left none open |
| Streak of 7 days | the save that added the last missing day, in whatever order the dates arrived |

`study_summary()` always returns the whole list. A row is never removed or repeated, and its time never changes.

The times come from the server only. `set_syllabus_progress` and the study days set their own. Papers are inserted directly by the app, so a request could name any `created_at`. A trigger now replaces it for signed-in students. `attempt_date`, the date of the paper, stays as the student entered it. Existing papers are not changed, and neither are papers in a restored backup, which runs without a student. A time that a made-up request stored before the migration can't be recognised afterwards.

### How achievements are recorded

An achievement that was true in the saved records at any time has to stay, with the time of the change that reached it. That must also hold when two devices save at the same moment.

Two earlier versions failed at this. The first worked achievements out when a device asked, the second right before a change could take them away. Both looked while other changes of the student could still be unfinished. So an overlap could lose an achievement or credit the wrong change, and a change that tried several times could be refused by PostgreSQL.

Now each change records its achievements itself, as its very last step:

1. The change does its work as before. Nothing about achievements happens yet.
2. PostgreSQL begins to commit and runs the deferred triggers. The first one takes a lock for the account.
3. A new statement works out what the saved records show now, with this change in them, and adds what is missing.
4. PostgreSQL makes the change durable and visible to others. Then it gives the lock back.

| Question | Answer |
| --- | --- |
| In which order do changes count? | In the order in which they are saved. Only one change of an account can be between steps 2 and 4, unless another one [has given up waiting](#if-recording-fails). PostgreSQL gives a lock back [after the change has become visible](https://doxygen.postgresql.org/xact_8c_source.html). Start times, sequences and transaction numbers play no part, because none of them tells this order |
| What has been reached? | What the records show at step 3. The statement begins when the lock is held, so it sees every earlier change and its own, and nothing unfinished. That is exactly what this change leaves behind |
| Which change reached it? | This one, alone or as the last of several. Everything that was true before is recorded already, by the changes before it or by the migration |
| Which time does it get? | The start of this change. Two saves that overlap can therefore have times in the opposite order. If an earlier recording failed, a study save uses the time of the save that earned it |
| Who shows a message? | That is separate. The app shows one for an achievement that carries the time of one of its own saves |

#### Which changes take part

All that can add to an achievement or take away from one:

- a confident rating that is given, changed or removed
- a new study day
- papers that are added or deleted
- outcomes that are added, moved or deleted
- subjects that are archived, restored or deleted

Those that only take away are just as important. Without them, a reversal could slip in between another change's step 3 and step 4. Everything else never touches the lock: other ratings on the same day, notes, new names, the marks of a paper, and the summary. Students can't change these records in any other way. No function deletes rows outright, and the tables accept only new outcomes and papers directly.

A change to the syllabus or to a subject has a time that no study save has. So no device announces what it completes.

#### Waiting

The lock is the last one a change takes. Its holder needs nothing any more that another change of the student holds, so waiting for it can't become a deadlock between the two. A change waits up to 3 seconds for other saves at this step, which take milliseconds each, and up to half a second for anything else, such as a table that is locked as a whole. It tries once, however many rows it has. See [the measured times](VALIDATION.md#waiting). The time limit for a request doesn't cover this step, because PostgreSQL stops that clock before it commits. None of this rules out every deadlock or limits the time of a change as a whole. Somebody who locks several tables by hand can still cause one, for example.

Each account has its own lock, so students never wait for each other here.

#### If recording fails

A change that is refused, undone or cancelled takes its recording with it. If only the recording fails, the change is saved and the database log gets a warning. It keeps its place in the order, because the lock stays until the change is visible. The next change that takes part, or the next summary, then records what is still true. Three limits remain. The alternative would be to refuse the student's work.

**An achievement can be lost.** That needs two things: recording fails when it is reached, and its evidence is removed before anything makes up for the failure. v1.2.6 asks for a summary after every study save. Older versions never ask, so there it takes the next change.

**The credit can go elsewhere.** The time of an achievement that is made up for is worked out from the records as they are then:

| After a failure, the first thing that happens | Who gets the credit |
| --- | --- |
| Another study save or a summary | The study save that reached it, as it should be. If a change to the syllabus or to a subject had completed it, an earlier study save |
| The same outcome is rated down and confident again | The later rating |
| A change to the syllabus or to a subject | That change |

**An achievement can be recorded that was never quite true.** A change that gives up waiting for the lock is saved before the one it waited for. If it took something away, the other one has counted that already. The other one would have to stop for 3 seconds at its last step. The app can't cause that, because all that is left there is to write the change to the disk.

#### For later migrations

One that changes rows of these tables and then alters the same table has to run `set constraints all immediate` in between. Otherwise PostgreSQL stops it because of the waiting triggers.

### Other designs that were tried

| Design | Result on the local database |
| --- | --- |
| The same lock at the start of every change | Correct as well, and the waiting was about the same. But the functions that save study work would all have to change, the undo would have to change them back, and a later function that forgets the lock would break the order without a sign. A change that waits for something else would also hold up the whole account |
| The same lock in ordinary triggers | Without a time limit, PostgreSQL refused one of two overlapping changes in two of eight cases. With half a second, three of eight cases lost an achievement or its time |
| A journal of all changes, worked through later | Sequence, transaction number, start time and write time all gave wrong results, because none of them tells the order in which changes were saved. This database doesn't keep commit times, and switching them on needs a restart. With the lock a journal would be correct, but no longer needed |
| Serializable transactions | 100 of 120 ordinary ratings from four devices were refused. v1.2.4 and v1.2.5 show that as an error |
| Counters that are kept up to date | Not tried. They need the same lock in the same place as ordinary triggers, and they can drift from the records |

### Messages

The app remembers the times of the saves that this page has finished. An achievement with one of these times is news in this tab and gets a message. All others are known without one, whether they come from another device, an import or last month. So no device has to claim, collect or confirm anything. An answer that is lost, repeated or read by another device changes nothing: the next one says the same.

A save is looked at once, by the first answer that was asked for after it. If that answer comes late, a streak that has ended since is not announced.

If a page is closed or reloaded before the message appears, that message is lost but the achievement stays. If two devices save at the same moment and an achievement needs both saves, the one that is saved last shows the message. If their saves begin in the very same microsecond, nothing tells them apart, and both show it.

### Existing students

No study day is filled in for the past. Ratings and tasks keep only their latest change, so earlier days are missing, and the local date of older records is unknown. A rebuilt history would show wrong streaks. Counting starts with the first study activity after the migration, and the app says so.

What a student has already achieved is recorded by the migration itself, with the times of those earlier saves. Otherwise the first change after it would look as if it had reached all of that. No save of an open page has one of these times, so nothing old is announced.

## Security

| Rule | How |
| --- | --- |
| No client writes | Clients still have no insert, update or delete on either table |
| Own account only | Every function takes the account from `auth.uid()`. None accepts an account ID from outside. The triggers ignore a row whose owner isn't the signed-in student |
| Least privilege | Private functions that write run as their owner with an empty `search_path`. Everyone's execute right is withdrawn. `authenticated` gets the entry point, guests get nothing |
| Input | None. A client can influence only the zone in the header, and with it the date by at most one day. It can't set the time of an achievement |

## Older app versions

v1.2.4 and v1.2.5 don't call the new function, and their saves work as before. v1.2.6 also works without the migration: the counter and card stay hidden, and achievements use the browser list as in v1.2.5. The order of the two steps is therefore safe either way, but the migration should come first.

## Cost

Each account gets one small row a day and one for each achievement. With 300 outcomes, a change that takes part in recording took 2 to 9 ms longer than in v1.2.5. In a very large workspace it was mostly 10 to 20 ms. Everything else takes as long as before, see [the measurements](VALIDATION.md#cost-of-recording). After a large import PostgreSQL can believe for a while that the tables are still small, and [the calculation](VALIDATION.md#defects-of-our-own) is written so that this doesn't slow it down. The app asks for the summary when it opens, after each save that can count as study, when the date or time zone of the device changes, and when the student returns after a while. While the summary fails, a visible page asks again once a minute.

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

4. Apply it and confirm when it asks. Never add `--include-seed`. It runs as one transaction, so an error changes nothing. A tool that ran its statements one by one would be stopped before the first change. It takes all six tables at once or none, so it never keeps one while it waits for another. Saves wait while it runs, which took between 0.3 and 2.2 seconds in rehearsals with 100 students. If the tables stay busy for 5 seconds, it stops with an error. Then go back to step 3:

   ```powershell
   npx.cmd supabase db push
   ```

5. Check with a read-only query that there are 23 migrations, 12 new triggers and no unexpected change in policies or records. New rows are in `user_milestones` only.
6. Merge v1.2.6. Students get it through "Update now", as always.
7. Make a new backup. A backup can only be restored to a project with the same migrations.

Students can keep working during all of this. Between steps 4 and 6 their study days are already counted, in UTC and unseen.

## Undoing it

[undo-study-streaks.sql](../../../supabase/ops/undo-study-streaks.sql) removes the triggers and functions in one transaction. Run the whole file in the project's SQL editor. The app goes back to the behaviour of v1.2.5 by itself. The recorded days and achievements stay, together with the column and the index, which are harmless.

It takes all six tables at once or none, so students can go on working while it waits. If the tables stay busy for 5 seconds, it gives up and changes nothing. Run it again then. Running it twice changes nothing more.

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

All study days and achievements from before the undo are still there and count at once. Work done in between adds no study day, because its date was never recorded, so a streak can have a gap. Achievements reached in between are recorded by the copy, with the times of their saves and without a message.

Both paths were rehearsed on the local database, see [the checks](VALIDATION.md).
