-- Incremental, read-only administrative account inspection. Apply after commercial.sql.
begin;
create index if not exists credit_operations_user_history on public.credit_operations(user_id,created_at desc,id desc);
create index if not exists credit_ledger_user_history on public.credit_ledger(user_id,created_at desc,id desc);

create or replace function public.admin_recorded_credit_balance(p_user uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 with balance as (select coalesce(sum(remaining),0) as remaining from public.credit_batches where user_id=p_user and expires_at>now()),
 held as (select coalesce(sum(a.amount),0) as amount from public.credit_allocations a
 join public.credit_operations o on o.id=a.operation_id join public.credit_batches b on b.id=a.batch_id
 where o.user_id=p_user and o.status='held' and o.expires_at>now() and b.expires_at>now())
 select jsonb_build_object('available',greatest(0,balance.remaining-held.amount),'reserved',held.amount) from balance,held
$$;

create or replace function public.commercial_admin_accounts(p_actor uuid,p_after uuid default null,p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.commercial_admins where user_id=p_actor) then raise exception 'ADMIN_REQUIRED'; end if;
 if p_limit is null or p_limit<1 or p_limit>50 then raise exception 'INVALID_PAGE'; end if;
 return (with candidates as (select user_id,plan,status,period_end,created_at from public.commercial_accounts where p_after is null or user_id>p_after order by user_id limit p_limit+1),
 page as (select * from candidates order by user_id limit p_limit)
 select jsonb_build_object('testMode',true,'accounts',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('balances',public.admin_recorded_credit_balance(p.user_id),'effectivePlan',case when p.plan<>'free' and (p.period_end is null or p.period_end<=now()) then 'free' else p.plan end) order by p.user_id) from page p),'[]'::jsonb),
 'nextCursor',case when (select count(*) from candidates)>p_limit then (select user_id from page order by user_id desc limit 1) else null end));
end;$$;

create or replace function public.commercial_admin_account_detail(p_actor uuid,p_user uuid,p_page integer default 0,p_limit integer default 20) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare account public.commercial_accounts;
begin
 if not exists(select 1 from public.commercial_admins where user_id=p_actor) then raise exception 'ADMIN_REQUIRED'; end if;
 if p_page is null or p_page<0 or p_page>10000 or p_limit is null or p_limit<1 or p_limit>50 then raise exception 'INVALID_PAGE'; end if;
 select * into account from public.commercial_accounts where user_id=p_user;
 if not found then raise exception 'ACCOUNT_NOT_FOUND'; end if;
 return jsonb_build_object('testMode',true,
 'account',jsonb_build_object('user_id',account.user_id,'plan',account.plan,'status',account.status,'period_end',account.period_end,'created_at',account.created_at,'effectivePlan',case when account.plan<>'free' and (account.period_end is null or account.period_end<=now()) then 'free' else account.plan end),
 'balances',public.admin_recorded_credit_balance(p_user),
 'operations',jsonb_build_object('page',p_page,'hasMore',exists(select 1 from public.credit_operations where user_id=p_user order by created_at desc,id desc offset (p_page+1)*p_limit limit 1),
 'items',coalesce((select jsonb_agg(to_jsonb(o) order by o.created_at desc,o.id desc) from(select id,kind,amount,status,created_at,expires_at from public.credit_operations where user_id=p_user order by created_at desc,id desc limit p_limit offset p_page*p_limit)o),'[]'::jsonb)),
 'ledger',coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc,l.id desc) from(select id,amount,reason,created_at,operation_id from public.credit_ledger where user_id=p_user order by created_at desc,id desc limit 50)l),'[]'::jsonb),
 'orders',coalesce((select jsonb_agg(to_jsonb(o) order by o.created_at desc,o.id desc) from(select id,product,amount,status,created_at from public.commercial_orders where user_id=p_user order by created_at desc,id desc limit 20)o),'[]'::jsonb));
end;$$;

revoke all on function public.admin_recorded_credit_balance(uuid),public.commercial_admin_accounts(uuid,uuid,integer),public.commercial_admin_account_detail(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.commercial_admin_accounts(uuid,uuid,integer),public.commercial_admin_account_detail(uuid,uuid,integer,integer) to service_role;
commit;
