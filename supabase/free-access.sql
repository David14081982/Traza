-- Free access preserves project RLS, operation idempotency and provider budgets.
begin;
create table if not exists public.traza_access_settings (singleton boolean primary key default true check(singleton), free_access boolean not null default true);
alter table public.traza_access_settings enable row level security;
revoke all on public.traza_access_settings from public,anon,authenticated;
grant select,update on public.traza_access_settings to service_role;
insert into public.traza_access_settings(singleton,free_access) values(true,true) on conflict(singleton) do nothing;
alter table public.credit_operations drop constraint if exists credit_operations_amount_check;
alter table public.credit_operations add constraint credit_operations_amount_check check(amount >= 0);
create or replace function public.commercial_project_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare account public.commercial_accounts; maximum integer; existing_count integer;
begin
 if TG_OP='UPDATE' then new.owner_id:=old.owner_id; new.created_at:=old.created_at; end if;
 if (select free_access from public.traza_access_settings where singleton) then return new; end if;
 account:=public.ensure_commercial_account(new.owner_id);
 if exists(select 1 from public.project_entitlements where user_id=new.owner_id and project_id=new.id and expires_at>now()) then return new; end if;
 if account.plan='free' and exists(select 1 from public.project_entitlements where user_id=new.owner_id and project_id=new.id and expires_at<=now()) then raise exception 'Individual project editing period has expired'; end if;
 maximum:=case account.plan when 'free' then 1 when 'plus' then 5 else 2147483647 end;
 if TG_OP='INSERT' then
  select count(*) into existing_count from public.projects p where p.owner_id=new.owner_id and not exists(select 1 from public.project_entitlements e where e.user_id=new.owner_id and e.project_id=p.id and e.expires_at>now());
 else
  select count(*) into existing_count from public.projects p where p.owner_id=new.owner_id and (p.created_at,p.id)<(new.created_at,new.id) and not exists(select 1 from public.project_entitlements e where e.user_id=new.owner_id and e.project_id=p.id and e.expires_at>now());
 end if;
 if existing_count>=maximum then raise exception 'Plan active project limit exceeded'; end if;
 return new;
end;$$;

create or replace function public.reserve_credits(p_user uuid,p_operation uuid,p_kind text,p_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare existing public.credit_operations; needed integer; total integer; batch record; take integer;
begin
 perform public.ensure_commercial_account(p_user);
 if p_kind not in ('interpret','sketch','render') or p_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid operation'; end if;
 select * into existing from public.credit_operations where id=p_operation;
 if found then
  if existing.user_id<>p_user or existing.kind<>p_kind or existing.request_hash<>p_hash then raise exception 'Operation identity mismatch'; end if;
  return jsonb_build_object('status',existing.status,'result',existing.result,'replayed',true);
 end if;
 if (select free_access from public.traza_access_settings where singleton) then
  insert into public.credit_operations(id,user_id,kind,request_hash,amount) values(p_operation,p_user,p_kind,p_hash,0);
  return jsonb_build_object('status','held','replayed',false);
 end if;
 needed:=case when p_kind='render' then 15 when p_kind='sketch' then 8 else 2 end;
 select coalesce(sum(remaining-reserved),0) into total from public.credit_batches where user_id=p_user and expires_at>now();
 if total<needed then raise exception 'INSUFFICIENT_CREDITS'; end if;
 insert into public.credit_operations(id,user_id,kind,request_hash,amount) values(p_operation,p_user,p_kind,p_hash,needed);
 for batch in select * from public.credit_batches where user_id=p_user and expires_at>now() and remaining>reserved order by expires_at,id for update loop
  take:=least(needed,batch.remaining-batch.reserved);
  insert into public.credit_allocations(operation_id,batch_id,amount) values(p_operation,batch.id,take);
  update public.credit_batches set reserved=reserved+take where id=batch.id;
  needed:=needed-take; exit when needed=0;
 end loop;
 return jsonb_build_object('status','held','replayed',false);
end;$$;


commit;
