-- Local demo seed. Runs after the migrations on `supabase db reset` (config.jsonc: db.seed).
-- Source: DATABASE_DESIGN §8.
--
-- LOCAL STACK ONLY. The demo passwords below are public demo credentials that the README
-- must state (DL-04). They are not secrets, and this file must never run on a hosted project.
-- The seed is written in SQL so P1 needs no application dependencies. A TypeScript seed with
-- the service role can replace it later (see DECISIONS, D-29).
--
-- History is written directly as the migration owner, because record_scan refuses scans older
-- than 7 days. Each audit row is built from the stored scan row, so the chain still verifies.
-- Room and schedule changes go through the normal triggers, with an admin JWT set below, so
-- they are audited the same way as real changes.

do $seed$
declare
  v_admin   uuid := 'a0000000-0000-4000-8000-000000000001';
  v_staff   uuid[] := array[
    'a0000000-0000-4000-8000-000000000011',
    'a0000000-0000-4000-8000-000000000012',
    'a0000000-0000-4000-8000-000000000013',
    'a0000000-0000-4000-8000-000000000014'
  ]::uuid[];
  v_room_105 uuid;
  v_old_token text;
  v_new_token text;
begin
  -- Idempotent: a seeded database is left alone.
  if exists (select 1 from auth.users where email = 'admin@cleaningplan.test') then
    return;
  end if;

  -- 1) Users. The handle_new_user trigger creates every profile as staff.
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new
  )
  select
    '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
    extensions.crypt(u.pw, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('name', u.name), now(), now(), '', '', '', ''
  from (values
    (v_admin,     'admin@cleaningplan.test',  'Admin Demo', 'Admin-Demo-2026'),
    (v_staff[1],  'staff@cleaningplan.test',  'Layla Hassan', 'Staff-Demo-2026'),
    (v_staff[2],  'staff2@cleaningplan.test', 'Omar Adel', 'Staff-Demo-2026'),
    (v_staff[3],  'staff3@cleaningplan.test', 'Mona Samir', 'Staff-Demo-2026'),
    (v_staff[4],  'staff4@cleaningplan.test', 'Karim Nabil', 'Staff-Demo-2026')
  ) as u(id, email, name, pw);

  insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  select gen_random_uuid(), au.email, au.id,
         jsonb_build_object('sub', au.id::text, 'email', au.email, 'email_verified', true),
         'email', now(), now(), now()
    from auth.users au
   where au.email like '%@cleaningplan.test';

  -- Only the seed may promote an admin (D-08). No authenticated caller is involved here.
  update public.profiles set role = 'admin' where id = v_admin;

  -- 2) From here on, act as the admin so the room and schedule triggers record who did what.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated', 'app_role', 'admin')::text, true);

  -- 3) Rooms: floor 1 = 101–106, floor 2 = 201–206. Created 45 days ago, so the trend charts have six weeks of history.
  --    Priority is a display label only (D-44): a mix of high, medium and low for the demo.
  insert into public.rooms (name, floor, priority, created_at, updated_at)
  select 'Room ' || n, f,
         case when n in (101, 104, 201, 204) then 'high' when n in (103, 106, 203, 206) then 'low' else 'medium' end,
         now() - interval '45 days', now() - interval '45 days'
    from (values (1, 101), (1, 102), (1, 103), (1, 104), (1, 105), (1, 106),
                 (2, 201), (2, 202), (2, 203), (2, 204), (2, 205), (2, 206)) as r(f, n);

  -- The initial token was valid from room creation. Backdate it to match the room.
  update public.room_qr_tokens set valid_from = now() - interval '45 days' where valid_until is null;

  -- 4) Schedules. Floor 1: daily 08:00–09:00. Floor 2: daily 11:00–12:00.
  --    Rooms 101, 103, 105: also weekly Mon/Wed/Fri 15:00–16:00. Staff rotate over the rooms.
  insert into public.cleaning_schedules (room_id, assigned_to, frequency, days_of_week, window_start, window_end, created_at, updated_at)
  select r.id, v_staff[((r.rn - 1) % 4) + 1], 'daily', null, time '08:00', time '09:00',
         now() - interval '45 days', now() - interval '45 days'
    from (select id, floor, row_number() over (order by floor, name) as rn from public.rooms) r
   where r.floor = 1;

  insert into public.cleaning_schedules (room_id, assigned_to, frequency, days_of_week, window_start, window_end, created_at, updated_at)
  select r.id, v_staff[((r.rn - 1) % 4) + 1], 'daily', null, time '11:00', time '12:00',
         now() - interval '45 days', now() - interval '45 days'
    from (select id, floor, row_number() over (order by floor, name) as rn from public.rooms) r
   where r.floor = 2;

  insert into public.cleaning_schedules (room_id, assigned_to, frequency, days_of_week, window_start, window_end, created_at, updated_at)
  select r.id, v_staff[1], 'weekly', array[1, 3, 5]::smallint[], time '15:00', time '16:00',
         now() - interval '45 days', now() - interval '45 days'
    from public.rooms r
   where r.name in ('Room 101', 'Room 103', 'Room 105');

  -- Demo rooms for the recordings: the demo staff account always has a window open, whatever time
  -- the video is recorded (Room 102 for the walkthrough, Room 104 for the showcase), while the
  -- timed schedules above still give the "late scan" and "overdue" cases.
  insert into public.cleaning_schedules (room_id, assigned_to, frequency, days_of_week, window_start, window_end, created_at, updated_at)
  select r.id, v_staff[1], 'daily', null, time '00:00', time '23:59',
         now() - interval '45 days', now() - interval '45 days'
    from public.rooms r
   where r.name in ('Room 102', 'Room 104');

  -- 5) One QR rotation: Room 105 was rotated 2 days ago. Scans from before it stay valid (D-15).
  select id into v_room_105 from public.rooms where name = 'Room 105';
  select qr_token into v_old_token from public.rooms where id = v_room_105;
  v_new_token := public.regenerate_room_qr(v_room_105);
  update public.room_qr_tokens set valid_from = now() - interval '45 days', valid_until = now() - interval '2 days'
   where token = v_old_token;
  update public.room_qr_tokens set valid_from = now() - interval '2 days'
   where token = v_new_token;

  -- 6) Six weeks of history for the past windows only (never the future, never the current window).
  --    Each day has its own "quality" (a slow wave plus a weekly dip on Fridays and Saturdays), so the
  --    trend charts go up and down like a real facility. Per occurrence a stable pseudo-random roll
  --    picks: on time (roll < quality), late scan (30 min after the window, only if already past), or
  --    missed. Some scans are offline (synced hours later), some have a suspicious clock (+3 min, D-17).
  create temporary table seed_occ on commit drop as
  select s.id as schedule_id, s.room_id, s.assigned_to,
         ((g.d::date + s.window_start) at time zone public.app_timezone()) as ws,
         ((g.d::date + s.window_end) at time zone public.app_timezone()) as we,
         row_number() over (order by s.id, g.d) as rn,
         least(0.95, greatest(0.25,
           0.62 + 0.2 * sin(((now() at time zone public.app_timezone())::date - g.d::date) / 4.5)
                + 0.08 * cos(((now() at time zone public.app_timezone())::date - g.d::date) * 1.3)
                - case when extract(isodow from g.d) in (5, 6) then 0.18 else 0 end
         )) as quality,
         ((hashtext(s.id::text || g.d::date::text) & 2147483647) % 1000) / 1000.0 as roll
    from public.cleaning_schedules s
    cross join lateral generate_series(
      ((now() at time zone public.app_timezone())::date - 44)::timestamp,
      (now() at time zone public.app_timezone())::date::timestamp,
      interval '1 day'
    ) as g(d)
   where (s.frequency = 'daily' or extract(isodow from g.d)::smallint = any (s.days_of_week))
     and ((g.d::date + s.window_end) at time zone public.app_timezone()) < now() - interval '2 minutes';

  create temporary table seed_new_scans on commit drop as
  select gen_random_uuid() as id,
         o.room_id,
         o.assigned_to as user_id,
         case when o.roll < o.quality then o.ws + interval '10 minutes' else o.we + interval '30 minutes' end as scanned_at,
         o.rn
    from seed_occ o
   where o.roll < o.quality + 0.12
     and (o.roll < o.quality or o.we + interval '30 minutes' < now() - interval '2 minutes');

  -- Checklists use template version 1 (D-37), and each scan records that version next to its snapshot.
  insert into public.scans (id, room_id, user_id, scanned_at, synced_at, client_clock_offset_ms, checklist, checklist_version)
  select n.id, n.room_id, n.user_id, n.scanned_at,
         least(n.scanned_at + case when n.rn % 3 = 0 then interval '2 hours' else interval '1 minute' end, now()),
         case when n.rn % 7 = 0 then 180000 else 1500 end,
         case when n.rn % 2 = 0 then
           (select jsonb_agg(jsonb_build_object('key', x.e ->> 'key', 'label', x.e ->> 'label', 'checked', true)
                             order by x.ord)
              from jsonb_array_elements((select t.items from public.checklist_templates t where t.version = 1))
                   with ordinality as x(e, ord))
         else null end,
         case when n.rn % 2 = 0 then 1 else null end
    from seed_new_scans n;

  -- 7) Audit entry for every scan, built from the stored row, in time order.
  insert into public.audit_log (scan_id, actor_id, action, payload)
  select s.id, s.user_id, 'scan_created',
         jsonb_build_object(
           'room_id', s.room_id,
           'user_id', s.user_id,
           'scanned_at', s.scanned_at,
           'synced_at', s.synced_at,
           'clock_suspicious', s.clock_suspicious,
           'checklist', s.checklist,
           'checklist_version', s.checklist_version
         )
    from public.scans s
   order by s.scanned_at, s.id;

  -- 8) Two rooms with a checklist of their own (D-51), published as the admin like the dashboard does.
  --    Every other room uses the global template.
  perform public.publish_room_checklist(
    (select r.id from public.rooms r where r.name = 'Room 101'),
    '[{"label":"Empty the bins"},{"label":"Mop the floor"},{"label":"Clean the mirror"},{"label":"Refill the soap dispenser"}]'::jsonb);
  perform public.publish_room_checklist(
    (select r.id from public.rooms r where r.name = 'Room 201'),
    '[{"label":"Vacuum the carpet"},{"label":"Wipe the desks"},{"label":"Empty the bins"}]'::jsonb);
end;
$seed$;
