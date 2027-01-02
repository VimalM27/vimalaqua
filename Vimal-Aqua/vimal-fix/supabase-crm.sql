-- =====================================================================
-- CRM tables. Run ONCE in Supabase > SQL Editor. Safe to re-run.
-- Adds new crm_* tables only; no existing table is changed.
-- Access: admins only (public.vp_is_admin()). The website may only ADD a new lead.
-- =====================================================================
begin;

create table if not exists public.crm_companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 150),
  industry text, phone text, email text, website text, city text, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table if not exists public.crm_contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  type text not null default 'customer' check (type in ('customer','contact','vendor','supplier')),
  company_id uuid references public.crm_companies(id) on delete set null,
  phone text, email text, city text, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table if not exists public.crm_leads (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  phone text check (char_length(phone) <= 20), email text check (char_length(email) <= 150),
  message text check (char_length(message) <= 2000),
  source text not null default 'manual' check (source in ('website','chatbot','whatsapp','phone','walk-in','manual','import')),
  status text not null default 'new' check (status in ('new','contacted','qualified','converted','lost')),
  notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table if not exists public.crm_deals (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  contact_id uuid references public.crm_contacts(id) on delete set null,
  company_id uuid references public.crm_companies(id) on delete set null,
  value numeric(12,2) not null default 0 check (value >= 0),
  stage text not null default 'new' check (stage in ('new','proposal','negotiation','won','lost')),
  expected_close date, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table if not exists public.crm_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  due_date date, priority text not null default 'normal' check (priority in ('low','normal','high')),
  status text not null default 'open' check (status in ('open','done')),
  contact_id uuid references public.crm_contacts(id) on delete set null,
  deal_id uuid references public.crm_deals(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table if not exists public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'note' check (kind in ('note','call','whatsapp','email','meeting','system')),
  summary text not null check (char_length(btrim(summary)) between 1 and 500),
  contact_id uuid references public.crm_contacts(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['crm_companies','crm_contacts','crm_leads','crm_deals','crm_tasks','crm_activities'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "crm admin" on public.%I', t);
    execute format('create policy "crm admin" on public.%I for all to authenticated using (public.vp_is_admin()) with check (public.vp_is_admin())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- website visitors may submit a new lead, but can never read, change or delete one
grant insert (name, phone, email, message, source) on public.crm_leads to anon;
drop policy if exists "website can add leads" on public.crm_leads;
create policy "website can add leads" on public.crm_leads for insert to anon, authenticated
  with check (source in ('website','chatbot') and status = 'new' and notes is null);

-- automatic activity history
create or replace function public.crm_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create or replace function public.crm_log() returns trigger language plpgsql security definer set search_path = public as $$
declare r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  insert into public.crm_activities (kind, summary)
  values ('system', left(case tg_table_name when 'crm_companies' then 'Company' when 'crm_contacts' then 'Contact' when 'crm_leads' then 'Lead' when 'crm_deals' then 'Deal' else 'Task' end || ' ' ||
    case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'updated' else 'deleted' end || ': ' ||
    coalesce(r->>'name', r->>'title', '') ||
    case when tg_op = 'UPDATE' and coalesce(r->>'status', r->>'stage') is not null then ' (' || coalesce(r->>'status', r->>'stage') || ')' else '' end, 500));
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['crm_companies','crm_contacts','crm_leads','crm_deals','crm_tasks'] loop
    execute format('drop trigger if exists crm_touch on public.%I', t);
    execute format('create trigger crm_touch before update on public.%I for each row execute function public.crm_touch()', t);
    execute format('drop trigger if exists crm_log on public.%I', t);
    execute format('create trigger crm_log after insert or update or delete on public.%I for each row execute function public.crm_log()', t);
  end loop;
end $$;
commit;
