-- READ-ONLY. Paste into Supabase > SQL Editor, run, and copy the single JSON result.
-- Returns structure, policies and counts only: no names, emails, IDs or bank details.
with t as (
  select c.oid, c.relname, c.relkind, c.relrowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in ('profiles','seller_applications','admin_seller_applications','user_roles','seller_documents')
)
select jsonb_pretty(jsonb_build_object(
  'tables', (select jsonb_agg(jsonb_build_object('name', relname, 'kind', relkind, 'rls', relrowsecurity,
      'rows', (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', relname), false, true, '')))[1]::text,
      'columns', (select jsonb_agg(attname || ' ' || format_type(atttypid, atttypmod) || case when attnotnull then ' not null' else '' end order by attnum)
                  from pg_attribute where attrelid = t.oid and attnum > 0 and not attisdropped),
      'constraints', (select jsonb_agg(pg_get_constraintdef(k.oid)) from pg_constraint k where k.conrelid = t.oid),
      'indexes', (select jsonb_agg(indexdef) from pg_indexes i where i.schemaname = 'public' and i.tablename = t.relname),
      'view_sql', case when relkind in ('v','m') then pg_get_viewdef(t.oid) end)) from t),
  'policies', (select jsonb_agg(to_jsonb(p)) from pg_policies p where p.schemaname = 'public' and p.tablename in (select relname from t)),
  'triggers', (select jsonb_agg(pg_get_triggerdef(g.oid)) from pg_trigger g
      where not g.tgisinternal and (g.tgrelid = 'auth.users'::regclass or g.tgrelid in (select oid from t))),
  'functions', (select jsonb_agg(pg_get_functiondef(f.oid)) from pg_proc f join pg_namespace n on n.oid = f.pronamespace
      where n.nspname = 'public' and f.prokind = 'f'
        and (f.proname in ('update_seller_status','vp_is_admin','handle_new_user')
             or f.oid in (select tgfoid from pg_trigger where tgrelid = 'auth.users'::regclass))),
  'profile_status', (select jsonb_object_agg(s, n) from (select coalesce(to_jsonb(p)->>'verification_status','(blank)') s, count(*) n from public.profiles p group by 1) x),
  'application_status', (select jsonb_object_agg(s, n) from (select coalesce(to_jsonb(a)->>'status','(blank)') s, count(*) n from public.seller_applications a group by 1) x),
  'seller_signups_without_profile', (select count(*) from auth.users u
      where u.raw_user_meta_data ? 'shop_name' and not exists (select 1 from public.profiles p where p.id = u.id))
)) as report;
