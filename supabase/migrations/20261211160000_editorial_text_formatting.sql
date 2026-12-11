-- Validate the extended JSON and preserve saved documents during atomic subsection operations.

create or replace function public.editorial_text_v2_doc_valid(doc jsonb)
returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare p jsonb; n jsonb; a jsonb;
begin
  if jsonb_typeof(doc) is distinct from 'object' or doc->>'type' is distinct from 'doc'
    or jsonb_typeof(doc->'content') is distinct from 'array' or doc-array['type','content']<>'{}'::jsonb then return false; end if;
  for p in select value from jsonb_array_elements(doc->'content') loop
    a:=p->'attrs';
    if jsonb_typeof(p) is distinct from 'object' or p->>'type' is distinct from 'paragraph'
      or p-array['type','attrs','content']<>'{}'::jsonb or jsonb_typeof(a) is distinct from 'object'
      or not a ?& array['sourceId','field','visibility','layout'] or a-array['sourceId','field','visibility','layout','format']<>'{}'::jsonb
      or jsonb_typeof(a->'sourceId') not in ('string','null') or jsonb_typeof(a->'field') not in ('string','null')
      or (a->>'field' is not null and a->>'field' not in ('title','body'))
      or coalesce(a->>'visibility','') not in ('print','internal_only','hidden') or jsonb_typeof(a->'layout') is distinct from 'string'
      or (a ? 'format' and coalesce(a->>'format','') not in ('body','heading','bullet','numbered'))
      or (p ? 'content' and jsonb_typeof(p->'content') is distinct from 'array') then return false; end if;
    for n in select value from jsonb_array_elements(coalesce(p->'content','[]'::jsonb)) loop
      if jsonb_typeof(n) is distinct from 'object' then return false; end if;
      if n->>'type'='text' then
        if jsonb_typeof(n->'text') is distinct from 'string' or length(n->>'text')=0 or n->>'text' ~ E'[\r\n]'
          or n-array['type','text','marks']<>'{}'::jsonb
          or (n ? 'marks' and n->'marks' not in
            ('[{"type":"bold"}]'::jsonb,'[{"type":"italic"}]'::jsonb,
             '[{"type":"bold"},{"type":"italic"}]'::jsonb,'[{"type":"italic"},{"type":"bold"}]'::jsonb)) then return false; end if;
      elsif n->>'type'='hardBreak' then
        if not n ?& array['type','attrs'] or n-array['type','attrs']<>'{}'::jsonb
          or jsonb_typeof(n->'attrs') is distinct from 'object' or not (n->'attrs') ? 'ending'
          or (n->'attrs')-'ending'<>'{}'::jsonb or coalesce(n->'attrs'->>'ending','') not in (E'\n',E'\r',E'\r\n') then return false; end if;
      else return false; end if;
    end loop;
  end loop;
  return true;
end;
$$;

-- Check membership after the core operation has updated the order and semantic map.
create function public.editorial_subsection_document_rows(p_section_id uuid, p_key text)
returns jsonb language sql stable security invoker set search_path='' as $$
  with ordered as (
    select b.id,to_jsonb(b) as row_data,row_number() over(order by b.sort_order,b.created_at,b.id) as pos,
      (select exists(select 1 from jsonb_array_elements(s.settings->'editorial_builder_v1'->'subsections') m
        where m->>'heading_block_id'=b.id::text)) as marker
    from public.kdp_section_blocks b join public.kdp_sections s on s.id=b.section_id where s.id=p_section_id
  ), assigned as (
    select row_data,pos,marker,max(pos) filter(where marker) over(order by pos) as parent
    from ordered
  )
  select coalesce(jsonb_agg(a.row_data order by a.pos),'[]'::jsonb)
    from assigned a left join ordered parent on a.parent=parent.pos
    where not a.marker and coalesce(parent.id::text,'opening')=p_key;
$$;
revoke all on function public.editorial_subsection_document_rows(uuid,text) from public,anon;
grant execute on function public.editorial_subsection_document_rows(uuid,text) to authenticated;

create function public.verify_editorial_subsection_documents()
returns trigger language plpgsql security invoker set search_path='' as $$
declare changed_section uuid:=case when tg_op='DELETE' then old.section_id else new.section_id end; g record;
begin
  -- Image operations have their own transaction and exact source validation.
  if (case when tg_op='DELETE' then old.block_type else new.block_type end) = 'image' then return null; end if;
  for g in select * from jsonb_each(coalesce((select s.settings->'editorial_text_v2'->'groups'
      from public.kdp_sections s where s.id=changed_section),'{}'::jsonb)) loop
    if g.value->'source'->'blocks' is distinct from public.editorial_subsection_document_rows(changed_section,g.key)
       or (g.key<>'opening' and not exists(select 1 from public.kdp_section_blocks b where b.section_id=changed_section and b.id=nullif(g.key,'opening')::uuid)) then
      raise exception 'editorial_v2_structure_locked' using errcode='22023';
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.verify_editorial_subsection_documents() from public,anon;
grant execute on function public.verify_editorial_subsection_documents() to authenticated;
create constraint trigger verify_editorial_subsection_documents
after insert or delete on public.kdp_section_blocks deferrable initially deferred
for each row execute function public.verify_editorial_subsection_documents();

create function public.apply_editorial_subsection_structure(
  p_book_id uuid,p_section_id uuid,p_expected_revision integer,p_expected_order uuid[],p_change jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s record; g record; m jsonb; store jsonb; result jsonb; updated_group jsonb; target uuid;
  op text:=p_change->>'operation';
begin
  perform public.editorial_book_access_v1(p_book_id);
  select * into s from public.kdp_sections where id=p_section_id and book_id=p_book_id for update;
  if not found then raise exception 'editorial_access_denied' using errcode='42501'; end if;
  if op not in ('add_subsection','delete_subsection','reorder','update_text') then
    raise exception 'editorial_invalid_operation' using errcode='22023';
  end if;
  target:=nullif(p_change->>'block_id','')::uuid;
  m:=public.editorial_section_map_v1(p_book_id,p_section_id);
  if op='update_text' and not exists(select 1 from jsonb_array_elements(m->'subsections') x
      where x->>'heading_block_id'=target::text) then
    raise exception 'editorial_invalid_target' using errcode='22023';
  end if;
  result:=public.apply_editorial_section_change_images_v1(p_book_id,p_section_id,p_expected_revision,p_expected_order,p_change);
  store:=s.settings->'editorial_text_v2';
  if store is null then return result; end if;
  if op='delete_subsection' then store:=store #- array['groups',target::text]; end if;
  for g in select * from jsonb_each(store->'groups') loop
    updated_group:=jsonb_set(g.value,'{source,blocks}',public.editorial_subsection_document_rows(p_section_id,g.key));
    if public.editorial_image_group_content_v2(g.value) is distinct from public.editorial_image_group_content_v2(updated_group)
       or (select jsonb_agg(b->'id') from jsonb_array_elements(g.value->'source'->'blocks') b) is distinct from
          (select jsonb_agg(b->'id') from jsonb_array_elements(updated_group->'source'->'blocks') b) then
      raise exception 'editorial_v2_structure_locked' using errcode='22023';
    end if;
    store:=jsonb_set(store,array['groups',g.key],updated_group);
  end loop;
  update public.kdp_sections set settings=jsonb_set(settings,'{editorial_text_v2}',store)
    where id=p_section_id and book_id=p_book_id;
  return result;
end;
$$;
revoke all on function public.apply_editorial_subsection_structure(uuid,uuid,integer,uuid[],jsonb) from public,anon;
grant execute on function public.apply_editorial_subsection_structure(uuid,uuid,integer,uuid[],jsonb) to authenticated;

alter function public.apply_editorial_section_change_v1(uuid,uuid,integer,uuid[],jsonb)
  rename to apply_editorial_section_change_before_formatting;
create function public.apply_editorial_section_change_v1(
  p_book_id uuid,p_section_id uuid,p_expected_revision integer,p_expected_order uuid[],p_change jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if p_change->>'operation'='subsection_structure' then
    return public.apply_editorial_subsection_structure(p_book_id,p_section_id,p_expected_revision,p_expected_order,p_change->'change');
  end if;
  return public.apply_editorial_section_change_before_formatting(p_book_id,p_section_id,p_expected_revision,p_expected_order,p_change);
end;
$$;
revoke all on function public.apply_editorial_section_change_v1(uuid,uuid,integer,uuid[],jsonb) from public,anon;
grant execute on function public.apply_editorial_section_change_v1(uuid,uuid,integer,uuid[],jsonb) to authenticated;

create or replace function public.protect_editorial_text_v2_source()
returns trigger language plpgsql security invoker set search_path='' as $$
declare store jsonb; protected boolean; g record;
begin
  if tg_table_name='kdp_section_blocks' then
    if tg_op='INSERT' then return new;
    elsif tg_op='DELETE' then return old;
    elsif (old.block_type='image' and new.block_type='image') or
      to_jsonb(old)-array['sort_order','updated_at','updated_by_user_id','updated_by_email'] =
      to_jsonb(new)-array['sort_order','updated_at','updated_by_user_id','updated_by_email'] then return new;
    end if;
    select settings->'editorial_text_v2' into store from public.kdp_sections
      where id=case when tg_op='INSERT' then new.section_id else old.section_id end;
    if store is not null then
      select exists(select 1 from jsonb_each(store->'groups') item where item.value->'source'->'marker_body'->>'id'=old.id::text
        or exists(select 1 from jsonb_array_elements(item.value->'source'->'blocks') b where b->>'id'=old.id::text)) into protected;
      if protected and to_jsonb(old)-array['title','updated_at','updated_by_user_id','updated_by_email'] =
          to_jsonb(new)-array['title','updated_at','updated_by_user_id','updated_by_email'] and exists (
          select 1 from public.kdp_sections s, jsonb_array_elements(s.settings->'editorial_builder_v1'->'subsections') m
          where s.id=old.section_id and m->>'heading_block_id'=old.id::text
        ) then return new; end if;
      if protected then raise exception 'editorial_v2_legacy_write_rejected' using errcode='22023'; end if;
    end if;
    if tg_op='DELETE' then return old; end if;
  elsif old.settings ? 'editorial_text_v2' then
    if not new.settings ? 'editorial_text_v2' or
      (old.settings->'editorial_text_v2'->'groups' ? 'opening' and old.body is distinct from new.body) then
      raise exception 'editorial_v2_legacy_write_rejected' using errcode='22023'; end if;
    for g in select * from jsonb_each(old.settings->'editorial_text_v2'->'groups') loop
      -- The core operation has already removed the marker and its rows.
      if g.key<>'opening' and not (new.settings->'editorial_text_v2'->'groups') ? g.key and not exists (
        select 1 from public.kdp_section_blocks where section_id=old.id and id=nullif(g.key,'opening')::uuid
      ) then continue; end if;
      if not (new.settings->'editorial_text_v2'->'groups') ? g.key or
        (g.value->'source' is distinct from new.settings->'editorial_text_v2'->'groups'->g.key->'source' and
          public.editorial_image_group_content_v2(g.value) is distinct from
          public.editorial_image_group_content_v2(new.settings->'editorial_text_v2'->'groups'->g.key)) then
        raise exception 'editorial_v2_legacy_write_rejected' using errcode='22023'; end if;
    end loop;
  end if;
  return new;
end;
$$;
