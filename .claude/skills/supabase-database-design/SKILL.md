---
name: supabase-database-design
description: Design and implement the Supabase PostgreSQL layer in SQL (no ORM) — tables, constraints, indexes, RLS policies with auth.uid()/auth.jwt(), SECURITY DEFINER functions with safe search_path, Custom Access Token Hook for the app_role claim, auth.users → profiles trigger, private Storage buckets and storage.objects policies, Realtime publication, and pgTAP tests. Use when writing or reviewing anything in backend/supabase.
---

# Supabase Database Design

References: https://supabase.com/docs/guides/database/postgres/row-level-security · https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook · https://supabase.com/docs/guides/storage/security/access-control · https://supabase.com/docs/guides/local-development/testing/overview. Design source: `docs/architecture/DATABASE_DESIGN.md`.

## Table template
```sql
create table public.example (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 100),
  owner_id    uuid not null references public.profiles (id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index example_owner_id_idx on public.example (owner_id);
alter table public.example enable row level security;          -- ALWAYS, same migration
create trigger example_set_updated_at before update on public.example
  for each row execute function public.set_updated_at();
```

## RLS patterns
```sql
create policy example_select_own on public.example for select to authenticated
  using (owner_id = (select auth.uid()) or (select public.is_admin()));
```
- Wrap `auth.uid()` / helper calls in `(select …)` so they're evaluated once per statement (Supabase performance guidance).
- `to authenticated` on every policy. Never `to anon` (or `public`) unless explicitly designed.
- No write policy = writes are denied. Route writes with invariants through SECURITY DEFINER functions instead.

## SECURITY DEFINER function template
```sql
create or replace function public.do_thing(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception using errcode = 'P0001', message = 'AUTH_REQUIRED'; end if;
  if not public.is_admin() then raise exception using errcode = 'P0001', message = 'FORBIDDEN'; end if;
  -- fully-qualified names only (public.x, extensions.digest, auth.uid)
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.do_thing(uuid) from public, anon;
grant execute on function public.do_thing(uuid) to authenticated;
```

## Role claim (Custom Access Token Hook)
```sql
create or replace function public.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable as $$
declare claims jsonb := event->'claims'; v_role public.app_role;
begin
  select role into v_role from public.profiles where id = (event->>'user_id')::uuid;
  claims := jsonb_set(claims, '{app_role}', to_jsonb(coalesce(v_role::text, 'staff')));
  return jsonb_set(event, '{claims}', claims);
end $$;
grant execute on function public.custom_access_token_hook to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook from authenticated, anon, public;
grant usage on schema public to supabase_auth_admin;
```
The hook function is `security definer`, so it reads `profiles` as its owner. It needs no extra RLS policy or table grant for `supabase_auth_admin`.

Enable it locally in `supabase/config.jsonc` (Supabase CLI 3.x writes JSONC, not TOML):
```jsonc
"auth": {
  "hook": {
    "custom_access_token": {
      "enabled": true,
      "uri": "pg-functions://postgres/public/custom_access_token_hook"
    }
  }
}
```
(On a hosted project, enable it in Dashboard → Authentication → Hooks.) Check these against the current docs.

## New-user profile trigger
```sql
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, role)
  values (new.id, coalesce(nullif(btrim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)), 'staff');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
```

## Storage
```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('scan-photos', 'scan-photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy … on storage.objects for insert to authenticated
  with check (bucket_id = 'scan-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
```

## Checklist
- [ ] RLS on every public table. Nothing granted to anon.
- [ ] Every FK is indexed. Filter and sort columns are indexed.
- [ ] Every SECURITY DEFINER function has `search_path = ''`, a role check, and execute revoked from anon.
- [ ] Domain errors use `P0001` + a code message.
- [ ] Spec column names are kept. Extensions are documented.
- [ ] pgTAP covers allow and deny per role.
