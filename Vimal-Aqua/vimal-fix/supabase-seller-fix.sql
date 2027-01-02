-- Run once in Supabase > SQL Editor. Safe to re-run. Deletes nothing.
begin;

-- The signup form does not collect these.
alter table public.seller_applications
  alter column business_type drop not null,
  alter column shop_address drop not null,
  alter column city drop not null,
  alter column state drop not null,
  alter column pincode drop not null;

-- New signups: profile + application in one transaction, so signup fails if either save fails.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, full_name, phone)
  values (new.id, coalesce(m->>'full_name', m->>'owner_name'), m->>'phone')
  on conflict (id) do nothing;

  if coalesce(m->>'shop_name', '') <> '' then
    insert into public.seller_applications
      (user_id, business_type, shop_name, owner_name, email, phone, shop_address, city, state, pincode, status)
    values (new.id, m->>'business_type', m->>'shop_name', coalesce(m->>'owner_name', ''), coalesce(new.email, ''),
      coalesce(m->>'phone', ''), m->>'shop_address', m->>'city', m->>'state', m->>'pincode', 'pending')
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

-- Existing seller signups that never got an application.
insert into public.seller_applications
  (user_id, business_type, shop_name, owner_name, email, phone, shop_address, city, state, pincode, status, created_at)
select u.id, m->>'business_type', m->>'shop_name', coalesce(m->>'owner_name', ''), coalesce(u.email, ''),
  coalesce(m->>'phone', ''), m->>'shop_address', m->>'city', m->>'state', m->>'pincode', 'pending', u.created_at
from auth.users u cross join lateral (select u.raw_user_meta_data as m) x
where coalesce(m->>'shop_name', '') <> ''
on conflict (user_id) do nothing;

-- A seller must not be able to create an already-approved application.
drop policy if exists "new applications start pending" on public.seller_applications;
create policy "new applications start pending" on public.seller_applications
  as restrictive for insert to authenticated
  with check (public.vp_is_admin() or (status = 'pending' and reviewed_by is null));

drop policy if exists "profiles admin read" on public.profiles;
create policy "profiles admin read" on public.profiles
  for select to authenticated using (public.vp_is_admin());

commit;

select shop_name, status, created_at from public.seller_applications order by created_at;
