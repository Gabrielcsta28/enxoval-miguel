-- Extensão do projeto existente. Nenhuma marcação, atualização ou foto é removida.
begin;

create table if not exists public.site_editors (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.site_editors enable row level security;
revoke all on public.site_editors from public, anon, authenticated;
grant select on public.site_editors to authenticated;
drop policy if exists "editor sees own membership" on public.site_editors;
create policy "editor sees own membership" on public.site_editors
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.is_site_editor()
returns boolean language sql stable security definer set search_path = ''
as $function$
  select exists (select 1 from public.site_editors where user_id = (select auth.uid()));
$function$;
revoke all on function public.is_site_editor() from public;
grant execute on function public.is_site_editor() to anon, authenticated;

create table if not exists public.checklist_items (
  item_id text primary key check (char_length(item_id) between 1 and 512),
  category text not null check (char_length(btrim(category)) between 1 and 160),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  details text not null default '' check (char_length(details) <= 500),
  target_quantity integer not null default 1 check (target_quantity between 1 and 100000),
  position integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.checklist_status add column if not exists quantity integer
  check (quantity between 0 and 100000);
-- NULL deliberately preserves the meaning of legacy checked/unchecked records.

create table if not exists public.medications (
  id uuid primary key default gen_random_uuid(),
  person text not null check (person in ('mother','baby')),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  dosage text not null default '' check (char_length(dosage) <= 200),
  schedule text not null default '' check (char_length(schedule) <= 200),
  prescribed_by text not null default '' check (char_length(prescribed_by) <= 160),
  starts_on date,
  ends_on date,
  notes text not null default '' check (char_length(notes) <= 1000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or ends_on >= starts_on)
);
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  person text not null check (person in ('mother','baby')),
  kind text not null check (kind in ('consultation','exam','other')),
  scheduled_at timestamptz not null,
  location text not null default '' check (char_length(location) <= 250),
  provider text not null default '' check (char_length(provider) <= 160),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists appointments_scheduled_at_idx on public.appointments(scheduled_at);

alter table public.checklist_items enable row level security;
alter table public.medications enable row level security;
alter table public.appointments enable row level security;
alter table public.checklist_status enable row level security;
alter table public.pregnancy_updates enable row level security;
revoke all on public.checklist_items, public.medications, public.appointments from public, anon, authenticated;
grant select on public.checklist_items to anon, authenticated;
grant insert, update, delete on public.checklist_items to authenticated;
grant select, insert, update, delete on public.medications, public.appointments to authenticated;

drop policy if exists "public active checklist" on public.checklist_items;
create policy "public active checklist" on public.checklist_items for select to anon, authenticated using (not archived);
drop policy if exists "editors manage checklist" on public.checklist_items;
create policy "editors manage checklist" on public.checklist_items for all to authenticated
  using ((select public.is_site_editor())) with check ((select public.is_site_editor()));

-- Restrictive write policies narrow any existing permissive write policy.
do $policies$
declare table_name text; operation text; policy_name text;
begin
  foreach table_name in array array['checklist_status','pregnancy_updates','checklist_items'] loop
    foreach operation in array array['insert','update','delete'] loop
      policy_name := 'only parents ' || operation;
      execute format('drop policy if exists %I on public.%I', policy_name, table_name);
      if operation = 'insert' then
        execute format('create policy %I on public.%I as restrictive for insert to authenticated with check ((select public.is_site_editor()))', policy_name, table_name);
      elsif operation = 'update' then
        execute format('create policy %I on public.%I as restrictive for update to authenticated using ((select public.is_site_editor())) with check ((select public.is_site_editor()))', policy_name, table_name);
      else
        execute format('create policy %I on public.%I as restrictive for delete to authenticated using ((select public.is_site_editor()))', policy_name, table_name);
      end if;
    end loop;
  end loop;
  foreach table_name in array array['medications','appointments'] loop
    execute format('drop policy if exists %I on public.%I', 'parents private access', table_name);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.is_site_editor())) with check ((select public.is_site_editor()))', 'parents private access', table_name);
    execute format('drop policy if exists %I on public.%I', 'parents private restriction', table_name);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select public.is_site_editor())) with check ((select public.is_site_editor()))', 'parents private restriction', table_name);
  end loop;
end;
$policies$;

-- Existing public pregnancy photographs keep the same bucket and addresses.
do $storage$
declare operation text; policy_name text; predicate text;
begin
  predicate := '(bucket_id <> ''ultrassom'' or (select public.is_site_editor()))';
  foreach operation in array array['insert','update','delete'] loop
    policy_name := 'parents ultrasound ' || operation;
    execute format('drop policy if exists %I on storage.objects', policy_name);
    if operation = 'insert' then
      execute format('create policy %I on storage.objects as restrictive for insert to authenticated with check (%s)', policy_name, predicate);
    elsif operation = 'update' then
      execute format('create policy %I on storage.objects as restrictive for update to authenticated using (%s) with check (%s)', policy_name, predicate, predicate);
    else
      execute format('create policy %I on storage.objects as restrictive for delete to authenticated using (%s)', policy_name, predicate);
    end if;
  end loop;
end;
$storage$;

-- SEED_CHECKLIST

create or replace function public.save_checklist_item(p_item jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $function$
declare
  item_key text := p_item->>'item_id';
  target integer := (p_item->>'target_quantity')::integer;
  previous public.checklist_items%rowtype;
  saved public.checklist_items%rowtype;
  received integer := 0;
begin
  if not public.is_site_editor() then
    raise exception 'Conta não autorizada.' using errcode = '42501';
  end if;
  if item_key is null or char_length(item_key) not between 1 and 512
    or target is null or target not between 1 and 100000 then
    raise exception 'Item ou quantidade inválida.' using errcode = '22023';
  end if;
  select * into previous from public.checklist_items where item_id = item_key for update;
  if found then
    select coalesce(quantity, case when checked then previous.target_quantity else 0 end)
      into received from public.checklist_status where item_id = item_key for update;
  end if;
  received := coalesce(received, 0);
  insert into public.checklist_items(item_id, category, name, details, target_quantity, position)
  values (item_key, btrim(p_item->>'category'), btrim(p_item->>'name'), coalesce(p_item->>'details',''), target, coalesce((p_item->>'position')::integer,0))
  on conflict (item_id) do update set category=excluded.category, name=excluded.name,
    details=excluded.details, target_quantity=excluded.target_quantity,
    position=excluded.position, archived=false, updated_at=now()
  returning * into saved;
  insert into public.checklist_status(item_id, quantity, checked, updated_at)
  values (item_key, received, received >= target, now())
  on conflict (item_id) do update set quantity=excluded.quantity, checked=excluded.checked, updated_at=now();
  return to_jsonb(saved);
end;
$function$;
revoke all on function public.save_checklist_item(jsonb) from public, anon;
grant execute on function public.save_checklist_item(jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
