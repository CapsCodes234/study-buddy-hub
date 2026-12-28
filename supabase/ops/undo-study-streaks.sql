-- Stops recording study days and achievements, as before v1.2.6. Run it as one script in the project's SQL editor.
-- It removes triggers and functions only. Recorded days and achievements stay, with their column and index.
-- The app notices and works as in v1.2.5. Running it twice changes nothing more.
-- Bringing it back: docs/releases/v1.2.6/MIGRATION.md#bringing-it-back
begin;
-- Saves wait while this waits for a busy table. After 2 seconds it gives up and changes nothing. Then run it again.
set local lock_timeout = '2s';

drop trigger if exists progress_begin_new_rating on public.user_syllabus_progress;
drop trigger if exists progress_begin_changed_rating on public.user_syllabus_progress;
drop trigger if exists progress_record_new_rating on public.user_syllabus_progress;
drop trigger if exists progress_record_changed_rating on public.user_syllabus_progress;
drop trigger if exists attempts_begin_paper on public.paper_attempts;
drop trigger if exists attempts_record_paper on public.paper_attempts;
drop trigger if exists events_record_finished_task on public.calendar_events;
drop function if exists public.study_summary(text);
drop function if exists public.take_milestones(text[], uuid);
drop function if exists private.study_summary(text);
drop function if exists private.take_milestones(text[], uuid);
drop function if exists private.record_study_day();
drop function if exists private.begin_milestones();
drop function if exists private.record_streaks(uuid);
drop function if exists private.start_milestones(uuid);
drop function if exists private.reached_milestones(uuid);
drop function if exists private.lock_study(uuid);
drop function if exists private.study_date(text, timestamptz);

commit;
