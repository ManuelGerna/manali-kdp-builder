create table public.kdp_publishing_metadata (
  book_id uuid primary key references public.kdp_books(id) on delete cascade,
  revision integer not null default 1 check (revision > 0),
  document jsonb not null check (jsonb_typeof(document) = 'object' and octet_length(document::text) <= 32768),
  updated_at timestamptz not null default now()
);

create table public.kdp_publishing_versions (
  book_id uuid not null references public.kdp_books(id) on delete cascade,
  revision integer not null,
  document jsonb not null,
  created_at timestamptz not null,
  primary key (book_id, revision)
);

create schema if not exists kdp_publishing_private;
revoke all on schema kdp_publishing_private from public;

-- Only the metadata head can create its immutable history, in the same transaction.
create function kdp_publishing_private.capture_metadata_version()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.book_id <> old.book_id or new.revision <> old.revision + 1) then
    raise exception 'metadata_revision_conflict';
  elsif tg_op = 'INSERT' and new.revision <> 1 then
    raise exception 'metadata_revision_conflict';
  end if;
  new.updated_at := now();
  insert into public.kdp_publishing_versions values (new.book_id, new.revision, new.document, new.updated_at);
  return new;
end
$$;
revoke all on function kdp_publishing_private.capture_metadata_version() from public;
create trigger kdp_publishing_metadata_version before insert or update on public.kdp_publishing_metadata
for each row execute function kdp_publishing_private.capture_metadata_version();

alter table public.kdp_exports add constraint kdp_exports_book_and_id unique (book_id, id);
create table public.kdp_publications (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.kdp_books(id) on delete cascade,
  revision integer not null default 1 check (revision > 0),
  metadata_revision integer,
  print_edition_id uuid,
  format text not null default 'paperback' check (format in ('paperback', 'hardcover', 'ebook')),
  marketplace text not null,
  edition_label text not null default '',
  isbn text not null default '',
  asin text not null default '' check (asin = '' or asin ~ '^[A-Z0-9]{10}$'),
  list_price numeric(10,2) check (list_price > 0),
  currency text not null check (currency in ('EUR', 'GBP', 'USD')),
  submitted_on date,
  published_on date,
  amazon_url text not null default '',
  status text not null default 'preparing' check (status in ('preparing','ready','submitted','review','published','correction','withdrawn')),
  checklist jsonb not null default '{}' check (jsonb_typeof(checklist) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (book_id, metadata_revision) references public.kdp_publishing_versions(book_id, revision),
  foreign key (book_id, print_edition_id) references public.kdp_exports(book_id, id),
  check (published_on is null or submitted_on is null or published_on >= submitted_on)
);
create index kdp_publications_book_date_idx on public.kdp_publications(book_id, updated_at desc);

create function kdp_publishing_private.guard_publication_update()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.book_id <> old.book_id or new.revision <> old.revision + 1 then raise exception 'publication_revision_conflict'; end if;
    if old.submitted_on is not null and old.metadata_revision is not null and (
        new.submitted_on is null or new.metadata_revision is distinct from old.metadata_revision
        or new.print_edition_id is distinct from old.print_edition_id or new.format <> old.format
        or new.marketplace <> old.marketplace or new.currency <> old.currency or new.edition_label <> old.edition_label
        or new.list_price is distinct from old.list_price or new.checklist <> old.checklist) then
      raise exception 'published_version_immutable';
    end if;
  elsif new.revision <> 1 then raise exception 'publication_revision_conflict';
  end if;
  if new.print_edition_id is not null and not exists (
    select 1 from public.kdp_exports e where e.book_id = new.book_id and e.id = new.print_edition_id and e.export_type = 'print_edition'
  ) then raise exception 'invalid_print_edition'; end if;
  new.updated_at := now();
  return new;
end
$$;
revoke all on function kdp_publishing_private.guard_publication_update() from public;
create trigger kdp_publication_revision before insert or update on public.kdp_publications
for each row execute function kdp_publishing_private.guard_publication_update();

create table public.kdp_ai_runs (
  id uuid primary key default gen_random_uuid(),
  book_id uuid references public.kdp_books(id) on delete set null,
  user_id uuid not null,
  kind text not null check (kind in ('analysis','connection')),
  status text not null default 'running' check (status in ('running','complete','failed')),
  cache_key text not null,
  manuscript_key text,
  market_key text,
  content_hash text,
  context jsonb not null default '{}',
  manuscript jsonb,
  market jsonb,
  result jsonb,
  calls jsonb not null default '[]',
  error_code text,
  reserved_micros bigint not null check (reserved_micros >= 0),
  spent_micros bigint check (spent_micros >= 0),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  lease_until timestamptz not null default (now() + interval '10 minutes')
);
create index kdp_ai_runs_book_started_idx on public.kdp_ai_runs(book_id, started_at desc);
create index kdp_ai_runs_month_idx on public.kdp_ai_runs(started_at);
create index kdp_ai_runs_lookup_idx on public.kdp_ai_runs(book_id, cache_key, started_at desc) where status = 'complete';
create index kdp_ai_runs_manuscript_idx on public.kdp_ai_runs(book_id, manuscript_key, started_at desc) where manuscript is not null;
create index kdp_ai_runs_market_idx on public.kdp_ai_runs(book_id, market_key, started_at desc) where market is not null;

alter table public.kdp_publishing_metadata enable row level security;
alter table public.kdp_publishing_versions enable row level security;
alter table public.kdp_publications enable row level security;
alter table public.kdp_ai_runs enable row level security;

revoke all on public.kdp_publishing_metadata, public.kdp_publishing_versions, public.kdp_publications, public.kdp_ai_runs from public, anon, authenticated;
grant select, insert, update on public.kdp_publishing_metadata, public.kdp_publications to authenticated;
grant select on public.kdp_publishing_versions, public.kdp_ai_runs to authenticated;
grant select, insert, update on public.kdp_ai_runs to service_role;
grant select on public.kdp_books to service_role;

create policy publishing_metadata_visible on public.kdp_publishing_metadata for all to authenticated
  using (public.kdp_book_is_visible_to_authenticated(book_id)) with check (public.kdp_book_is_visible_to_authenticated(book_id));
create policy publishing_version_visible on public.kdp_publishing_versions for select to authenticated
  using (public.kdp_book_is_visible_to_authenticated(book_id));
create policy publications_visible on public.kdp_publications for all to authenticated
  using (public.kdp_book_is_visible_to_authenticated(book_id)) with check (public.kdp_book_is_visible_to_authenticated(book_id));
create policy publishing_ai_visible on public.kdp_ai_runs for select to authenticated
  using (public.kdp_book_is_visible_to_authenticated(book_id) or (kind = 'connection' and user_id = (select auth.uid())));

-- Invoker functions are callable only with the server's service role.
-- The lock serializes admission across requests and replicas.
create function public.kdp_ai_reserve(p_actor uuid, p_book uuid, p_kind text, p_key text,
  p_reserved bigint, p_budget bigint, p_context jsonb)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
  v_month timestamptz := date_trunc('month', now() at time zone 'Europe/Rome') at time zone 'Europe/Rome';
  v_spent bigint;
begin
  if p_actor is null or p_kind not in ('analysis','connection') or (p_book is null) <> (p_kind = 'connection')
    or p_reserved is null or p_reserved <= 0 or p_budget is null or p_budget <= 0 then
    raise exception 'invalid_reservation';
  end if;
  if p_book is not null and not exists (select 1 from public.kdp_books b
    where b.id = p_book and (b.created_by = p_actor or b.visibility = 'public')
      and b.archived_at is null and b.status <> 'archived') then
    raise exception 'book_not_available';
  end if;
  perform pg_advisory_xact_lock(780321903);
  if exists (select 1 from public.kdp_ai_runs r where r.status = 'running' and r.lease_until > now()
    and (r.book_id = p_book or (p_book is null and r.kind = 'connection' and r.user_id = p_actor))) then
    raise exception 'analysis_running';
  end if;
  if p_context->>'operation' = 'full' and exists (
    select 1 from public.kdp_ai_runs r where r.book_id = p_book and r.cache_key = p_key and r.status = 'complete'
      and (r.started_at > now() - interval '1 day'
        or (r.started_at > now() - interval '7 days' and r.market->'covered' = 'true'::jsonb))
  ) then raise exception 'analysis_cached'; end if;
  select coalesce(sum(coalesce(r.spent_micros, r.reserved_micros)), 0) into v_spent from public.kdp_ai_runs r
    where r.started_at >= v_month or (r.status = 'running' and r.lease_until > now());
  if v_spent + p_reserved > p_budget then raise exception 'monthly_budget'; end if;
  insert into public.kdp_ai_runs(book_id, user_id, kind, cache_key, reserved_micros, context)
    values (p_book, p_actor, p_kind, p_key, p_reserved, p_context) returning id into v_id;
  return v_id;
end
$$;
revoke all on function public.kdp_ai_reserve(uuid,uuid,text,text,bigint,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.kdp_ai_reserve(uuid,uuid,text,text,bigint,bigint,jsonb) to service_role;

create function public.kdp_ai_month()
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object('spent', coalesce(sum(spent_micros), 0),
    'reserved', coalesce(sum(reserved_micros) filter (where spent_micros is null), 0),
    'analyses', count(*) filter (where kind = 'analysis' and status = 'complete'))
  from public.kdp_ai_runs
  where started_at >= date_trunc('month', now() at time zone 'Europe/Rome') at time zone 'Europe/Rome';
$$;
revoke all on function public.kdp_ai_month() from public, anon, authenticated;
grant execute on function public.kdp_ai_month() to service_role;
