-- =====================================================================
-- VENDOR ONBOARDING  (run ONCE in Supabase > SQL Editor; safe to re-run)
-- Needs supabase-orders.sql and supabase-partner-upgrade.sql already run.
-- =====================================================================
begin;

alter table public.profiles add column if not exists verification_status text default 'pending';
alter table public.profiles add column if not exists vendor_code text;
alter table public.profiles add column if not exists business_type text;
alter table public.profiles add column if not exists city text;
alter table public.profiles add column if not exists state text;
alter table public.profiles add column if not exists pincode text;
alter table public.profiles add column if not exists pan_number text;
alter table public.profiles add column if not exists aadhaar_number text;
alter table public.profiles add column if not exists gstin text;
alter table public.profiles add column if not exists account_holder text;
alter table public.profiles add column if not exists account_number text;
alter table public.profiles add column if not exists ifsc text;
alter table public.profiles add column if not exists bank_name text;
alter table public.profiles add column if not exists whatsapp text;
alter table public.profiles add column if not exists shop_website text;
alter table public.profiles add column if not exists shop_description text;
alter table public.products add column if not exists vendor_code text;
alter table public.vp_order_items add column if not exists vendor_id uuid;
alter table public.vp_order_items add column if not exists vendor_code text;
create unique index if not exists profiles_vendor_code_key on public.profiles(vendor_code);
create sequence if not exists public.vp_vendor_seq start 1001;

-- Signup no longer sends these, so they must be allowed to be empty.
do $$ declare c text; begin
  for c in select column_name from information_schema.columns
    where table_schema='public' and table_name='profiles' and is_nullable='NO'
      and column_name in ('business_type','phone','shop_address','city','state','pincode','pan_number',
                          'aadhaar_number','account_holder','account_number','ifsc','bank_name')
  loop execute format('alter table public.profiles alter column %I drop not null', c); end loop;
end $$;

-- 1. Only admins can set "verified" or the vendor code (vendors cannot verify themselves).
create or replace function public.vp_guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.vp_is_admin() then
    if tg_op = 'INSERT' then
      new.verification_status := 'pending'; new.vendor_code := null;
    elsif auth.uid() is not null then
      new.verification_status := old.verification_status; new.vendor_code := old.vendor_code;
    end if;
  end if;
  if lower(coalesce(new.verification_status,'')) in ('approved','verified') and new.vendor_code is null then
    new.vendor_code := 'VPV-' || nextval('public.vp_vendor_seq');
  end if;
  return new;
end $$;
drop trigger if exists vp_guard_profile on public.profiles;
create trigger vp_guard_profile before insert or update on public.profiles
  for each row execute function public.vp_guard_profile();

-- 2. Approving the ID proof (admin-partner-details.html) verifies the vendor.
create or replace function public.vp_sync_verification() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; s text;
begin
  if tg_op = 'DELETE' then r := old; s := 'pending';
  else r := new; s := case new.review_status when 'approved' then 'approved' when 'rejected' then 'rejected' else 'pending' end;
  end if;
  if r.doc_type = 'id_proof' and (tg_op <> 'INSERT' or s = 'approved') then
    update public.profiles set verification_status = s
     where id = r.seller_id and lower(coalesce(verification_status,'')) <> 'suspended';
  end if;
  return null;
end $$;
drop trigger if exists vp_sync_verification on public.seller_documents;
create trigger vp_sync_verification after insert or update or delete on public.seller_documents
  for each row execute function public.vp_sync_verification();

-- 3. A shop is live only when verified AND subscribed.
create or replace function public.vp_is_verified(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = sid and lower(coalesce(verification_status,'')) in ('approved','verified'));
$$;
create or replace function public.vp_shop_is_live(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.vp_is_verified(sid) and exists (select 1 from public.profiles
    where id = sid and subscription_status = 'active' and plan_expiry >= current_date);
$$;
-- restrictive: applies even if an older, looser insert policy still exists
drop policy if exists "vendor must be verified" on public.products;
create policy "vendor must be verified" on public.products as restrictive for insert to authenticated
  with check (public.vp_shop_is_live(shop_owner_id) or public.vp_is_admin());

-- 4. Stamp the vendor code on every product; no off-site "buy" links.
create or replace function public.vp_stamp_product() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select vendor_code into new.vendor_code from public.profiles where id = new.shop_owner_id;
  if auth.uid() is not null and not public.vp_is_admin() then new.product_url := null; end if;
  return new;
end $$;
drop trigger if exists vp_stamp_product on public.products;
create trigger vp_stamp_product before insert or update on public.products
  for each row execute function public.vp_stamp_product();

-- 5. Checkout: check vendor items against the database and record who sold them.
create or replace function public.vp_check_vendor_item() returns trigger
language plpgsql security definer set search_path = public as $$
declare p public.products;
begin
  new.vendor_id := null; new.vendor_code := null;
  if coalesce(new.product_slug,'') not like 'v-%' then return new; end if;
  select * into p from public.products
   where id::text = substring(new.product_slug from 3)
     and coalesce(is_active,true) and public.vp_shop_is_live(shop_owner_id);
  if not found then raise exception 'A partner product in your cart is no longer available. Please remove it.'; end if;
  if new.unit_price <> p.price then raise exception 'The price of % has changed. Remove it from your cart and add it again.', p.product_name; end if;
  if new.qty > coalesce(p.stock,0) then raise exception 'Only % left of %.', coalesce(p.stock,0), p.product_name; end if;
  new.vendor_id := p.shop_owner_id; new.vendor_code := p.vendor_code;
  new.name := p.product_name || ' · ' || p.vendor_code;
  new.category := p.category;
  new.is_live := p.category in ('Dogs','Cats','Fish','Birds','Small Pets','Reptiles');
  return new;
end $$;
drop trigger if exists vp_check_vendor_item on public.vp_order_items;
create trigger vp_check_vendor_item before insert on public.vp_order_items
  for each row execute function public.vp_check_vendor_item();

-- 6. A vendor sees their own sales, without customer details.
create or replace function public.vp_vendor_sales()
returns table(order_no text, ordered_at timestamptz, item text, qty int, amount numeric, order_status text, payment_status text)
language sql stable security definer set search_path = public as $$
  select o.order_no, o.created_at, i.name, i.qty, i.line_total, o.order_status, o.payment_status
  from public.vp_order_items i join public.vp_orders o on o.id = i.order_id
  where i.vendor_id = auth.uid() order by o.created_at desc limit 100;
$$;
revoke all on function public.vp_vendor_sales() from public, anon;
grant execute on function public.vp_vendor_sales() to authenticated;

-- 7. Customers no longer receive vendor phone, address or website.
drop view if exists public.public_shops;
create view public.public_shops as
  select id, shop_name, city, state, shop_description, vendor_code
  from public.profiles where public.vp_shop_is_live(id);
grant select on public.public_shops to anon, authenticated;

-- 8. Existing data: apply approvals already given and stamp codes.
update public.profiles p set verification_status = 'approved'
 where exists (select 1 from public.seller_documents d where d.seller_id = p.id and d.doc_type = 'id_proof' and d.review_status = 'approved')
   and lower(coalesce(p.verification_status,'')) not in ('approved','verified','suspended');
update public.profiles set vendor_code = null
 where vendor_code is null and lower(coalesce(verification_status,'')) in ('approved','verified');
update public.products set vendor_code = vendor_code;

commit;

-- AFTER RUNNING: check that every verified vendor below is genuine (this used to be self-settable):
-- select shop_name, owner_name, vendor_code from public.profiles where vendor_code is not null;
-- PAYOUTS due per vendor (paid and delivered):
-- select i.vendor_code, sum(i.line_total) from public.vp_order_items i join public.vp_orders o on o.id=i.order_id
--  where i.vendor_id is not null and o.payment_status='paid' and o.order_status='delivered' group by 1;
