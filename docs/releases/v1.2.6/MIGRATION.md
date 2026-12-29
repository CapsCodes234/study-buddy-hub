# Study streaks: database design

This page was written before the migration and revised after six independent reviews. It covers `20261228131500_study_streaks.sql`, the only database change in v1.2.6. The rules for students are in [MOTIVATION.md](../../MOTIVATION.md).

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
| Function `private.take_turn(account)` | Puts the changes of one account in order, see [below](#how-study-days-and-achievements-are-recorded) |
| Function `private.record_study_day()` and four deferred triggers | As the last step of a change, decides whether it was study. If so, adds the day and the streak that it completes |
| Function `private.record_milestones()` and six deferred triggers | As the last step of a change, records the other achievements |
| Functions `private.reached_streaks(account)` and `private.reached_milestones(account)` | Work out what has been achieved and by which save: streaks from the stored days, everything else from the study records |
| Function `private.stamp_paper()` and a `before insert` trigger | A student's new paper gets the server's time in `created_at`, whatever the request says |
| Function `study_summary()` | Returns the streaks, the last days and all achievements, and makes up for a recording that failed. A thin public function that calls a private one |

No table, policy, existing function or table permission changes, and no existing row. The migration adds rows to one table only: `user_milestones` gets what students have reached so far, see [existing students](#existing-students).

### Which saves count

The change itself has to be study:

| Save | Counts when |
| --- | --- |
| New rating | The rating isn't empty |
| Changed rating | The value differs from before and isn't empty |
| New paper attempt | Always: this table holds marked papers only. A planned paper is a calendar entry and becomes an attempt when it gets a mark |
| Task finished | `completed_at` goes from empty to a time. Only `set_planner_completion` can do that, and it accepts study sessions, tasks and assignments |

And it has to belong to something the student still studies when it is saved. A rating counts for a learning outcome that isn't deleted, not for a chapter or subtopic. Its subject must be neither archived nor deleted, and the same goes for papers and for tasks that have a subject. A deleted rating, paper or task never counts.

The first question is answered when the work is written, because the answer can't change any more. The second one is answered as the last step of the save. Unless [something goes wrong](#if-recording-fails), no other change of the account can come in between then. So if another device changes the same subject or outcome at that moment, the order in which the two are saved decides:

| Another device | It is saved after the study | It is saved before the study |
| --- | --- | --- |
| archives or deletes the subject, deletes the outcome or turns it into a chapter | The day counts, and stays | No study day |
| restores the subject | No study day. The achievements come with the restored records, but never a day | The day counts |
| undoes what it did | It makes no difference | It makes no difference |

Triggers were chosen over changes to the three write paths because papers have no function of their own, and because students who still run an older version are then counted too.

Two kinds of save are left out. Imports of an earlier backup give every record an operation ID that is a version 8 UUID, while the app's own saves use random version 4 IDs. Changes made without the student's own sign-in, such as administration or a restore, have no `auth.uid()`.

An error in this part doesn't undo the study work. If the day can't be added, the save goes through and the database log gets a warning. The next study save on that date adds it. If there is none, the day stays missing. So a study day isn't guaranteed for every save. What else can go wrong, also when the whole change is cancelled, is explained [below](#waiting).

### Dates and time zones

- The moment is always the server's. A wrong device clock changes nothing, and a client can't send a date.
- The app sends the device's time zone with every request that needs a date, in the header `x-time-zone`. The database remembers no zone, so none can be out of date, and two devices in different zones can't disturb each other.
- The date is that of the moment when the save began, also if midnight comes before it is finished. Later travel doesn't move past days.
- A date can't be more than 14 hours ahead of UTC or 12 behind. Anything else gives the UTC date: no zone, an unknown one or an unreadable header.

Trade-offs: a device that still runs an older version sends no zone, so its days are counted in UTC. Travelling west can bring the same date twice, which counts once. Travelling east can skip a date and end a streak.

After travelling west a day later than today can already be recorded. "Today is done" then still means today's own date, and the last 7 and 30 days still end today. The current streak is the run that today can extend. It includes the later date if the two touch.

### Repeats and several devices

A save first looks whether its date is stored already. Then there is nothing left to decide, because a stored day stays whatever happens to the work. The save waits for nobody. Only the first study save of a date takes its turn, as described [below](#how-study-days-and-achievements-are-recorded). So saves at the same moment normally store a date once.

The index isn't unique, on purpose. A save that [didn't get its turn](#if-recording-fails) stores its day without it, and then a date can have two rows. With a unique index it would have to wait for the other save again, and would fail if that takes too long. Every date is counted once.

Streaks are worked out from all days there are. Two saves with neighbouring dates therefore complete a streak whichever comes first.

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

### How study days and achievements are recorded

A study day has to count if the subject and the outcome were active when the work was saved, and only then. An achievement that was true in the saved records at any time has to stay, with the time of the change that reached it. Both must also hold when two devices save at the same moment.

Three earlier versions failed at this. The first worked achievements out when a device asked, the second right before a change could take them away. The third recorded achievements in the right order, but still decided about the study day while the work was being written. Each time something looked while other changes of the student could still be unfinished. So an overlap could lose a day or an achievement, record one that wasn't due, or credit the wrong change.

Now each change records all of this itself, as its very last step:

1. The change does its work as before. Nothing about study days or achievements happens yet. PostgreSQL keeps each changed row with the waiting triggers, and the request keeps its time, its time zone and its student.
2. PostgreSQL begins to commit and runs the deferred triggers. The first one that needs to takes a lock for the account. The change has its turn.
3. New statements look at the saved records as they are now, with this change in them. If it was study, they add the date and the streak it completes. They also add the other achievements that have been reached.
4. PostgreSQL makes the change durable and visible to others. Then it gives the lock back.

| Question | Answer |
| --- | --- |
| In which order do changes count? | In the order in which they are saved. Only one change of an account can be between steps 2 and 4, unless another one [didn't get its turn](#if-recording-fails). PostgreSQL gives a lock back [after the change has become visible](https://doxygen.postgresql.org/xact_8c_source.html). Start times, sequences and transaction numbers play no part, because none of them tells this order |
| Was it study? What has been reached? | What the records show at step 3. The statements begin when the lock is held, so they see every earlier change and their own, and nothing unfinished. That is exactly what this change leaves behind |
| Which change reached it? | This one, alone or as the last of several. Everything that was true before is recorded already, by the changes before it or by the migration |
| Which time does it get? | The start of this change. Two saves that overlap can therefore have times in the opposite order. If an earlier recording failed, a study save uses the time of the save that earned it |
| What if one of these things can't be recorded? | The day, the streaks and the other achievements are added in parts of their own, so a failure of one leaves the others alone. Two things can't be separated: a streak needs its day, and all three need the account itself |
| Who shows a message? | That is separate. The app shows one for an achievement that carries the time of one of its own saves |

#### Which changes take part

All that can add to a study day or an achievement, or take away from one:

- the first study save on a date
- a confident rating that is given, changed or removed
- papers that are added or deleted
- outcomes that are added, moved, deleted or turned into chapters
- subjects that are archived, restored or deleted

Those that only take away are just as important. Without them, a reversal could slip in between another change's step 3 and step 4. Everything else never touches the lock: other study saves on a date that is stored, notes, new names, the marks of a paper, and the summary. Students can't change these records in any other way. No function deletes rows outright, and the tables accept only new outcomes, papers and planner entries directly. An entry that is new and finished already isn't study.

A change to the syllabus or to a subject has a time that no study save has. So no device announces what it completes.

#### Waiting

The lock is the last one a change takes that another change of the student can hold as well. Whoever holds it needs nothing more from them, so two changes don't end up in a deadlock over it. Each wait has a limit:

| A change waits for | At most | If it takes longer |
| --- | --- | --- |
| its turn | 3 seconds, for all changes before it together | The day is judged by what can be seen then. Achievements follow later |
| a table that its study day needs, if something has locked it as a whole | 1 second | No study day. Achievements are recorded, unless they need the same table |
| a table that its achievements need, if something has locked it as a whole | half a second | The day is stored, unless it needs the same table. Achievements follow later |
| the account itself, if somebody is just deleting it | half a second | Neither a day nor achievements |

It tries once for all of its rows. For its day, a save needs the table of study days and the tables of its own kind of work:

| Study save | Tables that its study day needs |
| --- | --- |
| Rating | study days, subjects, ratings and **both** tables of outcomes |
| Marked paper | study days, subjects and papers |
| Finished task | study days, planner entries and, if the task has a subject, subjects |

So something that has locked the papers can't cost a rating its study day. Achievements are worked out from subjects, outcomes, ratings and papers together, so each of these tables can delay them.

**A rating needs one table more than it should.** Outcomes are kept in two tables: `custom_syllabus_nodes` holds the student's own syllabus, `syllabus_nodes` the shared one. Each rating belongs to an outcome in one of them, and the app only rates outcomes of the student's own syllabus. But the check waits for both tables and reads both. So if something locks the shared table as a whole for more than a second, a changed rating is saved without its study day, although it has nothing to do with that table. [Measured](VALIDATION.md#sixth-review): the rating was stored after 1,008 ms and its achievement was recorded, but its study day was missing. The next study save on that date adds the day. If there is none, it stays missing.

The app doesn't lock whole tables like this. A later migration or maintenance by hand can.

These limits belong to single waits, because PostgreSQL applies `lock_timeout` to each lock anew. They don't limit the time of a change as a whole: waits can add up, and the work itself takes time too. The time limit for a request doesn't cover this step either, because PostgreSQL stops that clock before it commits.

A turn normally takes milliseconds, see [the measured times](VALIDATION.md#cost-of-recording). Still, three seconds can pass in ordinary use. The wait covers the whole queue, so many changes of one account at the same moment, a very large workspace, a busy server or a slow disk can use them up. How often that happens in production isn't known.

A change can also be cancelled while it waits. That is [something else than an error in recording](#if-recording-fails), because it undoes the student's work as well.

None of this rules out every deadlock. Somebody who locks several tables by hand can still cause one. And if an account is deleted while one of its saves is running, the two can end up waiting for each other. PostgreSQL then aborts one of them so that the other can go on. **It can be either one**, and [its manual](https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-DEADLOCKS) says that nobody should rely on which:

- If it is the deletion, it ends with an error and has to be repeated.
- If it is the save, nothing of it is stored. The app treats it like any other save that failed.

In the tests of the last step, the deletion was refused and the student's work was stored. In a constructed case with a save that was still writing, it was once the one and once the other, [with v1.2.5 as well](VALIDATION.md#sixth-review). These are observations, not guarantees. Students can't delete accounts in the app.

Each account has its own lock, so students never wait for each other here.

#### If recording fails

A change that is refused or undone takes its recording with it. At its last step, three things have to be told apart:

| What goes wrong | The student's work | Study day and achievements |
| --- | --- | --- |
| **The change doesn't get its turn.** Normally because the three seconds are over. But `private.take_turn()` also catches every other error that PostgreSQL reports while it takes the lock, for example a deadlock that it has found. Only a cancellation gets through | Saved, with a warning in the database log | The day is judged without the order, by what can be seen at that moment. That is a best effort and can be wrong, see the last limit below. Achievements follow later |
| **The recording fails,** for example because a table is locked | Saved, with a warning in the database log | What failed is missing for now. If the change had its turn, it keeps its place in the order, because the lock stays until the change is visible |
| **The change is cancelled,** its connection ends, or the server stops | Not saved. No part of this design catches that, so PostgreSQL undoes the whole change. The app treats it like any other save that failed | Undone with it |

What is missing and still true is added later: a day by the next study save on that date, a streak by the next new study day, any other achievement by the next change that takes part. A summary adds all achievements. Four limits remain. The alternative would be to refuse the student's work.

**A study day can be missing.** That happens if adding it fails and no other study save follows on that date. Adding it fails when [one of the tables it needs](#waiting), for a rating also the shared table of outcomes, is locked as a whole for more than a second, or when somebody is just deleting the account. The second case matters only if the deletion is then undone.

**An achievement can be lost.** That needs two things: recording fails when it is reached, and its evidence is removed before anything makes up for the failure. v1.2.6 asks for a summary after every study save. Older versions never ask, so there it takes the next change. A streak can't be lost this way, because its days stay.

**The credit can go elsewhere.** The time of an achievement that is made up for is worked out from the records as they are then:

| After a failure, the first thing that happens | Who gets the credit |
| --- | --- |
| Another study save or a summary | The study save that reached it, as it should be. If a change to the syllabus or to a subject had completed it, an earlier study save |
| The same outcome is rated down and confident again | The later rating |
| A change to the syllabus or to a subject | That change |

**The answer can be that of the wrong moment.** A change that doesn't get its turn is normally saved before the one it waited for, and can't see what that one does. If the other one is just archiving the subject, a study day can count that shouldn't. If it is just restoring it, the day can be missing. If the change without a turn took something away, the other one may have counted that already. Then an achievement is recorded that was never quite true. Normally this takes a wait of more than three seconds. Any other error that is caught while the lock is taken has the same effect.

#### For later migrations

- One that changes rows of these tables and then alters the same table has to run `set constraints all immediate` in between. Otherwise PostgreSQL stops it because of the waiting triggers.
- A function that does several kinds of work in one transaction has to change subjects and outcomes first, then ratings and papers, as today's functions do. The first row that takes part decides whether achievements are credited to a study save or to a change of the syllabus.
- A migration that locks one of the [tables of a study day](#waiting) as a whole for more than a second can cost the saves of that moment their study day. For ratings that includes the shared `syllabus_nodes`.
- Whatever decides if work counts, such as `is_archived` or the kind of an outcome, needs a trigger that takes part. A new column of that kind needs one too.
- All of this relies on the isolation level `read committed`, which the API uses. In a stricter one, a change that waited for its turn wouldn't see what was saved meanwhile.
- `private.take_turn()` must not be called in a block that catches errors. PostgreSQL gives back what such a block has locked when it fails.

### Other designs that were tried

| Design | Result on the local database |
| --- | --- |
| Deciding about the study day while the work is written, as before | Wrong in 12 of 56 overlaps, see [the fifth review](VALIDATION.md#fifth-review) |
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

Each account gets one small row a day and one for each achievement. With 300 outcomes, a change that takes part in recording typically took 1 to 4 ms longer than in v1.2.5. In a very large workspace it was 6 to 11 ms, and about 30 ms for the deletion of a subject with 1,250 outcomes. Everything else takes about as long as before, see [the measurements](VALIDATION.md#cost-of-recording). After a large import PostgreSQL can believe for a while that the tables are still small. [The calculation](VALIDATION.md#defects-of-our-own) is written to steer it away from the plans that become slow then. That worked in every state that was tried, but it isn't a guarantee for every plan. The app asks for the summary when it opens, after each save that can count as study, when the date or time zone of the device changes, and when the student returns after a while. While the summary fails, a visible page asks again once a minute.

## Applying it to production

Only the owner does this, after approving the migration. Each step needs the one before it. The backup in step 1 and the [signed-in check](#the-signed-in-check) in step 6 are mandatory, and nothing in this document stands in for them.

1. Connect the drive with the second copy. Run `npm run backup -- create`, then `npm run backup -- verify` and enter the passphrase, then `npm run backup -- status`. Stop unless status names **this new file** as opened today, reports the second copy as intact and lists nothing to do. That an earlier backup was opened doesn't count.
2. Check that the hosted gateway lets browsers send the new header. v1.2.6 sends it with study saves, so a refusal would stop the saves themselves. All four lines must contain `x-time-zone`. Otherwise stop. This asks only what a browser may send. It says nothing about whether the time zone of a signed-in save arrives, which is step 6:

   ```powershell
   "rpc/set_syllabus_progress", "rpc/set_planner_completion", "paper_attempts", "rpc/study_summary" | ForEach-Object { "$_ : " + (Invoke-WebRequest -UseBasicParsing -Method Options -Uri "https://rrvtqzjzzbidkrezqxbr.supabase.co/rest/v1/$_" -Headers @{ Origin = "https://study-buddy-hub.vercel.app"; "Access-Control-Request-Method" = "POST"; "Access-Control-Request-Headers" = "x-time-zone" }).Headers["Access-Control-Allow-Headers"] }
   ```

3. Check out the reviewed commit of v1.2.6. Look at what is waiting. The answer must name `20261228131500_study_streaks.sql` and nothing else:

   ```powershell
   npx.cmd supabase db push --dry-run
   ```

4. Apply it and confirm when it asks. Never add `--include-seed`. It runs as one transaction, so an error changes nothing. A tool that ran its statements one by one would be stopped before the first change. It takes all six tables at once or none, so it never keeps one while it waits for another. Saves wait while it runs, which took between 0.3 and 2.3 seconds in rehearsals with 100 students. If the tables stay busy for 5 seconds, it stops with an error. Then go back to step 3:

   ```powershell
   npx.cmd supabase db push
   ```

5. Check with a read-only query that there are 23 migrations, 11 new triggers and no unexpected change in policies or records. New rows are in `user_milestones` only.
6. Do [the signed-in check](#the-signed-in-check) on the hosted project. It needs its own approval, because it creates three made-up accounts there and saves with them. If anything differs, don't merge. Students stay on v1.2.5, which doesn't send the header.
7. Merge v1.2.6. Students get it through "Update now", as always.
8. Make a new backup. A backup can only be restored to a project with the same migrations.

Students can keep working during all of this. Between steps 4 and 7 their study days are already counted, in UTC and unseen.

### The signed-in check

It shows that the time zone of a signed-in save really reaches the hosted database. Ratings, marked papers and finished tasks take different ways there, so each has to prove it on its own. **Each one is therefore the first study save of its own account.** Once a date is stored, a later save on it adds nothing, and a fault in its time zone could stay unnoticed.

1. Choose a time zone in which it is another date than in UTC at that moment, or a lost time zone can't be noticed. From 10:00 UTC on, `Pacific/Kiritimati` is a day ahead. Before 11:00 UTC, `Pacific/Pago_Pago` is a day behind.
2. Make three made-up accounts, one each for the rating, the paper and the task. Never use a student's account.
3. Open the preview of the reviewed commit in a browser with that time zone and sign in with the first account. Prepare what the save needs: a subject with an outcome, or a planner task for today. None of this is study. The app has to show a streak of 0 and no study day yet.
4. Do the one save: rate an outcome, record a marked paper, or finish the task. Nothing else that counts as study.
5. Compare all three places:

   | Where | What has to be there |
   | --- | --- |
   | The request of the save: `rpc/set_syllabus_progress`, `paper_attempts` or `rpc/set_planner_completion` | An answer of 200 or 201, the student's sign-in, and `x-time-zone` with the chosen zone |
   | The stored day, read with a query for this account only | Exactly one row with `event_type = 'study_day'`. Its `study_date` is the date in the chosen zone, not that of UTC, and its `entity_type` is `rating`, `paper` or `task` |
   | The next answer of `rpc/study_summary`, asked with the same sign-in and zone | `today` is the date in the chosen zone, `days` holds this date and no other, and `current`, `best` and `total` are 1 |

   The number in the app isn't enough. When the time zone was taken away on purpose in a rehearsal, the paper was stored with the date of UTC, and the streak still said 1. Only the stored day and `days` showed the fault.

6. Repeat steps 3 to 5 with the other two accounts.
7. Close all windows of the three accounts and delete them. If a deletion ends with an error, [repeat it](#waiting). Then confirm that nothing of them is left.

This was rehearsed on the local stack with all three kinds of saves, see [the checks](VALIDATION.md#sixth-review). It hasn't been done on the hosted project yet.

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

All study days and achievements from before the undo are still there and count at once. Work done in between adds no study day, because its date was never recorded, so a streak can have a gap. Achievements reached in between are recorded by the copy if the records still show them, with the times of their saves and without a message. One that was reached and lost again while the functions were gone can't be found any more, because nothing wrote it down. If an outcome was rated down and confident again, the later rating gets the credit.

Both paths were rehearsed on the local database, see [the checks](VALIDATION.md).
