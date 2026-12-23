-- Walk the same owner-scoped parent chain with a cached primary-key lookup.
-- Every inserted or reparented row still runs the cycle guard, including multi-row writes.
create or replace function public.prevent_custom_syllabus_node_cycle()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  ancestor uuid := new.parent_id;
  visited uuid[] := array[new.id];
begin
  if ancestor = new.id then
    raise exception 'A custom syllabus node cannot be its own parent';
  end if;
  while ancestor is not null loop
    if ancestor = any(visited) then
      raise exception 'Custom syllabus hierarchy cannot contain a cycle';
    end if;
    visited := array_append(visited, ancestor);
    select n.parent_id into ancestor from public.custom_syllabus_nodes n
      where n.id = ancestor and n.user_id = new.user_id and n.user_subject_id = new.user_subject_id;
  end loop;
  return new;
end;
$$;
revoke execute on function public.prevent_custom_syllabus_node_cycle() from public, anon, authenticated;
