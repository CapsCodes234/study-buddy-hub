-- Stops recording study days and achievements, as before v1.2.6. Run it as one script in the project's SQL editor.
-- It removes triggers and functions only. Recorded days and achievements stay, with their column and index.
-- The app notices and works as in v1.2.5. Running it twice changes nothing more.
-- Bringing it back: docs/releases/v1.2.6/MIGRATION.md#bringing-it-back
begin;
-- Saves wait while this waits for a busy table. After 1 second it gives up and changes nothing. Then run it again.
set local lock_timeout = '1s';

drop trigger if exists progress_record_new_rating on public.user_syllabus_progress;
drop trigger if exists progress_record_changed_rating on public.user_syllabus_progress;
drop trigger if exists attempts_record_paper on public.paper_attempts;
drop trigger if exists events_record_finished_task on public.calendar_events;
drop trigger if exists progress_keep_milestones on public.user_syllabus_progress;
drop trigger if exists attempts_keep_milestones on public.paper_attempts;
drop trigger if exists attempts_stamp_paper on public.paper_attempts;
drop trigger if exists nodes_keep_milestones on public.custom_syllabus_nodes;
drop trigger if exists nodes_keep_completed on public.custom_syllabus_nodes;
drop trigger if exists subjects_keep_milestones on public.user_subjects;
drop trigger if exists subjects_keep_completed on public.user_subjects;
drop function if exists public.study_summary();
drop function if exists private.study_summary();
drop function if exists private.keep_milestones();
drop function if exists private.stamp_paper();
drop function if exists private.reached_milestones(uuid);
drop function if exists private.record_study_day();
drop function if exists private.study_date(timestamptz);

commit;
