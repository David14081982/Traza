-- Incremental migration AFTER schema.sql. TEST accounting only: no production charges.
begin;
create table public.commercial_accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 plan text not null default 'free' check(plan in ('free','plus','pro','team')),
 status text not null default 'free', subscription_id text, period_end timestamptz,
 monthly_credits integer not null default 0, next_credit_at timestamptz,
 created_at timestamptz not null default now()
);
create table public.commercial_admins (user_id uuid primary key references auth.users(id) on delete cascade);
create table public.commercial_prices (
 product text primary key, name text not null, amount integer not null check(amount between 0 and 100000000),
 interval text check(interval in ('month','year')), credits integer not null check(credits between 0 and 1000000),
 plan text check(plan in ('plus','pro','team')), active boolean not null default true
);
insert into public.commercial_prices(product,name,amount,interval,credits,plan) values
 ('plus_month','Plus mensual',19900,'month',50,'plus'),('plus_year','Plus anual',191040,'year',50,'plus'),
 ('pro_month','Profesional mensual',49900,'month',200,'pro'),('pro_year','Profesional anual',479040,'year',200,'pro'),
 ('team_month','Equipos mensual',129900,'month',1000,'team'),('team_year','Equipos anual',1247040,'year',1000,'team'),
 ('project','Proyecto individual · 90 días',39900,null,30,null),('credits25','25 créditos · 12 meses',9900,null,25,null),
 ('credits100','100 créditos · 12 meses',29900,null,100,null),('credits300','300 créditos · 12 meses',69900,null,300,null);
create table public.commercial_orders (
 id uuid primary key, user_id uuid not null references auth.users(id), product text not null references public.commercial_prices(product),
 amount integer not null, credits integer not null, plan text, interval text, project_id uuid,
 status text not null default 'pending', checkout_id text unique, subscription_id text, created_at timestamptz not null default now()
);
create table public.project_entitlements (
 user_id uuid not null references auth.users(id), project_id uuid not null, expires_at timestamptz not null,
 primary key(user_id,project_id)
);
create table public.credit_batches (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id),
 source text not null unique, kind text not null check(kind in ('promo','plan','purchased','project')),
 initial_amount integer not null check(initial_amount >= 0), remaining integer not null check(remaining >= 0),
 reserved integer not null default 0 check(reserved >= 0 and reserved <= remaining),
 expires_at timestamptz not null, created_at timestamptz not null default now()
);
create index credit_batches_user_expiry on public.credit_batches(user_id,expires_at);
create table public.credit_operations (
 id uuid primary key, user_id uuid not null references auth.users(id), kind text not null check(kind in ('interpret','sketch')),
 request_hash text not null, amount integer not null check(amount > 0),
 status text not null default 'held' check(status in ('held','captured','released')),
 result jsonb, created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '2 minutes'
);
create table public.credit_allocations (
 operation_id uuid not null references public.credit_operations(id), batch_id uuid not null references public.credit_batches(id),
 amount integer not null check(amount > 0), primary key(operation_id,batch_id)
);
create table public.credit_ledger (
 id bigint generated always as identity primary key, user_id uuid not null references auth.users(id),
 batch_id uuid references public.credit_batches(id), operation_id uuid references public.credit_operations(id),
 amount integer not null, reason text not null, created_at timestamptz not null default now()
);
create table public.commercial_audit (
 id bigint generated always as identity primary key, actor_id uuid not null references auth.users(id),
 action text not null, reason text not null check(length(reason) between 5 and 1000), details jsonb not null, created_at timestamptz not null default now()
);

alter table public.commercial_accounts enable row level security;
alter table public.commercial_admins enable row level security;
alter table public.commercial_prices enable row level security;
alter table public.commercial_orders enable row level security;
alter table public.project_entitlements enable row level security;
alter table public.credit_batches enable row level security;
alter table public.credit_operations enable row level security;
alter table public.credit_allocations enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.commercial_audit enable row level security;
create policy own_account on public.commercial_accounts for select to authenticated using(user_id=(select auth.uid()));
create policy active_prices on public.commercial_prices for select to authenticated using(active);
create policy own_orders on public.commercial_orders for select to authenticated using(user_id=(select auth.uid()));
create policy own_entitlements on public.project_entitlements for select to authenticated using(user_id=(select auth.uid()));
create policy own_credit_batches on public.credit_batches for select to authenticated using(user_id=(select auth.uid()));
create policy own_credit_operations on public.credit_operations for select to authenticated using(user_id=(select auth.uid()));
create policy own_credit_ledger on public.credit_ledger for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.commercial_accounts,public.commercial_admins,public.commercial_prices,public.commercial_orders,public.project_entitlements,public.credit_batches,public.credit_operations,public.credit_allocations,public.credit_ledger,public.commercial_audit from anon,authenticated;
grant select on public.commercial_accounts,public.commercial_prices,public.commercial_orders,public.project_entitlements,public.credit_batches,public.credit_operations,public.credit_ledger to authenticated;
grant all on public.commercial_accounts,public.commercial_admins,public.commercial_prices,public.commercial_orders,public.project_entitlements,public.credit_batches,public.credit_operations,public.credit_allocations,public.credit_ledger,public.commercial_audit to service_role;
grant usage,select on sequence public.credit_ledger_id_seq,public.commercial_audit_id_seq to service_role;

create function public.commercial_grant(p_user uuid,p_source text,p_kind text,p_amount integer,p_expires timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare batch uuid;
begin
 insert into public.credit_batches(user_id,source,kind,initial_amount,remaining,expires_at) values(p_user,p_source,p_kind,p_amount,p_amount,p_expires) on conflict(source) do nothing returning id into batch;
 if batch is not null then insert into public.credit_ledger(user_id,batch_id,amount,reason) values(p_user,batch,p_amount,p_source); end if;
end;$$;

create function public.ensure_commercial_account(p_user uuid) returns public.commercial_accounts
language plpgsql security definer set search_path='' as $$
declare account public.commercial_accounts; cycle_end timestamptz; op record; allocation record;
begin
 insert into public.commercial_accounts(user_id) values(p_user) on conflict do nothing;
 select * into account from public.commercial_accounts where user_id=p_user for update;
 perform public.commercial_grant(p_user,'welcome:'||p_user,'promo',30,account.created_at+interval '30 days');
 -- Reservations are released after an interrupted request; credits never stay locked forever.
 for op in select id from public.credit_operations where user_id=p_user and status='held' and expires_at<=now() for update loop
  for allocation in select * from public.credit_allocations where operation_id=op.id loop
   update public.credit_batches set reserved=reserved-allocation.amount where id=allocation.batch_id;
  end loop;
  update public.credit_operations set status='released' where id=op.id;
 end loop;
 if account.period_end is not null and account.period_end<=now() then
  update public.commercial_accounts set plan='free',status='expired',monthly_credits=0,next_credit_at=null where user_id=p_user returning * into account;
 end if;
 -- Annual subscriptions renew their monthly allowance lazily, without accumulating expired months.
 while account.plan<>'free' and account.next_credit_at is not null and account.next_credit_at<=now() and account.next_credit_at<account.period_end loop
  cycle_end:=least(account.next_credit_at+interval '1 month',account.period_end);
  if cycle_end>now() then perform public.commercial_grant(p_user,'renewal:'||account.subscription_id||':'||extract(epoch from account.next_credit_at),'plan',account.monthly_credits,cycle_end); end if;
  account.next_credit_at:=cycle_end;
  update public.commercial_accounts set next_credit_at=account.next_credit_at where user_id=p_user;
 end loop;
 return account;
end;$$;

create function public.commercial_account_snapshot(p_user uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare account public.commercial_accounts;
begin
 account:=public.ensure_commercial_account(p_user);
 return jsonb_build_object('testMode',true,'account',to_jsonb(account),
 'limits',jsonb_build_object('projects',case account.plan when 'free' then 1 when 'plus' then 5 else null end),
 'balances',(select jsonb_build_object('available',coalesce(sum(remaining-reserved) filter(where expires_at>now()),0),'reserved',coalesce(sum(reserved),0)) from public.credit_batches where user_id=p_user),
 'operations',coalesce((select jsonb_agg(to_jsonb(o)-'request_hash'-'result') from (select * from public.credit_operations where user_id=p_user order by created_at desc limit 50)o),'[]'::jsonb),
 'orders',coalesce((select jsonb_agg(to_jsonb(o)) from(select * from public.commercial_orders where user_id=p_user order by created_at desc limit 50)o),'[]'::jsonb),
 'ledger',coalesce((select jsonb_agg(to_jsonb(l)) from(select * from public.credit_ledger where user_id=p_user order by created_at desc limit 100)l),'[]'::jsonb),
 'prices',coalesce((select jsonb_agg(to_jsonb(p)) from public.commercial_prices p where active),'[]'::jsonb));
end;$$;

create function public.reserve_credits(p_user uuid,p_operation uuid,p_kind text,p_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare existing public.credit_operations; needed integer; total integer; batch record; take integer;
begin
 perform public.ensure_commercial_account(p_user);
 if p_kind not in ('interpret','sketch') or p_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid operation'; end if;
 select * into existing from public.credit_operations where id=p_operation;
 if found then
  if existing.user_id<>p_user or existing.kind<>p_kind or existing.request_hash<>p_hash then raise exception 'Operation identity mismatch'; end if;
  return jsonb_build_object('status',existing.status,'result',existing.result,'replayed',true);
 end if;
 needed:=case when p_kind='sketch' then 8 else 2 end;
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

create function public.settle_credits(p_user uuid,p_operation uuid,p_capture boolean,p_result jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare op public.credit_operations; allocation record;
begin
 perform public.ensure_commercial_account(p_user);
 select * into op from public.credit_operations where id=p_operation and user_id=p_user for update;
 if not found then raise exception 'Operation not found'; end if;
 if op.status<>'held' then return jsonb_build_object('status',op.status,'result',op.result); end if;
 if p_capture and p_result is null then raise exception 'Successful result required'; end if;
 for allocation in select * from public.credit_allocations where operation_id=p_operation loop
  update public.credit_batches set reserved=reserved-allocation.amount,remaining=remaining-case when p_capture then allocation.amount else 0 end where id=allocation.batch_id;
  insert into public.credit_ledger(user_id,batch_id,operation_id,amount,reason) values(p_user,allocation.batch_id,p_operation,case when p_capture then -allocation.amount else 0 end,case when p_capture then 'Consumo '||op.kind else 'Reserva liberada: operación fallida' end);
 end loop;
 update public.credit_operations set status=case when p_capture then 'captured' else 'released' end,result=case when p_capture then p_result else null end where id=p_operation returning * into op;
 return jsonb_build_object('status',op.status,'result',op.result);
end;$$;

create function public.create_test_order(p_user uuid,p_id uuid,p_product text,p_project uuid default null) returns public.commercial_orders
language plpgsql security definer set search_path='' as $$
declare price public.commercial_prices; result public.commercial_orders; account public.commercial_accounts;
begin
 account:=public.ensure_commercial_account(p_user);
 select * into result from public.commercial_orders where id=p_id;
 if found then
  if result.user_id<>p_user or result.product<>p_product or result.project_id is distinct from p_project then raise exception 'Operation identity mismatch'; end if;
  return result;
 end if;
 select * into price from public.commercial_prices where product=p_product and active;
 if not found then raise exception 'Product unavailable'; end if;
 if p_product='project' and p_project is null then raise exception 'Project required'; end if;
 if price.plan is not null and account.subscription_id is not null and account.status in ('active','trialing','cancel_at_period_end') then raise exception 'Cancel the current test subscription before opening another'; end if;
 insert into public.commercial_orders(id,user_id,product,amount,credits,plan,interval,project_id) values(p_id,p_user,p_product,price.amount,price.credits,price.plan,price.interval,p_project) returning * into result;
 return result;
end;$$;

create function public.apply_test_billing_event(p_event jsonb,p_context jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare order_row public.commercial_orders; event_id text; event_type text; v_period_end timestamptz; v_period_start timestamptz; inserted text; credits_end timestamptz;
begin
 if p_event->>'livemode' is distinct from 'false' then raise exception 'Live events forbidden'; end if;
 event_id:=p_event->>'id'; event_type:=p_event->>'type';
 if event_id is null or event_type is null then raise exception 'Invalid event'; end if;
 insert into public.billing_events(id,event_type,test_mode,payload) values(event_id,event_type,true,p_event) on conflict do nothing returning id into inserted;
 if inserted is null then return jsonb_build_object('received',true,'duplicate',true); end if;
 if p_context->>'orderId' is null then return jsonb_build_object('received',true,'ignored',true); end if;
 select * into order_row from public.commercial_orders where id=(p_context->>'orderId')::uuid for update;
 if not found then raise exception 'Unknown trusted order'; end if;
 if p_context->>'userId' is distinct from order_row.user_id::text then raise exception 'Order user mismatch'; end if;
 perform public.ensure_commercial_account(order_row.user_id);
 if event_type='checkout.session.completed' then
  if p_context->>'currency' is distinct from 'mxn' or coalesce((p_context->>'amount')::integer,-1)<>order_row.amount then raise exception 'Checkout amount mismatch'; end if;
  if order_row.checkout_id is not null and order_row.checkout_id<>p_context->>'checkoutId' then raise exception 'Checkout identity mismatch'; end if;
  update public.commercial_orders set checkout_id=p_context->>'checkoutId',subscription_id=p_context->>'subscriptionId' where id=order_row.id;
  if order_row.interval is null and p_context->>'paymentStatus'='paid' and order_row.status<>'paid' then
   if order_row.product='project' then
    insert into public.project_entitlements(user_id,project_id,expires_at) values(order_row.user_id,order_row.project_id,now()+interval '90 days') on conflict(user_id,project_id) do update set expires_at=greatest(public.project_entitlements.expires_at,now())+interval '90 days';
   end if;
   perform public.commercial_grant(order_row.user_id,'order:'||order_row.id,case when order_row.product='project' then 'project' else 'purchased' end,order_row.credits,now()+case when order_row.product='project' then interval '90 days' else interval '12 months' end);
   update public.commercial_orders set status='paid' where id=order_row.id;
  end if;
 elsif event_type in ('invoice.paid','invoice.payment_succeeded') then
  if order_row.plan is null or p_context->>'currency' is distinct from 'mxn' or coalesce((p_context->>'amount')::integer,-1)<>order_row.amount then raise exception 'Invoice amount mismatch'; end if;
  v_period_start:=to_timestamp((p_context->>'periodStart')::double precision); v_period_end:=to_timestamp((p_context->>'periodEnd')::double precision);
  if v_period_end is null or v_period_start is null or v_period_end<=v_period_start then raise exception 'Invalid subscription period'; end if;
  if exists(select 1 from public.commercial_accounts where user_id=order_row.user_id and period_end>v_period_end) then return jsonb_build_object('received',true,'ignored',true); end if;
  credits_end:=least(v_period_start+interval '1 month',v_period_end);
  update public.commercial_accounts set plan=order_row.plan,status='active',subscription_id=p_context->>'subscriptionId',period_end=v_period_end,monthly_credits=order_row.credits,next_credit_at=credits_end where user_id=order_row.user_id;
  update public.commercial_orders set status='paid',subscription_id=p_context->>'subscriptionId' where id=order_row.id;
  perform public.commercial_grant(order_row.user_id,'invoice:'||(p_context->>'invoiceId'),'plan',order_row.credits,credits_end);
 elsif event_type in ('customer.subscription.updated','customer.subscription.deleted') then
  update public.commercial_accounts set status=case when event_type='customer.subscription.deleted' then 'cancelled' when p_context->>'cancelAtPeriodEnd'='true' then 'cancel_at_period_end' else coalesce(p_context->>'status',status) end,
   plan=case when event_type='customer.subscription.deleted' then 'free' else plan end,
   monthly_credits=case when event_type='customer.subscription.deleted' then 0 else monthly_credits end
   where user_id=order_row.user_id and subscription_id=p_context->>'subscriptionId';
 end if;
 return jsonb_build_object('received',true,'testMode',true,'fulfillment',true);
end;$$;

create function public.commercial_admin_snapshot(p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.commercial_admins where user_id=p_actor) then raise exception 'ADMIN_REQUIRED'; end if;
 return jsonb_build_object('testMode',true,'prices',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from public.commercial_prices p),'accounts',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from(select * from public.commercial_accounts order by created_at desc limit 200)a),'audit',(select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb) from(select * from public.commercial_audit order by created_at desc limit 100)a));
end;$$;
create function public.update_commercial_price(p_actor uuid,p_product text,p_amount integer,p_active boolean,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare before_row public.commercial_prices;
begin
 if not exists(select 1 from public.commercial_admins where user_id=p_actor) then raise exception 'ADMIN_REQUIRED'; end if;
 if length(trim(p_reason))<5 or length(p_reason)>1000 then raise exception 'A reason is required'; end if;
 select * into before_row from public.commercial_prices where product=p_product for update;
 if not found then raise exception 'Product not found'; end if;
 update public.commercial_prices set amount=p_amount,active=p_active where product=p_product;
 insert into public.commercial_audit(actor_id,action,reason,details) values(p_actor,'price.update',p_reason,jsonb_build_object('before',to_jsonb(before_row),'amount',p_amount,'active',p_active));
end;$$;

-- Enforce project limits in PostgreSQL, not merely in a browser button.
create function public.commercial_project_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare account public.commercial_accounts; maximum integer; existing_count integer;
begin
 if TG_OP='UPDATE' then new.owner_id:=old.owner_id; new.created_at:=old.created_at; end if;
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
create trigger commercial_project_limits before insert or update on public.projects for each row execute function public.commercial_project_guard();

-- Service-key-only mutations. End users cannot mint credits, assign roles or spoof payments.
revoke all on function public.commercial_grant(uuid,text,text,integer,timestamptz),public.ensure_commercial_account(uuid),public.commercial_account_snapshot(uuid),public.reserve_credits(uuid,uuid,text,text),public.settle_credits(uuid,uuid,boolean,jsonb),public.create_test_order(uuid,uuid,text,uuid),public.apply_test_billing_event(jsonb,jsonb),public.commercial_admin_snapshot(uuid),public.update_commercial_price(uuid,text,integer,boolean,text),public.commercial_project_guard() from public,anon,authenticated;
grant execute on function public.commercial_account_snapshot(uuid),public.reserve_credits(uuid,uuid,text,text),public.settle_credits(uuid,uuid,boolean,jsonb),public.create_test_order(uuid,uuid,text,uuid),public.apply_test_billing_event(jsonb,jsonb),public.commercial_admin_snapshot(uuid),public.update_commercial_price(uuid,text,integer,boolean,text) to service_role;
commit;
