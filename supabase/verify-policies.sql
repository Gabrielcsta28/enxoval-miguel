-- Regression checks run entirely in a transaction that is rolled back.
-- Run only after the migration and private editor authorization.
begin;
create temporary table verification_context as
select array_agg(user_id order by user_id) as parents,
  'verification-' || gen_random_uuid()::text as item_id,
  gen_random_uuid() as medication_id, gen_random_uuid() as appointment_id
from public.site_editors;
grant select on verification_context to anon, authenticated;
do $check$
begin
  if (select cardinality(parents) from verification_context) <> 2 then
    raise exception 'Expected exactly two editors.';
  end if;
end;
$check$;
select set_config('request.jwt.claim.sub', (select parents[1]::text from verification_context), true);
set local role authenticated;
do $check$
declare key text := (select item_id from verification_context);
begin
  if not public.is_site_editor() then raise exception 'Parent A must be an editor.'; end if;
  perform public.save_checklist_item(jsonb_build_object('item_id',key,'name','Verification item','category','Verification','details','','target_quantity',6,'position',99999));
  update public.checklist_status set quantity=null, checked=true where item_id=key;
  perform public.save_checklist_item(jsonb_build_object('item_id',key,'name','Renamed verification item','category','Verification','details','','target_quantity',10,'position',99999));
  if not exists(select 1 from public.checklist_status where item_id=key and quantity=6 and not checked) then
    raise exception 'Legacy quantities were lost when renaming.';
  end if;
  insert into public.medications(id,person,name,notes) select medication_id,'mother','Verification only','Fictitious test record' from verification_context;
  insert into public.appointments(id,person,kind,title,scheduled_at) select appointment_id,'baby','exam','Verification only',now() from verification_context;
end;
$check$;
reset role;
select set_config('request.jwt.claim.sub', (select parents[2]::text from verification_context), true);
set local role authenticated;
do $check$
begin
  if not public.is_site_editor() then raise exception 'Parent B must be an editor.'; end if;
  if not exists(select 1 from public.medications where id=(select medication_id from verification_context))
    or not exists(select 1 from public.appointments where id=(select appointment_id from verification_context)) then
    raise exception 'Both parents must share the private records.';
  end if;
  update public.checklist_status set quantity=4 where item_id=(select item_id from verification_context);
  if not exists(select 1 from public.checklist_status where item_id=(select item_id from verification_context) and quantity=4) then
    raise exception 'Parent B cannot edit quantities.';
  end if;
end;
$check$;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
set local role authenticated;
do $check$
begin
  if public.is_site_editor() then raise exception 'An outsider was authorized.'; end if;
  if exists(select 1 from public.medications) or exists(select 1 from public.appointments) then
    raise exception 'Private records leaked to an outsider.';
  end if;
  if exists(select 1 from public.site_editors) then raise exception 'Editor identities leaked to an outsider.'; end if;
  if not exists(select 1 from public.checklist_items where item_id=(select item_id from verification_context)) then
    raise exception 'An outsider should retain public read access.';
  end if;
  update public.checklist_status set quantity=99 where item_id=(select item_id from verification_context);
  if found then raise exception 'An outsider changed an item.'; end if;
  begin
    insert into public.medications(person,name) values ('baby','Must not save');
    raise exception 'An outsider inserted a private record.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_checklist_item(jsonb_build_object('item_id','outsider-test','target_quantity',1,'name','No','category','No'));
    raise exception 'An outsider edited the catalog through the RPC.';
  exception when insufficient_privilege then null; end;
end;
$check$;
reset role;
select set_config('request.jwt.claim.sub','',true);
set local role anon;
do $check$
begin
  if public.is_site_editor() then raise exception 'Anonymous editor access.'; end if;
  if not exists(select 1 from public.checklist_status where item_id=(select item_id from verification_context) and quantity=4) then
    raise exception 'Public quantities are not readable.';
  end if;
  begin
    perform id from public.medications;
    raise exception 'Anonymous medication read access.';
  exception when insufficient_privilege then null; end;
  begin
    perform id from public.appointments;
    raise exception 'Anonymous calendar read access.';
  exception when insufficient_privilege then null; end;
  begin
    update public.checklist_status set quantity=99 where item_id=(select item_id from verification_context);
    if found then raise exception 'Anonymous write access.'; end if;
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_checklist_item('{}'::jsonb);
    raise exception 'Anonymous RPC execution.';
  exception when insufficient_privilege then null; end;
end;
$check$;
reset role;
rollback;
select 'PASS: both parents can edit; visitors and other accounts cannot write or read private records; rename preserves quantities; all test records rolled back.' as verification;
