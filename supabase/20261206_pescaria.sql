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

insert into public.checklist_items(item_id,category,name,details,target_quantity,position)
values
('rn-abril-2027-0-1-mes-body-manga-curta-minimo-4','RN • Abril/2027 (0–1 mês)','Body manga curta','',4,0),
('rn-abril-2027-0-1-mes-body-manga-longa-minimo-6','RN • Abril/2027 (0–1 mês)','Body manga longa','',6,1),
('rn-abril-2027-0-1-mes-calca-mijao-minimo-6','RN • Abril/2027 (0–1 mês)','Calça/mijão','',6,2),
('rn-abril-2027-0-1-mes-macacao-comprido-minimo-6','RN • Abril/2027 (0–1 mês)','Macacão comprido','',6,3),
('rn-abril-2027-0-1-mes-casaquinho-minimo-2','RN • Abril/2027 (0–1 mês)','Casaquinho','',2,4),
('rn-abril-2027-0-1-mes-meias-minimo-6-pares','RN • Abril/2027 (0–1 mês)','Meias','pares',6,5),
('rn-abril-2027-0-1-mes-pijamas-minimo-2','RN • Abril/2027 (0–1 mês)','Pijamas','',2,6),
('rn-abril-2027-0-1-mes-mantas-minimo-4-2-leves-2-quentes','RN • Abril/2027 (0–1 mês)','Mantas','(2 leves + 2 quentes)',4,7),
('rn-abril-2027-0-1-mes-cueiros-minimo-3','RN • Abril/2027 (0–1 mês)','Cueiros','',3,8),
('rn-abril-2027-0-1-mes-fraldas-de-pano-boca-minimo-12','RN • Abril/2027 (0–1 mês)','Fraldas de pano/boca','',12,9),
('rn-abril-2027-0-1-mes-toalhas-fralda-minimo-4','RN • Abril/2027 (0–1 mês)','Toalhas-fralda','',4,10),
('rn-abril-2027-0-1-mes-lencois-minimo-3','RN • Abril/2027 (0–1 mês)','Lençóis','',3,11),
('p-maio-junho-2027-1-3-meses-bodies-minimo-8-priorizar-manga-longa','P • Maio–Junho/2027 (1–3 meses)','Bodies','(priorizar manga longa)',8,12),
('p-maio-junho-2027-1-3-meses-calcas-mijoes-minimo-6','P • Maio–Junho/2027 (1–3 meses)','Calças/mijões','',6,13),
('p-maio-junho-2027-1-3-meses-macacoes-minimo-6','P • Maio–Junho/2027 (1–3 meses)','Macacões','',6,14),
('p-maio-junho-2027-1-3-meses-casaquinhos-minimo-2','P • Maio–Junho/2027 (1–3 meses)','Casaquinhos','',2,15),
('p-maio-junho-2027-1-3-meses-meias-minimo-6-pares','P • Maio–Junho/2027 (1–3 meses)','Meias','pares',6,16),
('p-maio-junho-2027-1-3-meses-pijamas-minimo-3','P • Maio–Junho/2027 (1–3 meses)','Pijamas','',3,17),
('m-julho-setembro-2027-3-6-meses-bodies-minimo-10-mistura-de-manga-longa-e-curta','M • Julho–Setembro/2027 (3–6 meses)','Bodies','(mistura de manga longa e curta)',10,18),
('m-julho-setembro-2027-3-6-meses-calcas-shorts-minimo-6','M • Julho–Setembro/2027 (3–6 meses)','Calças/shorts','',6,19),
('m-julho-setembro-2027-3-6-meses-macacoes-minimo-6','M • Julho–Setembro/2027 (3–6 meses)','Macacões','',6,20),
('m-julho-setembro-2027-3-6-meses-casaquinhos-minimo-2','M • Julho–Setembro/2027 (3–6 meses)','Casaquinhos','',2,21),
('m-julho-setembro-2027-3-6-meses-meias-minimo-6-pares','M • Julho–Setembro/2027 (3–6 meses)','Meias','pares',6,22),
('m-julho-setembro-2027-3-6-meses-pijamas-minimo-3','M • Julho–Setembro/2027 (3–6 meses)','Pijamas','',3,23),
('banho-e-higiene-0-6-meses-banheira-1','Banho e higiene • 0–6 meses','Banheira','',1,24),
('banho-e-higiene-0-6-meses-kit-de-higiene-basico-1','Banho e higiene • 0–6 meses','Kit de higiene básico','',1,25),
('banho-e-higiene-0-6-meses-termometro-digital-1','Banho e higiene • 0–6 meses','Termômetro digital','',1,26),
('banho-e-higiene-0-6-meses-escova-pente-macios-1-kit','Banho e higiene • 0–6 meses','Escova/pente macios','kit',1,27),
('banho-e-higiene-0-6-meses-cortador-lixa-de-unha-infantil-1','Banho e higiene • 0–6 meses','Cortador/lixa de unha infantil','',1,28),
('banho-e-higiene-0-6-meses-trocador-portatil-1','Banho e higiene • 0–6 meses','Trocador portátil','',1,29),
('banho-e-higiene-0-6-meses-toalhas-fralda-4-a-5','Banho e higiene • 0–6 meses','Toalhas-fralda','',4,30),
('sono-e-quarto-0-6-meses-berco-ou-mini-berco-1','Sono e quarto • 0–6 meses','Berço ou mini berço','',1,31),
('sono-e-quarto-0-6-meses-colchao-firme-adequado-1','Sono e quarto • 0–6 meses','Colchão firme adequado','',1,32),
('sono-e-quarto-0-6-meses-lencois-3','Sono e quarto • 0–6 meses','Lençóis','',3,33),
('sono-e-quarto-0-6-meses-protetores-de-colchao-2','Sono e quarto • 0–6 meses','Protetores de colchão','',2,34),
('sono-e-quarto-0-6-meses-saco-de-dormir-1-para-testar-adaptacao','Sono e quarto • 0–6 meses','Saco de dormir','para testar adaptação',1,35),
('sono-e-quarto-0-6-meses-organizadores-cabides-conforme-espaco','Sono e quarto • 0–6 meses','Organizadores/cabides','conforme espaço',1,36),
('passeio-e-transporte-0-6-meses-carrinho-1','Passeio e transporte • 0–6 meses','Carrinho','',1,37),
('passeio-e-transporte-0-6-meses-bebe-conforto-1','Passeio e transporte • 0–6 meses','Bebê conforto','',1,38),
('passeio-e-transporte-0-6-meses-mochila-bolsa-de-passeio-1','Passeio e transporte • 0–6 meses','Mochila/bolsa de passeio','',1,39),
('passeio-e-transporte-0-6-meses-bolsa-ou-mala-maior-1','Passeio e transporte • 0–6 meses','Bolsa ou mala maior','',1,40),
('passeio-e-transporte-0-6-meses-trocador-de-bolsa-1','Passeio e transporte • 0–6 meses','Trocador de bolsa','',1,41),
('passeio-e-transporte-0-6-meses-sling-canguru-ergonomico-1-para-testar-adaptacao','Passeio e transporte • 0–6 meses','Sling/canguru ergonômico','para testar adaptação',1,42),
('fraldas-e-consumo-compra-gradual-fraldas-rn-apenas-1-pacote-inicial','Fraldas e consumo • compra gradual','Fraldas RN','pacote inicial',1,43),
('fraldas-e-consumo-compra-gradual-fraldas-p-2-a-3-pacotes-para-comecar','Fraldas e consumo • compra gradual','Fraldas P','pacotes para começar',2,44),
('fraldas-e-consumo-compra-gradual-lencos-umedecidos-cerca-de-400-unidades-para-o-primeiro-ciclo','Fraldas e consumo • compra gradual','Lenços umedecidos','unidades para o primeiro ciclo',400,45),
('fraldas-e-consumo-compra-gradual-pomada-de-barreira-1-unidade-para-comecar','Fraldas e consumo • compra gradual','Pomada de barreira','unidade para começar',1,46),
('alimentacao-conforme-necessidade-babadores-minimo-6','Alimentação • conforme necessidade','Babadores','',6,47),
('alimentacao-conforme-necessidade-paninhos-de-boca-incluidos-nas-12-fraldas-panos','Alimentação • conforme necessidade','Paninhos de boca','incluídos nas 12 fraldas/panos',1,48),
('alimentacao-conforme-necessidade-almofada-de-amamentacao-1-se-desejar','Alimentação • conforme necessidade','Almofada de amamentação',', se desejar',1,49),
('alimentacao-conforme-necessidade-mamadeiras-comprar-apenas-se-houver-necessidade','Alimentação • conforme necessidade','Mamadeiras','comprar apenas se houver necessidade',1,50),
('alimentacao-conforme-necessidade-escova-de-mamadeira-1-se-usar-mamadeira','Alimentação • conforme necessidade','Escova de mamadeira',', se usar mamadeira',1,51),
('mamae-higiene-e-conforto-pos-parto-absorventes-pos-parto-fluxo-intenso-2-pacotes-para-iniciar','Mamãe • higiene e conforto pós-parto','Absorventes pós-parto/fluxo intenso','pacotes para iniciar',2,52),
('mamae-higiene-e-conforto-pos-parto-calcinhas-confortaveis-de-cintura-alta-minimo-6','Mamãe • higiene e conforto pós-parto','Calcinhas confortáveis de cintura alta','',6,53),
('mamae-higiene-e-conforto-pos-parto-camisolas-pijamas-com-abertura-frontal-minimo-3','Mamãe • higiene e conforto pós-parto','Camisolas/pijamas com abertura frontal','',3,54),
('mamae-higiene-e-conforto-pos-parto-roupao-leve-1','Mamãe • higiene e conforto pós-parto','Roupão leve','',1,55),
('mamae-higiene-e-conforto-pos-parto-chinelos-confortaveis-1-par','Mamãe • higiene e conforto pós-parto','Chinelos confortáveis','par',1,56),
('mamae-higiene-e-conforto-pos-parto-garrafa-de-agua-1','Mamãe • higiene e conforto pós-parto','Garrafa de água','',1,57),
('mamae-higiene-e-conforto-pos-parto-necessaire-de-higiene-pessoal-1-kit','Mamãe • higiene e conforto pós-parto','Necessaire de higiene pessoal','kit',1,58),
('mamae-amamentacao-sutias-de-amamentacao-minimo-3','Mamãe • amamentação','Sutiãs de amamentação','',3,59),
('mamae-amamentacao-blusas-camisetas-com-acesso-facil-minimo-4','Mamãe • amamentação','Blusas/camisetas com acesso fácil','',4,60),
('mamae-amamentacao-discos-protetores-absorventes-para-seios-1-caixa-para-iniciar','Mamãe • amamentação','Discos/protetores absorventes para seios','caixa para iniciar',1,61),
('mamae-amamentacao-almofada-de-amamentacao-1-se-desejar','Mamãe • amamentação','Almofada de amamentação',', se desejar',1,62),
('mamae-amamentacao-recipientes-proprios-para-armazenar-leite-6-para-iniciar-somente-se-houver-necessidade-de-extracao','Mamãe • amamentação','Recipientes próprios para armazenar leite','para iniciar, somente se houver necessidade de extração',6,63),
('mamae-amamentacao-bomba-de-extracao-1-somente-se-houver-necessidade-orientacao','Mamãe • amamentação','Bomba de extração',', somente se houver necessidade/orientação',1,64),
('mamae-recuperacao-e-acompanhamento-termometro-digital-1-pode-ser-compartilhado-com-o-kit-da-casa','Mamãe • recuperação e acompanhamento','Termômetro digital','(pode ser compartilhado com o kit da casa)',1,65),
('mamae-recuperacao-e-acompanhamento-medicamentos-somente-os-prescritos-orientados-pela-equipe-de-saude','Mamãe • recuperação e acompanhamento','Medicamentos','somente os prescritos/orientados pela equipe de saúde',1,66),
('mamae-recuperacao-e-acompanhamento-cinta-faixa-meia-de-compressao-ou-itens-pos-cirurgicos-somente-mediante-orientacao-profissional','Mamãe • recuperação e acompanhamento','Cinta/faixa, meia de compressão ou itens pós-cirúrgicos','somente mediante orientação profissional',1,67),
('mamae-recuperacao-e-acompanhamento-consulta-retorno-de-puerperio-programar-conforme-orientacao-da-maternidade-obstetra','Mamãe • recuperação e acompanhamento','Consulta/retorno de puerpério','programar conforme orientação da maternidade/obstetra',1,68)
on conflict (item_id) do nothing;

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
