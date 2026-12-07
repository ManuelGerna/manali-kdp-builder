-- Run against an isolated restored database with two fixture accounts.
begin;
do $$
declare
  users uuid[]; public_series uuid; private_series uuid; draft uuid; version jsonb; book public.kdp_books%rowtype;
  doc jsonb; original_settings text;
begin
  select array_agg(u.id order by u.id) into users from (select id from auth.users order by id limit 2) u;
  if cardinality(users) is distinct from 2 then raise exception 'Two technical accounts are required'; end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', jsonb_build_object('sub',users[1],'role','authenticated')::text,true);
  insert into public.kdp_series(owner_id,visibility,name,default_author,default_brand,defaults)
    values(users[1],'public','Collana prova migrazione','Autore prova','Marchio prova',
      '{"trim_size":"6x9","interior_type":"standard_color","print_options":{"preset":"ornamental","ornaments":true,"tocLevel":2}}')
    returning id into public_series;
  insert into public.kdp_series(owner_id,name,default_author)
    values(users[1],'Collana privata di prova','Autore prova') returning id into private_series;
  draft := public.kdp_create_series_book(public_series,'Volume prova','','public','2');
  select * into strict book from public.kdp_books where id=draft;
  if book.author_name <> 'Autore prova' or book.series_id is distinct from public_series then raise exception 'Series defaults not applied'; end if;
  select interior_type into original_settings from public.kdp_book_settings where book_id=draft;
  if original_settings <> 'standard_color' then raise exception 'Printing defaults not applied'; end if;
  update public.kdp_series set defaults='{"interior_type":"black_and_white"}' where id=public_series;
  if (select interior_type from public.kdp_book_settings where book_id=draft) <> original_settings then
    raise exception 'Series defaults changed a previously created volume';
  end if;
  begin
    update public.kdp_books set series_id=private_series where id=draft;
    raise exception 'Public book accepted a private series';
  exception when insufficient_privilege then null;
  end;
  version := public.kdp_save_editorial_details(draft,book.updated_at,1,'Titolo modificato','','Autore prova','it',
    public_series,'{"volume":"3","publicationYear":"2026","imprint":"Imprint di prova"}',
    '{"dedication":"Dedica di prova","recto":true}', 'public');
  select document into strict doc from public.kdp_publishing_metadata where book_id=draft;
  if doc->'values'->>'volume'<>'3' or doc->'values'->>'title'<>'Titolo modificato' then raise exception 'Identity lost'; end if;
  if public.kdp_print_snapshot(draft)->'editorial'->>'seriesName' is distinct from 'Collana prova migrazione' then
    raise exception 'Print snapshot did not resolve the series';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',users[2],'role','authenticated')::text,true);
  if exists(select from public.kdp_series where id=private_series) then raise exception 'Private series disclosure'; end if;
  if not exists(select from public.kdp_books where id=draft) then raise exception 'Shared volume inaccessible'; end if;
  begin
    perform public.kdp_save_editorial_details(draft,book.updated_at,1,'Scrittura obsoleta','','Autore prova','it',
      public_series,'{}','{}','public');
    raise exception 'Stale editorial save accepted';
  exception when serialization_failure then null;
  end;
  perform public.kdp_save_editorial_details(draft,(version->>'updated_at')::timestamptz,(version->>'metadata_revision')::integer,
    'Titolo modificato','','Autore prova','it',null,'{"volume":""}','{}','public');
  if (select series_id from public.kdp_books where id=draft) is not null then raise exception 'Disassociation failed'; end if;
end $$;
rollback;
