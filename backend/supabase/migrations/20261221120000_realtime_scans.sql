-- P5 bonus (D-48): stream INSERTs on public.scans to the admin dashboard's live feed.
-- Realtime postgres_changes evaluates the subscriber's RLS (scans_select_own_or_admin), so staff
-- only ever receive their own rows and admins receive all. Idempotent: adds the table only once.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'scans'
  ) then
    alter publication supabase_realtime add table public.scans;
  end if;
end
$$;
