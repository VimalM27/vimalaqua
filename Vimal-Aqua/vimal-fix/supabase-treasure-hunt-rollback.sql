-- =====================================================================
-- Vimal Treasure Hunt: DATABASE ROLLBACK.  Run in Supabase > SQL Editor.
-- Removes every treasure_* object. Your own tables, orders and coupons are NOT touched, except:
--   * Treasure coupons that nobody has used yet are deleted from vp_coupons (so they stop working).
--   * Treasure coupons that WERE used on an order are kept in vp_coupons (your order history stays valid).
-- Export your reports first (Admin > Treasure Hunt > Reports) if you want to keep the history.
-- =====================================================================
begin;

delete from public.vp_coupons c
 using public.treasure_coupons t
 where c.code = t.code
   and not exists (select 1 from public.vp_orders o where o.coupon_code = t.code);

drop view if exists public.treasure_coupon_redemptions;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'treasure\_%' loop
    execute format('drop function if exists %s cascade', f.sig);
  end loop;
end $$;

drop table if exists public.treasure_discoveries cascade;
drop table if exists public.treasure_coupons     cascade;
drop table if exists public.treasure_assignments cascade;
drop table if exists public.treasure_devices     cascade;
drop table if exists public.treasure_players     cascade;
drop table if exists public.treasure_locations   cascade;
drop table if exists public.treasure_campaigns   cascade;
drop table if exists public.treasure_rate_limits cascade;
drop table if exists public.treasure_settings    cascade;

commit;
select 'Treasure Hunt database objects removed.' as result;
