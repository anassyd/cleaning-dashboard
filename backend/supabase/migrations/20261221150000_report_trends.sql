-- Daily cleaning trends for the admin dashboard (GET /reports/trends).
-- Reuses schedule_occurrences, so "done", "missed" and "late" mean exactly what the other reports mean:
--   done   : scanned inside the window (on time)
--   late   : not done in the window, but scanned later the same facility day (late_scan_id)
--   missed : not done and no late scan, once the window has ended (missed or overdue)
--   scheduled counts every occurrence, including today's still-due ones.
-- onTimeRate = done / (done + late + missed), null when nothing has closed yet that day.
-- Returns the current period (p_days ending today, facility time zone), its totals, and the totals of
-- the previous period of the same length so the UI can show deltas. Admin only.
create or replace function public.report_trends(p_days integer, p_now timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date;
  v_from  date;
  v_prev  date;
  v_out   jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_days is null or p_days < 1 or p_days > 93 then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  v_today := (p_now at time zone public.app_timezone())::date;
  v_from  := v_today - (p_days - 1);
  v_prev  := v_from - p_days;

  with occ as (
    select o.occurrence_date as d,
           case
             when o.status = 'done' then 'done'
             when o.status in ('missed', 'overdue') and o.late_scan_id is not null then 'late'
             when o.status in ('missed', 'overdue') then 'missed'
             else 'due'
           end as k
      from public.schedule_occurrences(v_prev, v_today, null, null, p_now) o
  ),
  days as (
    select g.d::date as d
      from generate_series(v_from, v_today, interval '1 day') as g(d)
  ),
  per_day as (
    select dd.d,
           count(o.k)                                  as scheduled,
           count(*) filter (where o.k = 'done')        as done,
           count(*) filter (where o.k = 'late')        as late,
           count(*) filter (where o.k = 'missed')      as missed
      from days dd
      left join occ o on o.d = dd.d
     group by dd.d
  ),
  totals as (
    select case when o.d >= v_from then 'current' else 'previous' end as p,
           count(*)                                  as scheduled,
           count(*) filter (where o.k = 'done')      as done,
           count(*) filter (where o.k = 'late')      as late,
           count(*) filter (where o.k = 'missed')    as missed
      from occ o
     group by 1
  )
  select jsonb_build_object(
    'days', p_days,
    'from', v_from,
    'to', v_today,
    'series', coalesce((
      select jsonb_agg(jsonb_build_object(
               'date', pd.d,
               'scheduled', pd.scheduled,
               'done', pd.done,
               'late', pd.late,
               'missed', pd.missed,
               'onTimeRate', case when pd.done + pd.late + pd.missed = 0 then null
                                  else round(pd.done::numeric / (pd.done + pd.late + pd.missed), 4) end
             ) order by pd.d)
        from per_day pd
    ), '[]'::jsonb),
    'totals', public.report_trends_totals((select to_jsonb(t) from totals t where t.p = 'current')),
    'previous', public.report_trends_totals((select to_jsonb(t) from totals t where t.p = 'previous'))
  ) into v_out;

  -- Today's occurrences, one row per schedule, for the "Rooms today" table and the "Next due" card.
  -- status: done | late (scanned after the window) | overdue (window ended, no scan) | due (window ahead or open).
  v_out := v_out || jsonb_build_object('today', coalesce((
    select jsonb_agg(jsonb_build_object(
             'scheduleId', o.schedule_id,
             'room', jsonb_build_object('id', r.id, 'name', r.name, 'floor', r.floor),
             'assignedTo', jsonb_build_object('id', p.id, 'name', p.name),
             'windowStart', to_char(s.window_start, 'HH24:MI'),
             'windowEnd', to_char(s.window_end, 'HH24:MI'),
             'status', case
                         when o.status = 'done' then 'done'
                         when o.late_scan_id is not null then 'late'
                         when o.status = 'overdue' then 'overdue'
                         else 'due'
                       end
           ) order by o.window_start_ts, r.name)
      from public.schedule_occurrences(v_today, v_today, null, null, p_now) o
      join public.cleaning_schedules s on s.id = o.schedule_id
      join public.rooms r on r.id = o.room_id
      join public.profiles p on p.id = o.assigned_to
  ), '[]'::jsonb));

  return v_out;
end;
$$;

-- Internal helper: one totals object (zeros when the period had no occurrences).
create or replace function public.report_trends_totals(p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with v as (
    select coalesce((p_row ->> 'scheduled')::int, 0) as scheduled,
           coalesce((p_row ->> 'done')::int, 0)      as done,
           coalesce((p_row ->> 'late')::int, 0)      as late,
           coalesce((p_row ->> 'missed')::int, 0)    as missed
  )
  select jsonb_build_object(
    'scheduled', v.scheduled,
    'done', v.done,
    'late', v.late,
    'missed', v.missed,
    'onTimeRate', case when v.done + v.late + v.missed = 0 then null
                       else round(v.done::numeric / (v.done + v.late + v.missed), 4) end
  )
  from v;
$$;

revoke execute on function public.report_trends(integer, timestamptz) from public, anon;
revoke execute on function public.report_trends_totals(jsonb) from public, anon, authenticated;
grant execute on function public.report_trends(integer, timestamptz) to authenticated;
