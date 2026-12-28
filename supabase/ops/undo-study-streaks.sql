-- Stops recording study days and achievements, as before v1.2.6. Run it as one script in the project's SQL editor.
-- It removes triggers and functions only. Recorded days and achievements stay, with their column and index.
-- The app notices and works as in v1.2.5. Afterwards, add a migration that does the same,
-- so that the repository and the database agree again.
begin;

do $guard$
begin
  if to_regprocedure('private.record_study_day()') is null then
    raise exception 'Study streaks are not installed here. Nothing was changed.';
  end if;
end
$guard$;

drop trigger progress_record_new_rating on public.user_syllabus_progress;
drop trigger progress_record_changed_rating on public.user_syllabus_progress;
drop trigger attempts_record_paper on public.paper_attempts;
drop trigger events_record_finished_task on public.calendar_events;
drop function public.study_summary(text), public.take_milestones();
drop function private.study_summary(text), private.take_milestones();
drop function private.record_study_day();
drop function private.study_date(text, timestamptz);

commit;
