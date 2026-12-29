-- Stops recording study days and achievements, as before v1.2.6. Run it as one script in the project's SQL editor.
-- It removes triggers and functions only. Recorded days and achievements stay, with their column and index.
-- The app notices and works as in v1.2.5. Running it twice changes nothing more.
-- Bringing it back: docs/releases/v1.2.6/MIGRATION.md#bringing-it-back
begin;
-- All tables at once or none. So it never keeps one from the students while it waits for another. It tries for 5 seconds.
do $$ begin
  for attempt in 1..50 loop
    begin
      lock table public.user_subjects, public.custom_syllabus_nodes, public.user_syllabus_progress, public.paper_attempts,
        public.calendar_events, public.activity_events in access exclusive mode nowait;
      return;
    exception when lock_not_available then perform pg_sleep(0.1);
    end;
  end loop;
  raise exception 'The tables are busy. Nothing has been changed. Run the script again.' using errcode = '55P03';
end $$;

drop trigger if exists progress_record_new_rating on public.user_syllabus_progress;
drop trigger if exists progress_record_changed_rating on public.user_syllabus_progress;
drop trigger if exists attempts_record_paper on public.paper_attempts;
drop trigger if exists events_record_finished_task on public.calendar_events;
drop trigger if exists progress_milestones_new on public.user_syllabus_progress;
drop trigger if exists progress_milestones_changed on public.user_syllabus_progress;
drop trigger if exists attempts_milestones on public.paper_attempts;
drop trigger if exists events_milestones on public.activity_events;
drop trigger if exists nodes_milestones_new on public.custom_syllabus_nodes;
drop trigger if exists nodes_milestones_changed on public.custom_syllabus_nodes;
drop trigger if exists subjects_milestones on public.user_subjects;
drop trigger if exists attempts_stamp_paper on public.paper_attempts;
drop function if exists public.study_summary();
drop function if exists private.study_summary();
drop function if exists private.record_milestones();
drop function if exists private.stamp_paper();
drop function if exists private.reached_milestones(uuid);
drop function if exists private.record_study_day();
drop function if exists private.study_date(timestamptz);

commit;
