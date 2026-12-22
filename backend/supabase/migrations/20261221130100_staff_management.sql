-- Staff management from the dashboard (D-50): active flag, admin-only functions, audit entries.
-- The Auth user itself (create, ban) is handled by the API's Auth-admin client; every data write
-- here runs with the caller's JWT and re-checks that the caller is an admin.

alter table public.profiles add column if not exists is_active boolean not null default true;

-- A schedule can only be assigned to an ACTIVE staff member. Deactivating a schedule is always allowed.
create or replace function public.cleaning_schedules_check_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_active and not exists (
    select 1 from public.profiles p where p.id = new.assigned_to and p.role = 'staff' and p.is_active
  ) then
    raise exception 'ASSIGNEE_NOT_STAFF' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists cleaning_schedules_check_assignee on public.cleaning_schedules;
create trigger cleaning_schedules_check_assignee
  before insert or update of assigned_to, is_active on public.cleaning_schedules
  for each row execute function public.cleaning_schedules_check_assignee();

-- Staff directory, now with the active flag. Inactive staff are hidden unless asked for.
drop function if exists public.list_staff(text);
create or replace function public.list_staff(p_search text default null, p_include_inactive boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email, 'is_active', p.is_active)
                              order by p.name, p.id), '[]'::jsonb)
      from public.profiles p
      join auth.users u on u.id = p.id
     where p.role = 'staff'
       and (p_include_inactive or p.is_active)
       and (nullif(btrim(p_search), '') is null
            or position(lower(btrim(p_search)) in lower(p.name)) > 0
            or position(lower(btrim(p_search)) in lower(u.email)) > 0)
  );
end;
$$;

-- One staff item (internal helper for the two functions below).
create or replace function public.staff_item(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email, 'is_active', p.is_active)
    from public.profiles p
    join auth.users u on u.id = p.id
   where p.id = p_id;
$$;

-- Called by the API right after it created the Auth user (handle_new_user made the staff profile).
-- Writes the staff_created audit entry with the admin as actor. Idempotent: one entry per user.
create or replace function public.record_staff_created(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_profile from public.profiles p where p.id = p_id;
  if not found or v_profile.role <> 'staff' then
    raise exception 'STAFF_NOT_FOUND' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.audit_log a where a.action = 'staff_created' and a.payload ->> 'user_id' = p_id::text
  ) then
    insert into public.audit_log (scan_id, actor_id, action, payload)
    values (null, auth.uid(), 'staff_created',
            jsonb_build_object('user_id', v_profile.id, 'name', v_profile.name, 'is_active', v_profile.is_active));
  end if;

  return public.staff_item(p_id);
end;
$$;

-- Rename / deactivate / reactivate a staff member. Admins (including the caller) can't be changed
-- here. Deactivating also deactivates the member's active schedules (each one audited by the
-- schedule trigger); reactivating does NOT bring them back: the admin re-assigns rooms explicitly.
create or replace function public.update_staff(p_id uuid, p_name text default null, p_is_active boolean default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.profiles;
  v_new public.profiles;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  select * into v_old from public.profiles p where p.id = p_id for update;
  if not found then
    raise exception 'STAFF_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_id = auth.uid() or v_old.role <> 'staff' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;

  update public.profiles p
     set name = coalesce(nullif(btrim(p_name), ''), p.name),
         is_active = coalesce(p_is_active, p.is_active)
   where p.id = p_id
  returning * into v_new;

  if v_old.is_active and not v_new.is_active then
    update public.cleaning_schedules s set is_active = false where s.assigned_to = p_id and s.is_active;
  end if;

  if (v_new.name, v_new.is_active) is distinct from (v_old.name, v_old.is_active) then
    insert into public.audit_log (scan_id, actor_id, action, payload)
    values (null, auth.uid(), 'staff_updated',
            jsonb_build_object('user_id', v_new.id, 'name', v_new.name, 'is_active', v_new.is_active));
  end if;

  return public.staff_item(p_id);
end;
$$;

revoke execute on function public.list_staff(text, boolean) from public, anon;
revoke execute on function public.staff_item(uuid) from public, anon, authenticated;
revoke execute on function public.record_staff_created(uuid) from public, anon;
revoke execute on function public.update_staff(uuid, text, boolean) from public, anon;

grant execute on function public.list_staff(text, boolean) to authenticated;
grant execute on function public.record_staff_created(uuid) to authenticated;
grant execute on function public.update_staff(uuid, text, boolean) to authenticated;
