-- AFTER schema.sql and commercial.sql. Estimated USD budget, separate from TEST credits.
-- No external provider is enabled by this migration. All values are integer micro-USD.
begin;
create table public.ai_daily_budgets (
 day date primary key,
 limit_micros bigint not null check(limit_micros>0),
 reserved_micros bigint not null default 0 check(reserved_micros>=0),
 spent_micros bigint not null default 0 check(spent_micros>=0)
);
create table public.ai_cost_operations (
 id uuid primary key, user_id uuid not null references auth.users(id),
 day date not null references public.ai_daily_budgets(day), request_hash text not null,
 maximum_micros bigint not null check(maximum_micros>0),
 estimated_micros bigint, status text not null default 'held' check(status in ('held','captured','released')),
 estimate_basis text not null default 'reserved maximum',
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '2 minutes'
);
create index ai_cost_operations_day_status on public.ai_cost_operations(day,status);
alter table public.ai_daily_budgets enable row level security;
alter table public.ai_cost_operations enable row level security;
create policy own_ai_cost_operations on public.ai_cost_operations for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.ai_daily_budgets,public.ai_cost_operations from anon,authenticated;
grant select on public.ai_cost_operations to authenticated;
grant all on public.ai_daily_budgets,public.ai_cost_operations to service_role;

create function public.reserve_ai_budget(p_user uuid,p_operation uuid,p_hash text,p_max_micros bigint,p_daily_micros bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'UTC')::date; budget public.ai_daily_budgets; op public.ai_cost_operations; expired record;
begin
 if p_max_micros is null or p_daily_micros is null or p_max_micros<=0 or p_daily_micros<=0 or p_daily_micros>1000000000000 or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid monetary budget'; end if;
 insert into public.ai_daily_budgets(day,limit_micros) values(today,p_daily_micros) on conflict(day) do nothing;
 -- All reservations, across all accounts, serialize on the same UTC-day row.
 select * into budget from public.ai_daily_budgets where day=today for update;
 -- A stricter server configuration applies immediately; raising the limit starts next UTC day.
 if budget.limit_micros>p_daily_micros then update public.ai_daily_budgets set limit_micros=p_daily_micros where day=today returning * into budget; end if;
 for expired in select * from public.ai_cost_operations where day=today and status='held' and expires_at<=now() for update loop
  -- After a crash we cannot prove the provider was not called. Count the reserved ceiling.
  update public.ai_daily_budgets set reserved_micros=reserved_micros-expired.maximum_micros,spent_micros=spent_micros+expired.maximum_micros where day=today;
  update public.ai_cost_operations set status='captured',estimated_micros=maximum_micros,estimate_basis='expired reservation: conservative maximum' where id=expired.id;
 end loop;
 select * into op from public.ai_cost_operations where id=p_operation;
 if found then
  if op.user_id<>p_user or op.request_hash<>p_hash or op.maximum_micros<>p_max_micros then raise exception 'Operation identity mismatch'; end if;
  return jsonb_build_object('status',op.status,'replayed',true,'estimatedMicros',op.estimated_micros);
 end if;
 select * into budget from public.ai_daily_budgets where day=today;
 -- Return a denied result so lowering the limit and expiring old holds still commit.
 if budget.spent_micros+budget.reserved_micros+p_max_micros>budget.limit_micros then return jsonb_build_object('status','exhausted','replayed',false); end if;
 insert into public.ai_cost_operations(id,user_id,day,request_hash,maximum_micros) values(p_operation,p_user,today,p_hash,p_max_micros);
 update public.ai_daily_budgets set reserved_micros=reserved_micros+p_max_micros where day=today;
 return jsonb_build_object('status','held','replayed',false,'maximumMicros',p_max_micros);
end;$$;

create function public.settle_ai_budget(p_user uuid,p_operation uuid,p_estimated_micros bigint,p_basis text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare op public.ai_cost_operations;
begin
 select * into op from public.ai_cost_operations where id=p_operation and user_id=p_user;
 if not found then raise exception 'Operation not found'; end if;
 perform 1 from public.ai_daily_budgets where day=op.day for update;
 select * into op from public.ai_cost_operations where id=p_operation and user_id=p_user for update;
 if op.status<>'held' then return jsonb_build_object('status',op.status,'estimatedMicros',op.estimated_micros); end if;
 if p_estimated_micros is not null and (p_estimated_micros<0 or p_estimated_micros>1000000000000) then raise exception 'Invalid cost estimate'; end if;
 if p_basis is null or length(p_basis)<3 or length(p_basis)>200 then raise exception 'Cost estimate basis required'; end if;
 update public.ai_daily_budgets set reserved_micros=reserved_micros-op.maximum_micros,spent_micros=spent_micros+coalesce(p_estimated_micros,0) where day=op.day;
 update public.ai_cost_operations set status=case when p_estimated_micros is null then 'released' else 'captured' end,estimated_micros=p_estimated_micros,estimate_basis=p_basis where id=p_operation returning * into op;
 return jsonb_build_object('status',op.status,'estimatedMicros',op.estimated_micros);
end;$$;

create function public.ai_budget_snapshot(p_user uuid,p_admin boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if p_admin and not exists(select 1 from public.commercial_admins where user_id=p_user) then raise exception 'ADMIN_REQUIRED'; end if;
 return jsonb_build_object('currency','USD','estimated',true,
 'daily',case when p_admin then (select to_jsonb(b) from public.ai_daily_budgets b where day=(now() at time zone 'UTC')::date) else null end,
 'operations',coalesce((select jsonb_agg(to_jsonb(o)-'request_hash') from(select * from public.ai_cost_operations where p_admin or user_id=p_user order by created_at desc limit 100)o),'[]'::jsonb));
end;$$;
revoke all on function public.reserve_ai_budget(uuid,uuid,text,bigint,bigint),public.settle_ai_budget(uuid,uuid,bigint,text),public.ai_budget_snapshot(uuid,boolean) from public,anon,authenticated;
grant execute on function public.reserve_ai_budget(uuid,uuid,text,bigint,bigint),public.settle_ai_budget(uuid,uuid,bigint,text),public.ai_budget_snapshot(uuid,boolean) to service_role;
commit;
