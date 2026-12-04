-- Apply after schema.sql and commercial.sql. Advanced render costs 15 credits.
-- Existing function privileges are preserved; client roles cannot reserve credits.
begin;
alter table public.credit_operations drop constraint if exists credit_operations_kind_check;
alter table public.credit_operations add constraint credit_operations_kind_check check(kind in ('interpret','sketch','render'));

create or replace function public.image_enhancement_capability() returns jsonb
language sql stable set search_path='' as $$ select jsonb_build_object('version',1,'credits',15,'kind','render') $$;
revoke all on function public.image_enhancement_capability() from public,anon,authenticated;
grant execute on function public.image_enhancement_capability() to service_role;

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

