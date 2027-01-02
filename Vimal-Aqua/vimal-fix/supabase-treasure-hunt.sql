-- =====================================================================
-- Vimal Treasure Hunt - Discover the Hidden Stars!
-- Database migration.  Run ONCE in Supabase > SQL Editor.  Safe to re-run.
--
-- Requires (already in your project): supabase-orders.sql  and  supabase-coupons.sql
--   (it re-uses vp_coupons / vp_orders so rewards are validated by YOUR checkout)
--
-- ADDITIVE ONLY: creates new objects prefixed  treasure_*.  It does not alter, drop
-- or replace any existing table, policy or function.  The only write it ever makes
-- to an existing table is INSERT of one row into vp_coupons per treasure found
-- (and deactivating that row if an admin disables a player).
--
-- Security model: every table has Row Level Security ON with NO policies and all
-- privileges revoked from anon/authenticated.  The browser can never read or write
-- them.  Only the server (service_role key, kept in Vercel env vars) can call the
-- treasure_* functions below.
-- =====================================================================

do $$
begin
  if to_regclass('public.vp_coupons') is null or to_regclass('public.vp_orders') is null then
    raise exception 'Prerequisite missing: run supabase-orders.sql and supabase-coupons.sql first (vp_orders / vp_coupons not found).';
  end if;
end $$;

-- ---------------------------------------------------------------- tables
create table if not exists public.treasure_settings (
  id          smallint primary key default 1 check (id = 1),
  enabled     boolean  not null default false,     -- master switch (OFF until you enable it in the admin portal)
  updated_at  timestamptz not null default now()
);
insert into public.treasure_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.treasure_campaigns (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 1 and 80),
  slug          text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  status        text not null default 'draft' check (status in ('draft','active','paused','ended')),
  starts_at     timestamptz,
  ends_at       timestamptz,
  total_per_player int not null default 10 check (total_per_player = 10),
  bronze_count  int not null default 5 check (bronze_count >= 0),
  silver_count  int not null default 3 check (silver_count >= 0),
  gold_count    int not null default 2 check (gold_count   >= 0),
  bronze_percent numeric(5,2) not null default 5  check (bronze_percent between 1 and 90),
  silver_percent numeric(5,2) not null default 10 check (silver_percent between 1 and 90),
  gold_percent   numeric(5,2) not null default 15 check (gold_percent   between 1 and 90),
  bronze_max_discount numeric(10,2) not null default 300  check (bronze_max_discount > 0),
  silver_max_discount numeric(10,2) not null default 600  check (silver_max_discount > 0),
  gold_max_discount   numeric(10,2) not null default 1000 check (gold_max_discount   > 0),
  bronze_min_order numeric(10,2) not null default 499  check (bronze_min_order >= 0),
  silver_min_order numeric(10,2) not null default 799  check (silver_min_order >= 0),
  gold_min_order   numeric(10,2) not null default 1199 check (gold_min_order   >= 0),
  coupon_valid_days int not null default 30 check (coupon_valid_days between 1 and 365),
  coupon_fixed_expiry timestamptz,                  -- optional hard stop for every coupon of this campaign
  coupon_categories text[],                         -- NULL = every catalogue category
  exclude_live  boolean not null default true,      -- true = live pets / fish never get the discount
  daily_claim_limit int not null default 10 check (daily_claim_limit between 1 and 100),   -- per player per day (India time)
  max_coupons_total int check (max_coupons_total is null or max_coupons_total > 0),         -- campaign-wide cap (NULL = none)
  max_players   int check (max_players is null or max_players > 0),                          -- NULL = unlimited
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (bronze_count + silver_count + gold_count = total_per_player),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
-- at most ONE active campaign at any time
create unique index if not exists treasure_one_active_campaign on public.treasure_campaigns ((true)) where status = 'active';

create table if not exists public.treasure_locations (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
  page_key   text not null check (page_key ~ '^[a-z0-9][a-z0-9/_-]{0,100}$'),   -- 'index', 'toys', 'product/koi-fish' ...
  placement  jsonb not null default '{"k":"p","i":0}'::jsonb check (jsonb_typeof(placement) = 'object'),
  label      text,
  is_active  boolean not null default true,        -- inactive = not given to NEW players (existing assignments keep working)
  created_at timestamptz not null default now()
);
create index if not exists treasure_locations_page_idx on public.treasure_locations (page_key) where is_active;

create table if not exists public.treasure_players (
  id           uuid primary key default gen_random_uuid(),
  public_id    text not null unique,
  user_id      uuid unique references auth.users(id) on delete set null,   -- optional account link
  merged_into  uuid references public.treasure_players(id) on delete set null,
  status       text not null default 'active' check (status in ('active','disabled')),
  disabled_reason text,
  disabled_at  timestamptz,
  strikes      int not null default 0,
  created_ip_hash text,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- one row per browser/device. Only the SHA-256 of the cookie token is stored.
create table if not exists public.treasure_devices (
  token_hash   text primary key check (char_length(token_hash) = 64),
  player_id    uuid not null references public.treasure_players(id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists treasure_devices_player_idx on public.treasure_devices (player_id);

create table if not exists public.treasure_assignments (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references public.treasure_players(id) on delete cascade,
  campaign_id uuid not null references public.treasure_campaigns(id) on delete restrict,
  location_id uuid not null references public.treasure_locations(id) on delete restrict,
  tier        text not null check (tier in ('bronze','silver','gold')),
  public_ref  text not null unique,                -- opaque, unguessable handle the browser uses to claim
  status      text not null default 'hidden' check (status in ('hidden','claimed')),
  created_at  timestamptz not null default now(),
  claimed_at  timestamptz,
  unique (player_id, campaign_id, location_id)
);
create index if not exists treasure_assignments_pc_idx on public.treasure_assignments (player_id, campaign_id);
create index if not exists treasure_assignments_loc_idx on public.treasure_assignments (location_id);

create table if not exists public.treasure_coupons (
  code         text primary key check (code = upper(code)),
  assignment_id uuid not null unique references public.treasure_assignments(id) on delete restrict,
  player_id    uuid not null references public.treasure_players(id) on delete cascade,
  campaign_id  uuid not null references public.treasure_campaigns(id) on delete restrict,
  tier         text not null check (tier in ('bronze','silver','gold')),
  percent_off  numeric(5,2) not null,
  max_discount numeric(10,2) not null,
  min_order    numeric(10,2) not null,
  issued_at    timestamptz not null default now(),
  expires_at   timestamptz not null,
  status       text not null default 'issued' check (status in ('issued','void')),
  void_reason  text
);
create index if not exists treasure_coupons_player_idx on public.treasure_coupons (player_id);

create table if not exists public.treasure_discoveries (
  id            uuid primary key default gen_random_uuid(),
  assignment_id uuid not null unique references public.treasure_assignments(id) on delete restrict,   -- a treasure can be discovered once
  player_id     uuid not null references public.treasure_players(id) on delete cascade,
  campaign_id   uuid not null references public.treasure_campaigns(id) on delete restrict,
  location_id   uuid not null references public.treasure_locations(id) on delete restrict,
  tier          text not null check (tier in ('bronze','silver','gold')),
  coupon_code   text not null unique,
  ip_hash       text,
  discovered_at timestamptz not null default now()
);
create index if not exists treasure_discoveries_player_idx on public.treasure_discoveries (player_id, discovered_at);
create index if not exists treasure_discoveries_campaign_idx on public.treasure_discoveries (campaign_id, discovered_at);

create table if not exists public.treasure_rate_limits (
  key          text primary key,
  window_start timestamptz not null default now(),
  hits         int not null default 0
);

-- Redemptions are read straight from YOUR orders (single source of truth: vp_orders.coupon_code)
create or replace view public.treasure_coupon_redemptions as
  select tc.code, tc.player_id, tc.tier, tc.percent_off,
         o.id as order_id, o.order_no, o.discount as discount_amount, o.order_status, o.payment_status, o.created_at as redeemed_at
  from public.treasure_coupons tc
  join public.vp_orders o on o.coupon_code = tc.code
  where o.order_status not in ('cancelled','refunded','refund_pending');

-- ---------------------------------------------------------------- lock everything down
do $$
declare t text;
begin
  foreach t in array array['treasure_settings','treasure_campaigns','treasure_locations','treasure_players','treasure_devices',
                           'treasure_assignments','treasure_coupons','treasure_discoveries','treasure_rate_limits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on public.treasure_coupon_redemptions from public, anon, authenticated;
-- (No RLS policies on purpose: with RLS on and no policy, the browser keys get zero rows. service_role bypasses RLS.)

-- ---------------------------------------------------------------- helpers
create or replace function public.treasure_rand(p_len int) returns text
language plpgsql volatile set search_path = public, pg_temp as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   -- 31 symbols, no 0/O/1/I/L
  b bytea := decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex');
  i int := 0; out text := '';
begin
  if p_len < 1 or p_len > 28 then raise exception 'bad length'; end if;
  while char_length(out) < p_len loop
    if i not in (6, 8, 22, 24) then           -- skip the fixed version/variant bytes of a UUID
      out := out || substr(alphabet, (get_byte(b, i) % 31) + 1, 1);
    end if;
    i := i + 1;
  end loop;
  return out;
end $$;

create or replace function public.treasure_rate_hit(p_key text, p_window_seconds int, p_limit int) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_hits int;
begin
  insert into public.treasure_rate_limits as r (key, window_start, hits) values (left(p_key, 200), now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  if random() < 0.01 then delete from public.treasure_rate_limits where window_start < now() - interval '1 day'; end if;
  return v_hits <= p_limit;
end $$;

create or replace function public.treasure_active_campaign() returns public.treasure_campaigns
language sql stable security definer set search_path = public, pg_temp as $$
  select c.* from public.treasure_campaigns c
  where c.status = 'active'
    and (c.starts_at is null or c.starts_at <= now())
    and (c.ends_at   is null or c.ends_at   >  now())
    and (select enabled from public.treasure_settings where id = 1)
  limit 1;
$$;

-- "exactly 10 assignments (5/3/2 or the campaign's split) per player per campaign" is enforced by the database itself
create or replace function public.treasure_check_assignments() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare c public.treasure_campaigns; n int; nb int; ns int; ng int;
begin
  select * into c from public.treasure_campaigns where id = new.campaign_id;
  select count(*), count(*) filter (where tier='bronze'), count(*) filter (where tier='silver'), count(*) filter (where tier='gold')
    into n, nb, ns, ng from public.treasure_assignments where player_id = new.player_id and campaign_id = new.campaign_id;
  if n <> c.total_per_player or nb <> c.bronze_count or ns <> c.silver_count or ng <> c.gold_count then
    raise exception 'treasure assignment invariant violated: player % has %/%/% (bronze/silver/gold) in campaign %', new.player_id, nb, ns, ng, new.campaign_id;
  end if;
  return null;
end $$;
drop trigger if exists treasure_assignments_invariant on public.treasure_assignments;
create constraint trigger treasure_assignments_invariant after insert on public.treasure_assignments
  deferrable initially deferred for each row execute function public.treasure_check_assignments();

-- a claimed assignment can never go back, and its identity can never be edited
create or replace function public.treasure_assignment_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.player_id <> old.player_id or new.campaign_id <> old.campaign_id or new.location_id <> old.location_id
     or new.tier <> old.tier or new.public_ref <> old.public_ref then
    raise exception 'treasure assignments are immutable';
  end if;
  if old.status = 'claimed' and new.status <> 'claimed' then raise exception 'a claimed treasure cannot be re-opened'; end if;
  return new;
end $$;
drop trigger if exists treasure_assignments_guard on public.treasure_assignments;
create trigger treasure_assignments_guard before update on public.treasure_assignments for each row execute function public.treasure_assignment_guard();

-- ---------------------------------------------------------------- player / session
create or replace function public.treasure_session(p_token_hash text, p_new_token_hash text, p_ip_hash text) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_enabled boolean := (public.treasure_active_campaign()).id is not null;
  p public.treasure_players; v_pid text; n int := 0;
begin
  if p_token_hash is not null then
    select pl.* into p from public.treasure_devices d join public.treasure_players pl on pl.id = d.player_id where d.token_hash = p_token_hash;
    if found then
      update public.treasure_devices set last_seen_at = now() where token_hash = p_token_hash and last_seen_at < now() - interval '10 minutes';
      update public.treasure_players set last_seen_at = now() where id = p.id and last_seen_at < now() - interval '10 minutes';
      return jsonb_build_object('enabled', v_enabled, 'created', false, 'player_id', p.id, 'public_id', p.public_id, 'status', p.status, 'linked', p.user_id is not null);
    end if;
  end if;
  if not v_enabled then return jsonb_build_object('enabled', false); end if;
  if p_new_token_hash is null or char_length(p_new_token_hash) <> 64 then return jsonb_build_object('enabled', true, 'error', 'bad_token'); end if;
  if not public.treasure_rate_hit('create:' || coalesce(p_ip_hash, 'x'), 3600, 40) then return jsonb_build_object('enabled', true, 'rate_limited', true); end if;
  loop
    v_pid := 'VT-' || public.treasure_rand(4) || '-' || public.treasure_rand(4);
    begin
      insert into public.treasure_players (public_id, created_ip_hash) values (v_pid, p_ip_hash) returning * into p;
      exit;
    exception when unique_violation then
      n := n + 1; if n > 8 then raise; end if;
    end;
  end loop;
  insert into public.treasure_devices (token_hash, player_id) values (p_new_token_hash, p.id);
  return jsonb_build_object('enabled', true, 'created', true, 'player_id', p.id, 'public_id', p.public_id, 'status', p.status, 'linked', false);
end $$;

-- gives the player their private set of treasures for the active campaign (idempotent, race-safe)
create or replace function public.treasure_ensure_assignments(p_player uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  c public.treasure_campaigns; p public.treasure_players; v_have int; v_pool int; v_players int;
begin
  c := public.treasure_active_campaign();
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'disabled'); end if;
  select * into p from public.treasure_players where id = p_player for update;      -- serialises concurrent requests of one player
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_player'); end if;
  if p.status <> 'active' then return jsonb_build_object('ok', false, 'reason', 'player_disabled'); end if;
  select count(*) into v_have from public.treasure_assignments where player_id = p.id and campaign_id = c.id;
  if v_have > 0 then return jsonb_build_object('ok', true, 'campaign_id', c.id, 'created', false); end if;

  if c.max_players is not null then
    select count(distinct player_id) into v_players from public.treasure_assignments where campaign_id = c.id;
    if v_players >= c.max_players then return jsonb_build_object('ok', false, 'reason', 'campaign_full'); end if;
  end if;
  select count(*) into v_pool from public.treasure_locations where is_active;
  if v_pool < c.total_per_player then return jsonb_build_object('ok', false, 'reason', 'not_enough_locations'); end if;

  insert into public.treasure_assignments (player_id, campaign_id, location_id, tier, public_ref)
  select p.id, c.id, s.id,
         case when s.n <= c.bronze_count then 'bronze' when s.n <= c.bronze_count + c.silver_count then 'silver' else 'gold' end,
         public.treasure_rand(20)
  from (
    select picked.id, row_number() over (order by gen_random_uuid()) as n
    from (
      select r.id from (
        select l.id, row_number() over (partition by l.page_key order by gen_random_uuid()) as rn
        from public.treasure_locations l where l.is_active
      ) r order by r.rn, gen_random_uuid() limit c.total_per_player      -- spread across as many different pages as possible
    ) picked
  ) s;
  return jsonb_build_object('ok', true, 'campaign_id', c.id, 'created', true);
end $$;

create or replace function public.treasure_page_stars(p_player uuid, p_page text) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare e jsonb; c public.treasure_campaigns; v_found int; v_stars jsonb;
begin
  e := public.treasure_ensure_assignments(p_player);
  if not (e->>'ok')::boolean then return jsonb_build_object('enabled', e->>'reason' not in ('disabled'), 'stars', '[]'::jsonb, 'reason', e->>'reason'); end if;
  select * into c from public.treasure_campaigns where id = (e->>'campaign_id')::uuid;
  select count(*) filter (where status = 'claimed') into v_found from public.treasure_assignments where player_id = p_player and campaign_id = c.id;
  select coalesce(jsonb_agg(jsonb_build_object('ref', a.public_ref, 'placement', l.placement) order by l.code), '[]'::jsonb) into v_stars
    from public.treasure_assignments a join public.treasure_locations l on l.id = a.location_id
    where a.player_id = p_player and a.campaign_id = c.id and a.status = 'hidden' and l.page_key = p_page;
  return jsonb_build_object('enabled', true, 'stars', v_stars, 'found', v_found, 'total', c.total_per_player, 'campaign', c.name);
end $$;

-- ---------------------------------------------------------------- claiming (atomic)
create or replace function public.treasure_claim(p_player uuid, p_ref text, p_ip_hash text) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  p public.treasure_players; a public.treasure_assignments; c public.treasure_campaigns;
  v_pct numeric; v_max numeric; v_min numeric; v_code text; v_exp timestamptz; v_today int; v_issued int; v_found int; v_try int := 0; v_label text;
begin
  select * into p from public.treasure_players where id = p_player for update;       -- one claim at a time per player
  if not found then return jsonb_build_object('ok', false, 'code', 'no_player'); end if;
  if p.status <> 'active' then return jsonb_build_object('ok', false, 'code', 'player_disabled'); end if;

  select * into a from public.treasure_assignments where public_ref = p_ref and player_id = p.id for update;   -- only YOUR treasure matches
  if not found then
    update public.treasure_players set strikes = strikes + 1 where id = p.id;
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if a.status = 'claimed' then return jsonb_build_object('ok', false, 'code', 'already_claimed'); end if;

  c := public.treasure_active_campaign();
  if c.id is null or c.id <> a.campaign_id then return jsonb_build_object('ok', false, 'code', 'closed'); end if;

  select count(*) into v_today from public.treasure_discoveries
    where player_id = p.id and (discovered_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date;
  if v_today >= c.daily_claim_limit then return jsonb_build_object('ok', false, 'code', 'daily_limit'); end if;
  if c.max_coupons_total is not null then
    select count(*) into v_issued from public.treasure_coupons where campaign_id = c.id;
    if v_issued >= c.max_coupons_total then return jsonb_build_object('ok', false, 'code', 'sold_out'); end if;
  end if;

  v_pct := case a.tier when 'bronze' then c.bronze_percent when 'silver' then c.silver_percent else c.gold_percent end;
  v_max := case a.tier when 'bronze' then c.bronze_max_discount when 'silver' then c.silver_max_discount else c.gold_max_discount end;
  v_min := case a.tier when 'bronze' then c.bronze_min_order when 'silver' then c.silver_min_order else c.gold_min_order end;
  v_exp := now() + make_interval(days => c.coupon_valid_days);
  if c.coupon_fixed_expiry is not null then v_exp := least(v_exp, c.coupon_fixed_expiry); end if;
  if v_exp <= now() + interval '1 minute' then return jsonb_build_object('ok', false, 'code', 'closed'); end if;

  loop                                                                                   -- unique, unguessable code
    v_code := 'VH' || upper(substr(a.tier, 1, 1)) || '-' || public.treasure_rand(4) || '-' || public.treasure_rand(4);
    exit when not exists (select 1 from public.vp_coupons where code = v_code) and not exists (select 1 from public.treasure_coupons where code = v_code);
    v_try := v_try + 1; if v_try > 10 then raise exception 'could not allocate a coupon code'; end if;
  end loop;
  v_label := initcap(a.tier);

  -- the reward is a normal coupon in YOUR vp_coupons table: your checkout validates it (expiry, minimum order, categories, limits)
  insert into public.vp_coupons (code, description, percent_off, flat_off, max_discount, min_order, categories, exclude_live,
                                 starts_at, ends_at, per_user_limit, total_limit, active)
  values (v_code, 'Treasure Hunt ' || v_label || ' star: ' || trim(trailing '.' from trim(trailing '0' from v_pct::text)) || '% off, up to Rs ' || round(v_max),
          v_pct, null, v_max, v_min, c.coupon_categories, c.exclude_live, now(), v_exp, 1, 1, true);

  update public.treasure_assignments set status = 'claimed', claimed_at = now() where id = a.id;
  insert into public.treasure_coupons (code, assignment_id, player_id, campaign_id, tier, percent_off, max_discount, min_order, expires_at)
    values (v_code, a.id, p.id, c.id, a.tier, v_pct, v_max, v_min, v_exp);
  insert into public.treasure_discoveries (assignment_id, player_id, campaign_id, location_id, tier, coupon_code, ip_hash)
    values (a.id, p.id, c.id, a.location_id, a.tier, v_code, p_ip_hash);

  select count(*) into v_found from public.treasure_assignments where player_id = p.id and campaign_id = c.id and status = 'claimed';
  return jsonb_build_object('ok', true, 'tier', a.tier, 'percent', v_pct, 'max_discount', v_max, 'min_order', v_min, 'code', v_code,
                            'expires_at', v_exp, 'found', v_found, 'total', c.total_per_player, 'live_excluded', c.exclude_live, 'categories', c.coupon_categories);
end $$;

-- ---------------------------------------------------------------- the player's own collection
create or replace function public.treasure_collection(p_player uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare e jsonb; c public.treasure_campaigns; p public.treasure_players; v_tiers jsonb; v_coupons jsonb; v_red jsonb; v_old jsonb; v_found int;
begin
  select * into p from public.treasure_players where id = p_player;
  if not found then return jsonb_build_object('enabled', false); end if;
  e := public.treasure_ensure_assignments(p_player);
  if not (e->>'ok')::boolean then
    return jsonb_build_object('enabled', (e->>'reason') <> 'disabled', 'reason', e->>'reason', 'public_id', p.public_id, 'status', p.status, 'linked', p.user_id is not null);
  end if;
  select * into c from public.treasure_campaigns where id = (e->>'campaign_id')::uuid;

  select jsonb_object_agg(t.tier, jsonb_build_object('total', t.total, 'found', t.found, 'percent', t.pct, 'max_discount', t.mx, 'min_order', t.mn)) into v_tiers
  from (
    select x.tier,
           count(a.id) as total, count(a.id) filter (where a.status = 'claimed') as found,
           case x.tier when 'bronze' then c.bronze_percent when 'silver' then c.silver_percent else c.gold_percent end as pct,
           case x.tier when 'bronze' then c.bronze_max_discount when 'silver' then c.silver_max_discount else c.gold_max_discount end as mx,
           case x.tier when 'bronze' then c.bronze_min_order when 'silver' then c.silver_min_order else c.gold_min_order end as mn
    from (values ('bronze'),('silver'),('gold')) x(tier)
    left join public.treasure_assignments a on a.tier = x.tier and a.player_id = p_player and a.campaign_id = c.id
    group by x.tier
  ) t;
  select count(*) filter (where status = 'claimed') into v_found from public.treasure_assignments where player_id = p_player and campaign_id = c.id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'code', tc.code, 'tier', tc.tier, 'percent', tc.percent_off, 'max_discount', tc.max_discount, 'min_order', tc.min_order,
      'issued_at', tc.issued_at, 'expires_at', coalesce(vc.ends_at, tc.expires_at),
      'status', case when exists (select 1 from public.treasure_coupon_redemptions r where r.code = tc.code) then 'redeemed'
                     when tc.status = 'void' or not coalesce(vc.active, false) then 'unavailable'
                     when coalesce(vc.ends_at, tc.expires_at) <= now() then 'expired' else 'available' end) order by tc.issued_at desc), '[]'::jsonb)
    into v_coupons
  from public.treasure_coupons tc left join public.vp_coupons vc on vc.code = tc.code
  where tc.player_id = p_player and tc.campaign_id = c.id;

  select coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'tier', r.tier, 'percent', r.percent_off, 'order_no', r.order_no, 'saved', r.discount_amount, 'at', r.redeemed_at) order by r.redeemed_at desc), '[]'::jsonb)
    into v_red from public.treasure_coupon_redemptions r where r.player_id = p_player or r.player_id in (select id from public.treasure_players where merged_into = p_player);

  select coalesce(jsonb_agg(jsonb_build_object('code', tc.code, 'tier', tc.tier, 'percent', tc.percent_off, 'expires_at', coalesce(vc.ends_at, tc.expires_at),
      'status', case when exists (select 1 from public.treasure_coupon_redemptions r where r.code = tc.code) then 'redeemed'
                     when tc.status = 'void' or not coalesce(vc.active, false) then 'unavailable'
                     when coalesce(vc.ends_at, tc.expires_at) <= now() then 'expired' else 'available' end)), '[]'::jsonb)
    into v_old from public.treasure_coupons tc left join public.vp_coupons vc on vc.code = tc.code
    where tc.player_id in (select id from public.treasure_players where merged_into = p_player);

  return jsonb_build_object('enabled', true, 'public_id', p.public_id, 'status', p.status, 'linked', p.user_id is not null,
    'campaign', jsonb_build_object('name', c.name, 'ends_at', c.ends_at, 'valid_days', c.coupon_valid_days, 'exclude_live', c.exclude_live, 'categories', c.coupon_categories),
    'total', c.total_per_player, 'found', v_found, 'remaining', c.total_per_player - v_found,
    'tiers', v_tiers, 'coupons', v_coupons, 'redemptions', v_red, 'earlier_guest_coupons', v_old);
end $$;

-- ---------------------------------------------------------------- optional account linking
create or replace function public.treasure_link_account(p_player uuid, p_token_hash text, p_user uuid) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare p public.treasure_players; other public.treasure_players;
begin
  select * into p from public.treasure_players where id = p_player for update;
  if not found then return jsonb_build_object('status', 'no_player'); end if;
  if p.user_id = p_user then return jsonb_build_object('status', 'already'); end if;
  select * into other from public.treasure_players where user_id = p_user;
  if not found then
    if p.user_id is not null then return jsonb_build_object('status', 'conflict'); end if;     -- device hunt belongs to someone else
    update public.treasure_players set user_id = p_user where id = p.id;
    return jsonb_build_object('status', 'linked');
  end if;
  if other.status <> 'active' then return jsonb_build_object('status', 'blocked'); end if;
  -- the account already has a hunt: this device now uses it; the guest hunt's coupons stay valid and are listed as "earlier"
  update public.treasure_devices set player_id = other.id where token_hash = p_token_hash;
  if p.user_id is null then update public.treasure_players set merged_into = other.id where id = p.id; end if;
  return jsonb_build_object('status', 'switched');
end $$;

-- ---------------------------------------------------------------- admin (called only by the server after the owner is authenticated)
create or replace function public.treasure_admin_stats(p_campaign uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  select jsonb_build_object(
    'players_total',   (select count(*) from public.treasure_players),
    'players_today',   (select count(*) from public.treasure_players where (created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date),
    'players_disabled',(select count(*) from public.treasure_players where status = 'disabled'),
    'players_flagged', (select count(*) from public.treasure_players where strikes >= 10),
    'players_with_assignments', (select count(distinct player_id) from public.treasure_assignments where p_campaign is null or campaign_id = p_campaign),
    'discoveries',     (select count(*) from public.treasure_discoveries where p_campaign is null or campaign_id = p_campaign),
    'by_tier', coalesce((select jsonb_object_agg(tier, n) from (select tier, count(*) n from public.treasure_discoveries where p_campaign is null or campaign_id = p_campaign group by tier) x), '{}'::jsonb),
    'coupons_issued',  (select count(*) from public.treasure_coupons where p_campaign is null or campaign_id = p_campaign),
    'coupons_redeemed',(select count(*) from public.treasure_coupon_redemptions r join public.treasure_coupons tc on tc.code = r.code where p_campaign is null or tc.campaign_id = p_campaign),
    'discount_given',  (select coalesce(sum(r.discount_amount), 0) from public.treasure_coupon_redemptions r join public.treasure_coupons tc on tc.code = r.code where p_campaign is null or tc.campaign_id = p_campaign),
    'completed_hunts', (select count(*) from (select player_id from public.treasure_assignments where status = 'claimed' and (p_campaign is null or campaign_id = p_campaign) group by player_id, campaign_id having count(*) = 10) z)
  ) into v;
  return v;
end $$;

create or replace function public.treasure_admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_active uuid;
begin
  select id into v_active from public.treasure_campaigns where status = 'active' limit 1;
  return jsonb_build_object(
    'enabled', (select enabled from public.treasure_settings where id = 1),
    'campaigns', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from public.treasure_campaigns c), '[]'::jsonb),
    'active_campaign_id', v_active,
    'active_locations', (select count(*) from public.treasure_locations where is_active),
    'pages_covered', (select count(distinct page_key) from public.treasure_locations where is_active),
    'stats', public.treasure_admin_stats(v_active));
end $$;

create or replace function public.treasure_admin_set_enabled(p_enabled boolean) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  update public.treasure_settings set enabled = coalesce(p_enabled, false), updated_at = now() where id = 1;
  return jsonb_build_object('enabled', coalesce(p_enabled, false));
end $$;

create or replace function public.treasure_admin_save_campaign(p_id uuid, p_data jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare c public.treasure_campaigns; d jsonb := coalesce(p_data, '{}'::jsonb); v_has int; r public.treasure_campaigns;
  v_cats text[];
begin
  if d ? 'coupon_categories' then
    v_cats := case when jsonb_typeof(d->'coupon_categories') = 'array' and jsonb_array_length(d->'coupon_categories') > 0
                   then array(select jsonb_array_elements_text(d->'coupon_categories')) else null end;
  end if;
  if p_id is null then
    insert into public.treasure_campaigns (name, slug, status, starts_at, ends_at, bronze_count, silver_count, gold_count,
      bronze_percent, silver_percent, gold_percent, bronze_max_discount, silver_max_discount, gold_max_discount,
      bronze_min_order, silver_min_order, gold_min_order, coupon_valid_days, coupon_fixed_expiry, coupon_categories, exclude_live,
      daily_claim_limit, max_coupons_total, max_players)
    values (d->>'name', d->>'slug', 'draft', nullif(d->>'starts_at','')::timestamptz, nullif(d->>'ends_at','')::timestamptz,
      coalesce((d->>'bronze_count')::int, 5), coalesce((d->>'silver_count')::int, 3), coalesce((d->>'gold_count')::int, 2),
      coalesce((d->>'bronze_percent')::numeric, 5), coalesce((d->>'silver_percent')::numeric, 10), coalesce((d->>'gold_percent')::numeric, 15),
      coalesce((d->>'bronze_max_discount')::numeric, 300), coalesce((d->>'silver_max_discount')::numeric, 600), coalesce((d->>'gold_max_discount')::numeric, 1000),
      coalesce((d->>'bronze_min_order')::numeric, 499), coalesce((d->>'silver_min_order')::numeric, 799), coalesce((d->>'gold_min_order')::numeric, 1199),
      coalesce((d->>'coupon_valid_days')::int, 30), nullif(d->>'coupon_fixed_expiry','')::timestamptz, v_cats, coalesce((d->>'exclude_live')::boolean, true),
      coalesce((d->>'daily_claim_limit')::int, 10), nullif(d->>'max_coupons_total','')::int, nullif(d->>'max_players','')::int)
    returning * into r;
    return to_jsonb(r);
  end if;

  select * into c from public.treasure_campaigns where id = p_id for update;
  if not found then raise exception 'Campaign not found'; end if;
  select count(*) into v_has from public.treasure_assignments where campaign_id = p_id;
  if v_has > 0 and (
       (d ? 'bronze_count' and (d->>'bronze_count')::int <> c.bronze_count) or
       (d ? 'silver_count' and (d->>'silver_count')::int <> c.silver_count) or
       (d ? 'gold_count'   and (d->>'gold_count')::int   <> c.gold_count)) then
    raise exception 'Treasure quantities cannot change after players have started this campaign. Create a new campaign instead.';
  end if;
  update public.treasure_campaigns set
    name = coalesce(d->>'name', name),
    starts_at = case when d ? 'starts_at' then nullif(d->>'starts_at','')::timestamptz else starts_at end,
    ends_at   = case when d ? 'ends_at'   then nullif(d->>'ends_at','')::timestamptz   else ends_at end,
    bronze_count = coalesce((d->>'bronze_count')::int, bronze_count), silver_count = coalesce((d->>'silver_count')::int, silver_count), gold_count = coalesce((d->>'gold_count')::int, gold_count),
    bronze_percent = coalesce((d->>'bronze_percent')::numeric, bronze_percent), silver_percent = coalesce((d->>'silver_percent')::numeric, silver_percent), gold_percent = coalesce((d->>'gold_percent')::numeric, gold_percent),
    bronze_max_discount = coalesce((d->>'bronze_max_discount')::numeric, bronze_max_discount), silver_max_discount = coalesce((d->>'silver_max_discount')::numeric, silver_max_discount), gold_max_discount = coalesce((d->>'gold_max_discount')::numeric, gold_max_discount),
    bronze_min_order = coalesce((d->>'bronze_min_order')::numeric, bronze_min_order), silver_min_order = coalesce((d->>'silver_min_order')::numeric, silver_min_order), gold_min_order = coalesce((d->>'gold_min_order')::numeric, gold_min_order),
    coupon_valid_days = coalesce((d->>'coupon_valid_days')::int, coupon_valid_days),
    coupon_fixed_expiry = case when d ? 'coupon_fixed_expiry' then nullif(d->>'coupon_fixed_expiry','')::timestamptz else coupon_fixed_expiry end,
    coupon_categories = case when d ? 'coupon_categories' then v_cats else coupon_categories end,
    exclude_live = coalesce((d->>'exclude_live')::boolean, exclude_live),
    daily_claim_limit = coalesce((d->>'daily_claim_limit')::int, daily_claim_limit),
    max_coupons_total = case when d ? 'max_coupons_total' then nullif(d->>'max_coupons_total','')::int else max_coupons_total end,
    max_players = case when d ? 'max_players' then nullif(d->>'max_players','')::int else max_players end,
    updated_at = now()
  where id = p_id returning * into r;
  return to_jsonb(r);
end $$;

create or replace function public.treasure_admin_set_campaign_status(p_id uuid, p_status text) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r public.treasure_campaigns;
begin
  if p_status not in ('draft','active','paused','ended') then raise exception 'Invalid status'; end if;
  if p_status = 'active' then
    update public.treasure_campaigns set status = 'paused', updated_at = now() where status = 'active' and id <> p_id;   -- only one active campaign
  end if;
  update public.treasure_campaigns set status = p_status, updated_at = now() where id = p_id returning * into r;
  if not found then raise exception 'Campaign not found'; end if;
  return to_jsonb(r);
end $$;

create or replace function public.treasure_admin_locations() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'code', l.code, 'page_key', l.page_key, 'placement', l.placement, 'label', l.label, 'is_active', l.is_active,
           'assigned', (select count(*) from public.treasure_assignments a where a.location_id = l.id),
           'found',    (select count(*) from public.treasure_assignments a where a.location_id = l.id and a.status = 'claimed')) order by l.page_key, l.code), '[]'::jsonb)
  from public.treasure_locations l;
$$;

create or replace function public.treasure_admin_save_location(p_id uuid, p_data jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare d jsonb := coalesce(p_data, '{}'::jsonb); pl jsonb; r public.treasure_locations;
begin
  pl := d->'placement';
  if pl is not null then
    if jsonb_typeof(pl) <> 'object' or coalesce(pl->>'k','') not in ('h','p','card','foot')
       or coalesce((pl->>'i')::int, -1) not between 0 and 999
       or (pl ? 'at' and pl->>'at' not in ('start','end')) then
      raise exception 'Invalid placement. Use {"k":"h|p|card|foot","i":0-999,"at":"start|end"}';
    end if;
    pl := jsonb_strip_nulls(jsonb_build_object('k', pl->>'k', 'i', (pl->>'i')::int, 'at', pl->>'at'));
  end if;
  if p_id is null then
    insert into public.treasure_locations (code, page_key, placement, label, is_active)
    values (d->>'code', d->>'page_key', coalesce(pl, '{"k":"p","i":0}'::jsonb), nullif(d->>'label',''), coalesce((d->>'is_active')::boolean, true)) returning * into r;
  else
    update public.treasure_locations set
      page_key = coalesce(d->>'page_key', page_key), placement = coalesce(pl, placement),
      label = case when d ? 'label' then nullif(d->>'label','') else label end,
      is_active = coalesce((d->>'is_active')::boolean, is_active)
    where id = p_id returning * into r;
    if not found then raise exception 'Location not found'; end if;
  end if;
  return to_jsonb(r);
end $$;

create or replace function public.treasure_admin_players(p_q text, p_limit int, p_offset int) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
    select p.public_id, p.id, p.status, p.strikes, p.created_at, p.last_seen_at, p.user_id is not null as linked,
           (select count(*) from public.treasure_discoveries d where d.player_id = p.id) as found,
           (select count(*) from public.treasure_coupons c where c.player_id = p.id) as coupons,
           (select count(*) from public.treasure_coupon_redemptions r where r.player_id = p.id) as redeemed
    from public.treasure_players p
    where coalesce(p_q, '') = '' or p.public_id ilike '%' || replace(replace(p_q, '%', ''), '_', '') || '%'
    order by p.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
  ) x;
$$;

create or replace function public.treasure_admin_player(p_player uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p public.treasure_players;
begin
  select * into p from public.treasure_players where id = p_player;
  if not found then raise exception 'Player not found'; end if;
  return jsonb_build_object(
    'player', jsonb_build_object('public_id', p.public_id, 'id', p.id, 'status', p.status, 'disabled_reason', p.disabled_reason, 'strikes', p.strikes,
                                  'created_at', p.created_at, 'last_seen_at', p.last_seen_at, 'linked', p.user_id is not null, 'devices', (select count(*) from public.treasure_devices where player_id = p.id)),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('tier', a.tier, 'status', a.status, 'page', l.page_key, 'location', l.code, 'claimed_at', a.claimed_at) order by a.tier, l.page_key)
                             from public.treasure_assignments a join public.treasure_locations l on l.id = a.location_id where a.player_id = p.id), '[]'::jsonb),
    'coupons', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'tier', c.tier, 'percent', c.percent_off, 'expires_at', c.expires_at, 'status', c.status,
                                  'redeemed', exists (select 1 from public.treasure_coupon_redemptions r where r.code = c.code)) order by c.issued_at desc)
                         from public.treasure_coupons c where c.player_id = p.id), '[]'::jsonb));
end $$;

create or replace function public.treasure_admin_set_player_status(p_player uuid, p_status text, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_void int := 0;
begin
  if p_status not in ('active','disabled') then raise exception 'Invalid status'; end if;
  update public.treasure_players set status = p_status,
         disabled_reason = case when p_status = 'disabled' then left(coalesce(p_reason, ''), 300) else null end,
         disabled_at = case when p_status = 'disabled' then now() else null end
   where id = p_player;
  if not found then raise exception 'Player not found'; end if;
  if p_status = 'disabled' then
    -- coupons that were never used are switched off in the checkout table too
    with v as (
      select tc.code from public.treasure_coupons tc
      where tc.player_id = p_player and tc.status = 'issued' and not exists (select 1 from public.vp_orders o where o.coupon_code = tc.code)
    ), u as (update public.vp_coupons set active = false where code in (select code from v) returning code)
    update public.treasure_coupons set status = 'void', void_reason = 'player disabled' where code in (select code from u);
    get diagnostics v_void = row_count;
  end if;
  return jsonb_build_object('status', p_status, 'coupons_voided', v_void);
end $$;

create or replace function public.treasure_admin_export(p_type text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_type = 'discoveries' then
    return coalesce((select jsonb_agg(jsonb_build_object('discovered_at', d.discovered_at, 'player_id', p.public_id, 'campaign', c.name, 'tier', d.tier, 'page', l.page_key, 'coupon', d.coupon_code) order by d.discovered_at)
      from public.treasure_discoveries d join public.treasure_players p on p.id = d.player_id join public.treasure_campaigns c on c.id = d.campaign_id join public.treasure_locations l on l.id = d.location_id), '[]'::jsonb);
  elsif p_type = 'coupons' then
    return coalesce((select jsonb_agg(jsonb_build_object('code', tc.code, 'player_id', p.public_id, 'tier', tc.tier, 'percent', tc.percent_off, 'max_discount', tc.max_discount, 'min_order', tc.min_order,
        'issued_at', tc.issued_at, 'expires_at', tc.expires_at, 'status', tc.status,
        'redeemed_order', (select r.order_no from public.treasure_coupon_redemptions r where r.code = tc.code limit 1),
        'discount_given', (select r.discount_amount from public.treasure_coupon_redemptions r where r.code = tc.code limit 1)) order by tc.issued_at)
      from public.treasure_coupons tc join public.treasure_players p on p.id = tc.player_id), '[]'::jsonb);
  elsif p_type = 'players' then
    return coalesce((select jsonb_agg(jsonb_build_object('player_id', p.public_id, 'status', p.status, 'linked_account', p.user_id is not null, 'strikes', p.strikes, 'created_at', p.created_at,
        'last_seen_at', p.last_seen_at, 'found', (select count(*) from public.treasure_discoveries d where d.player_id = p.id)) order by p.created_at)
      from public.treasure_players p), '[]'::jsonb);
  end if;
  raise exception 'Unknown report type';
end $$;

-- ---------------------------------------------------------------- permissions: the browser keys can call NOTHING here
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'treasure\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
grant select, insert, update, delete on all tables in schema public to service_role;   -- no-op on Supabase (already granted); harmless elsewhere

-- ---------------------------------------------------------------- starter data (edit in Admin > Treasure Hunt)
insert into public.treasure_campaigns (name, slug, status) values ('Hidden Stars - Launch Hunt', 'launch-hunt', 'active') on conflict (slug) do nothing;

-- placement k: h = after a heading, p = end of a paragraph/list text, card = product/category card title, foot = footer text.
-- i = which one (wraps around if the page has fewer).  Nothing here is ever sent to the browser except the visitor's own 10.
insert into public.treasure_locations (code, page_key, placement, label) values
 ('home-1','index','{"k":"h","i":2}','Home heading'),            ('home-2','index','{"k":"p","i":6}','Home paragraph'),
 ('home-3','index','{"k":"card","i":3}','Home card'),            ('home-4','index','{"k":"foot","i":0}','Home footer'),
 ('toys-1','toys','{"k":"h","i":1}','Toys heading'),             ('toys-2','toys','{"k":"p","i":3}','Toys text'),
 ('toys-3','toys','{"k":"foot","i":1}','Toys footer'),
 ('pets-1','pets','{"k":"h","i":2}','Pets heading'),             ('pets-2','pets','{"k":"p","i":4}','Pets text'),
 ('aqua-1','aquariums','{"k":"card","i":2}','Aquarium card'),    ('aqua-2','aquariums','{"k":"h","i":0}','Aquarium heading'),
 ('aqua-3','aquariums','{"k":"foot","i":2}','Aquarium footer'),
 ('food-1','foods','{"k":"card","i":1}','Food card'),            ('food-2','foods','{"k":"p","i":2}','Food text'),
 ('acc-1','accessories','{"k":"card","i":5}','Accessory card'),  ('acc-2','accessories','{"k":"h","i":1}','Accessory heading'),
 ('acc-3','accessories','{"k":"foot","i":0}','Accessory footer'),
 ('fish-1','fish','{"k":"card","i":11}','Fish card'),            ('fish-2','fish','{"k":"card","i":40}','Fish card (lower)'),
 ('fish-3','fish','{"k":"p","i":1}','Fish text'),
 ('dogs-1','dogs','{"k":"card","i":7}','Dog card'),              ('dogs-2','dogs','{"k":"foot","i":1}','Dog footer'),
 ('cats-1','cats','{"k":"card","i":3}','Cat card'),              ('cats-2','cats','{"k":"h","i":1}','Cat heading'),
 ('birds-1','birds','{"k":"card","i":6}','Bird card'),           ('birds-2','birds','{"k":"p","i":2}','Bird text'),
 ('small-1','small-pets','{"k":"card","i":5}','Small pet card'), ('small-2','small-pets','{"k":"foot","i":0}','Small pet footer'),
 ('plants-1','plants','{"k":"card","i":2}','Plant card'),        ('plants-2','plants','{"k":"p","i":3}','Plant text'),
 ('new-1','new-arrivals','{"k":"h","i":1}','New arrivals heading'),
 ('offers-1','offers','{"k":"p","i":4}','Offers text'),
 ('about-1','about','{"k":"p","i":5}','About text'),             ('about-2','about','{"k":"h","i":2}','About heading'),
 ('care-1','care-guide','{"k":"h","i":3}','Care guide heading'), ('care-2','care-guide','{"k":"p","i":6}','Care guide text'),
 ('faq-1','faq','{"k":"h","i":2}','FAQ heading'),
 ('contact-1','contact','{"k":"p","i":2}','Contact text'),
 ('market-1','marketplace','{"k":"h","i":1}','Marketplace heading'),
 ('guide-cycle','guide-aquarium-cycling','{"k":"p","i":7}','Cycling guide text'),
 ('guide-feed','guide-pet-feeding','{"k":"h","i":2}','Feeding guide heading'),
 ('guide-puppy','guide-puppy-care','{"k":"p","i":5}','Puppy guide text'),
 ('guide-kitten','guide-kitten-care','{"k":"p","i":4}','Kitten guide text'),
 ('guide-tank','guide-fish-tank-maintenance','{"k":"h","i":2}','Tank guide heading'),
 ('prod-koi','product/koi-fish','{"k":"p","i":2}','Koi product page'),
 ('prod-gold','product/golden-retriever','{"k":"h","i":1}','Golden Retriever product page'),
 ('prod-persian','product/persian-cat','{"k":"p","i":3}','Persian cat product page'),
 ('prod-filter','product/aquarium-filter','{"k":"p","i":1}','Aquarium filter product page'),
 ('prod-dogfood','product/premium-dog-food','{"k":"h","i":2}','Dog food product page'),
 ('prod-chew','product/chew-bone-toy','{"k":"p","i":2}','Chew toy product page'),
 ('prod-tank3','product/3-feet-aquarium-tank','{"k":"p","i":3}','3ft tank product page'),
 ('prod-fern','product/java-fern','{"k":"h","i":1}','Java fern product page')
on conflict (code) do nothing;

select 'Treasure Hunt installed. It is currently DISABLED: switch it on in Admin > Treasure Hunt.' as result;
