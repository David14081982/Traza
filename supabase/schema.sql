-- Run once in your own Supabase SQL editor. No database is provisioned automatically.
begin;

create table public.projects (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 2097152),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_owner_idx on public.projects(owner_id);
alter table public.projects enable row level security;
create policy projects_read on public.projects for select to authenticated using (owner_id = (select auth.uid()));
create policy projects_insert on public.projects for insert to authenticated with check (owner_id = (select auth.uid()));
create policy projects_update on public.projects for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy projects_delete on public.projects for delete to authenticated using (owner_id = (select auth.uid()));

create table public.project_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  revision integer not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (project_id, revision)
);
alter table public.project_versions enable row level security;
create policy versions_read on public.project_versions for select to authenticated using (
  exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))
);
-- Only the trigger can insert immutable versions. Direct browser writes are revoked.
create function public.snapshot_project() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' then
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
    new.revision := old.revision + 1;
  else
    new.revision := 1;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create function public.record_project_version() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.project_versions(project_id, revision, payload) values (new.id, new.revision, new.payload);
  return new;
end;
$$;
create trigger project_before_save before insert or update on public.projects for each row execute function public.snapshot_project();
create trigger project_after_save after insert or update on public.projects for each row execute function public.record_project_version();
revoke all on function public.snapshot_project(), public.record_project_version() from public;

-- Atomic save with optimistic concurrency; RLS still applies (SECURITY INVOKER).
create function public.save_project(p_id uuid, p_name text, p_payload jsonb, p_expected_revision integer default null)
returns public.projects language plpgsql security invoker set search_path = '' as $$
declare current_project public.projects; saved public.projects;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into current_project from public.projects where id = p_id for update;
  if found then
    if p_expected_revision is null or p_expected_revision <> current_project.revision then
      raise exception 'Conflict: load the current cloud version before overwriting' using errcode = '40001';
    end if;
    update public.projects set name = p_name, payload = p_payload where id = p_id returning * into saved;
  else
    if p_expected_revision is not null then raise exception 'Project no longer exists'; end if;
    insert into public.projects(id, owner_id, name, payload) values (p_id, auth.uid(), p_name, p_payload) returning * into saved;
  end if;
  return saved;
end;
$$;
revoke all on function public.save_project(uuid, text, jsonb, integer) from public;
grant execute on function public.save_project(uuid, text, jsonb, integer) to authenticated;
revoke all on public.projects, public.project_versions from anon;
grant select, insert, update, delete on public.projects to authenticated;
revoke all on public.project_versions from authenticated;
grant select on public.project_versions to authenticated;

-- Private raster sketches. Object names begin with the authenticated user's UUID.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('sketches', 'sketches', false, 4194304, array['image/png','image/jpeg','image/webp']);
create policy sketch_read on storage.objects for select to authenticated using (bucket_id = 'sketches' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy sketch_insert on storage.objects for insert to authenticated with check (bucket_id = 'sketches' and (storage.foldername(name))[1] = (select auth.uid()::text));
create policy sketch_delete on storage.objects for delete to authenticated using (bucket_id = 'sketches' and (storage.foldername(name))[1] = (select auth.uid()::text));

-- Test-only audit storage: users cannot fabricate billing events or credit balances.
create table public.billing_events (
  id text primary key,
  event_type text not null,
  test_mode boolean not null check (test_mode = true),
  payload jsonb not null,
  received_at timestamptz not null default now()
);
alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;
grant select, insert on public.billing_events to service_role;

commit;
