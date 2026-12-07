create table public.kdp_series (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  visibility text not null default 'private' check (visibility in ('private','public')),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  subtitle text not null default '' check (char_length(subtitle) <= 200),
  description text not null default '' check (char_length(description) <= 2000),
  default_author text not null default '' check (char_length(default_author) <= 200),
  default_brand text not null default '' check (char_length(default_brand) <= 200),
  logo text check (char_length(logo) <= 699100 and logo ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$'),
  defaults jsonb not null default '{}' check (jsonb_typeof(defaults)='object'),
  updated_at timestamptz not null default now()
);
alter table public.kdp_series enable row level security;
grant select,insert,update on public.kdp_series to authenticated;
create policy series_read on public.kdp_series for select to authenticated
  using (owner_id=(select auth.uid()) or visibility='public');
create policy series_insert on public.kdp_series for insert to authenticated
  with check (owner_id=(select auth.uid()));
create policy series_update on public.kdp_series for update to authenticated
  using (owner_id=(select auth.uid()) or visibility='public')
  with check (owner_id=(select auth.uid()) or visibility='public');

alter table public.kdp_books
  add column series_id uuid references public.kdp_series(id),
  add column editorial_print jsonb not null default '{}' check (jsonb_typeof(editorial_print)='object');
create index kdp_books_series_idx on public.kdp_books(series_id) where series_id is not null;
alter table public.kdp_publications add column metadata_snapshot jsonb check (jsonb_typeof(metadata_snapshot)='object');
create function public.kdp_guard_publication_metadata_snapshot() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.submitted_on is not null and new.metadata_snapshot is distinct from old.metadata_snapshot then
    raise exception 'publication_metadata_snapshot_immutable' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function public.kdp_guard_publication_metadata_snapshot() from public,anon;
create trigger kdp_guard_publication_metadata_snapshot before update on public.kdp_publications
for each row execute function public.kdp_guard_publication_metadata_snapshot();

create function public.kdp_guard_series() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.owner_id <> old.owner_id then raise exception 'series_owner_immutable' using errcode='42501'; end if;
  if new.visibility <> old.visibility and auth.uid() is distinct from old.owner_id then
    raise exception 'series_visibility_owner_only' using errcode='42501';
  end if;
  if new.visibility='private' and old.visibility <> 'private' and exists(
    select 1 from public.kdp_books b where b.series_id=old.id
      and (b.visibility='public' or b.created_by is distinct from old.owner_id)
  ) then raise exception 'series_contains_shared_books' using errcode='23514'; end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
revoke all on function public.kdp_guard_series() from public,anon,authenticated;
create trigger kdp_guard_series before update on public.kdp_series for each row execute function public.kdp_guard_series();

create function public.kdp_guard_book_series() returns trigger
language plpgsql security invoker set search_path='' as $$
declare s public.kdp_series%rowtype;
begin
  if new.series_id is null then return new; end if;
  select * into s from public.kdp_series where id=new.series_id for share;
  if not found or (s.visibility='private' and
    (new.visibility='public' or new.created_by is distinct from s.owner_id)) then
    raise exception 'series_visibility_mismatch' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function public.kdp_guard_book_series() from public,anon;
create trigger kdp_guard_book_series before insert or update of series_id, visibility, created_by on public.kdp_books
for each row execute function public.kdp_guard_book_series();

create function public.kdp_keep_editorial_symbol() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if exists(select from public.kdp_books b where b.id=old.book_id and b.editorial_print->>'symbol'=old.id::text) then
    if tg_op='DELETE' then raise exception 'editorial_symbol_in_use' using errcode='23514'; end if;
    if new.prompt='editorial-image-v1:garbage' then new.prompt:=old.prompt; end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.kdp_keep_editorial_symbol() from public,anon;
create trigger kdp_keep_editorial_symbol before update of prompt or delete on public.kdp_assets
for each row execute function public.kdp_keep_editorial_symbol();

create function public.kdp_save_editorial_details(p_book_id uuid, p_expected_updated_at timestamptz,
  p_expected_metadata_revision integer, p_title text, p_subtitle text, p_author text, p_language text,
  p_series_id uuid, p_fields jsonb, p_print jsonb, p_visibility text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare b public.kdp_books%rowtype; m public.kdp_publishing_metadata%rowtype;
  previous jsonb; doc jsonb; revision_out integer; updated_out timestamptz;
  keys constant text[] := array['series','volume','contributors','brand','edition','publicationYear','isbnMode','isbn','imprint'];
  changed text[]; selected_symbol uuid;
begin
  if p_language is null or p_language !~ '^[a-z]{2}(-[A-Z]{2})?$' or p_visibility not in ('private','public')
    or jsonb_typeof(p_fields) is distinct from 'object' or p_fields - keys <> '{}'::jsonb
    or jsonb_typeof(p_print) is distinct from 'object' or octet_length(p_print::text)>24000
    or p_print - array['hidden','copyright','dedication','symbol','recto','chaptersOnNewPage'] <> '{}'::jsonb
    or exists(select from jsonb_each(p_fields) f where jsonb_typeof(f.value)<>'string' or length(f.value#>>'{}')>200)
  then raise exception 'editorial_details_invalid' using errcode='22023'; end if;
  if nullif(p_print->>'symbol','') is not null then
    selected_symbol := (p_print->>'symbol')::uuid;
    if not exists(select from public.kdp_assets x where x.book_id=p_book_id and x.id=selected_symbol
      and x.asset_type='image' and x.status in ('uploaded','approved') and x.file_path is not null
      and x.prompt is distinct from 'editorial-image-v1:garbage') then
      raise exception 'editorial_symbol_invalid' using errcode='22023';
    end if;
  end if;

  perform public.kdp_update_book_identity(p_book_id,p_expected_updated_at,p_expected_metadata_revision,p_title,p_subtitle,p_author);
  select * into strict b from public.kdp_books where id=p_book_id;
  select * into m from public.kdp_publishing_metadata where book_id=p_book_id for update;
  previous := coalesce(m.document,jsonb_build_object('values',jsonb_build_object('marketplace','Amazon.it'),'approved','[]'::jsonb));
  p_fields := p_fields || jsonb_build_object('title',p_title,'subtitle',coalesce(p_subtitle,''),'author',p_author,
    'language',case p_language when 'it' then 'Italiano' when 'en' then 'Inglese' else p_language end);
  if p_series_id is not null then p_fields := p_fields || jsonb_build_object('series',''); end if;
  select coalesce(array_agg(f.key),'{}') into changed from jsonb_each_text(p_fields) f
    where coalesce(previous->'values'->>f.key,'') is distinct from f.value;
  if b.series_id is distinct from p_series_id then changed:=array_append(changed,'series'); end if;
  doc := jsonb_build_object('values', (previous->'values') || p_fields,
    'approved',coalesce((select jsonb_agg(a.value) from jsonb_array_elements_text(previous->'approved') a where not(a.value=any(changed))), '[]'::jsonb));
  revision_out := coalesce(m.revision,0);
  if doc is distinct from previous then
    if m.revision is null then
      insert into public.kdp_publishing_metadata(book_id,document) values(p_book_id,doc) returning revision into revision_out;
    else
      update public.kdp_publishing_metadata set document=doc,revision=m.revision+1
      where book_id=p_book_id returning revision into revision_out;
    end if;
  end if;
  updated_out := b.updated_at;
  if b.series_id is distinct from p_series_id or b.language is distinct from p_language or b.editorial_print is distinct from p_print
    or b.visibility is distinct from p_visibility then
    update public.kdp_books set series_id=p_series_id,language=p_language,editorial_print=p_print,visibility=p_visibility,
      updated_by_user_id=auth.uid(),updated_by_email=auth.jwt()->>'email'
    where id=p_book_id returning updated_at into updated_out;
  end if;
  if coalesce(b.editorial_print->>'symbol','') is distinct from coalesce(p_print->>'symbol','') then
    update public.kdp_assets a set prompt='editorial-image-v1:garbage'
      where a.book_id=p_book_id and a.id::text=b.editorial_print->>'symbol' and a.prompt='editorial-image-v1:active'
      and not exists(select from public.kdp_section_blocks where asset_id=a.id);
  end if;
  return jsonb_build_object('updated_at',updated_out,'metadata_revision',revision_out);
end $$;
revoke all on function public.kdp_save_editorial_details(uuid,timestamptz,integer,text,text,text,text,uuid,jsonb,jsonb,text) from public,anon;
grant execute on function public.kdp_save_editorial_details(uuid,timestamptz,integer,text,text,text,text,uuid,jsonb,jsonb,text) to authenticated;

create function public.kdp_create_series_book(p_series_id uuid,p_title text,p_author text,p_visibility text,p_volume text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare s public.kdp_series%rowtype; result uuid; config public.kdp_book_settings%rowtype;
begin
  if auth.uid() is null or char_length(btrim(coalesce(p_title,''))) not between 1 and 200
    or length(coalesce(p_author,''))>200 or p_visibility not in ('private','public') or p_volume is null
    or (p_volume<>'' and p_volume !~ '^[1-9][0-9]{0,5}$') then raise exception 'series_book_invalid' using errcode='22023'; end if;
  select * into s from public.kdp_series where id=p_series_id for share;
  if not found then raise exception 'series_access_denied' using errcode='42501'; end if;
  insert into public.kdp_books(title,author_name,language,series_id,book_type,visibility,created_by,created_by_user_id,created_by_email,updated_by_user_id,updated_by_email)
    values(btrim(p_title),coalesce(nullif(btrim(p_author),''),nullif(s.default_author,'')),coalesce(s.defaults->>'language','it'),
      s.id,'generic_kdp_book',p_visibility,auth.uid(),auth.uid(),auth.jwt()->>'email',auth.uid(),auth.jwt()->>'email') returning id into result;
  insert into public.kdp_book_settings(book_id) values(result) returning * into config;
  config := jsonb_populate_record(config,s.defaults);
  update public.kdp_book_settings set trim_size=config.trim_size,interior_type=config.interior_type,paper_type=config.paper_type,
    body_font=config.body_font,heading_font=config.heading_font,body_font_size=config.body_font_size,line_height=config.line_height,
    margin_inner=config.margin_inner,margin_outer=config.margin_outer,margin_top=config.margin_top,margin_bottom=config.margin_bottom,
    page_numbering=config.page_numbering,header_enabled=config.header_enabled,footer_enabled=config.footer_enabled,print_options=config.print_options
    where book_id=result;
  insert into public.kdp_publishing_metadata(book_id,document)
    values(result,jsonb_build_object('values',jsonb_build_object('volume',p_volume,'brand',s.default_brand,'marketplace','Amazon.it'),'approved','[]'::jsonb));
  insert into public.kdp_import_runs(book_id,import_token,draft_hash,import_kind,created_by_user_id)
    values(result,gen_random_uuid(),md5(result::text),'editorial_draft_v1',auth.uid());
  return result;
end $$;
revoke all on function public.kdp_create_series_book(uuid,text,text,text,text) from public,anon;
grant execute on function public.kdp_create_series_book(uuid,text,text,text,text) to authenticated;

alter function public.kdp_print_snapshot(uuid) rename to kdp_print_snapshot_content;
create function public.kdp_print_snapshot(p_book_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select content.snapshot || jsonb_build_object(
    'editorial',jsonb_build_object('fields',coalesce((select jsonb_object_agg(f.key,f.value)
      from jsonb_each(coalesce(m.document->'values','{}'::jsonb)) f
      where f.key in ('series','volume','brand','contributors','edition','publicationYear','publicationDate','isbn','isbnMode','imprint')),'{}'::jsonb),
      'seriesName',s.name,'seriesLogo',s.logo,
      'approvedBlurb',case when m.document->'approved' ? 'blurb' then m.document->'values'->>'blurb' end),
    'assets',(content.snapshot->'assets') || coalesce((
      select jsonb_agg(x) from public.kdp_assets x where x.book_id=b.id and x.id::text=b.editorial_print->>'symbol'
        and not exists(select from jsonb_array_elements(content.snapshot->'assets') y where y->>'id'=x.id::text)
    ),'[]'::jsonb))
  from public.kdp_books b
  cross join lateral (select public.kdp_print_snapshot_content(p_book_id) as snapshot) content
  left join public.kdp_publishing_metadata m on m.book_id=b.id
  left join public.kdp_series s on s.id=b.series_id
  where b.id=p_book_id and content.snapshot is not null;
$$;
revoke all on function public.kdp_print_snapshot(uuid) from public,anon;
grant execute on function public.kdp_print_snapshot(uuid) to authenticated;
