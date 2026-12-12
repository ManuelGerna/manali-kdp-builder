-- Invisible divisions use existing internal-note rows. Existing books need no data changes.
create or replace function public.editorial_image_group_content_v2(g jsonb)
returns jsonb language sql immutable security invoker set search_path='' as $$
  select jsonb_build_object('source',(g->'source')-'blocks',
    'blocks',coalesce((select jsonb_agg(b-array['sort_order','updated_at','updated_by_user_id','updated_by_email'] order by n)
      from jsonb_array_elements(g->'source'->'blocks') with ordinality x(b,n)
      where b->>'block_type'<>'image' and not (b->>'block_type'='internal_note' and
        coalesce(b->>'editor_notes','') in ('editorial-text-boundary-v1','editorial-text-boundary-v1:inline'))),'[]'::jsonb),
    'paragraphs',coalesce((select jsonb_agg(p order by n,pn) from jsonb_array_elements(g->'nodes') with ordinality x(b,n),
      jsonb_array_elements(b->'doc'->'content') with ordinality paragraphs(p,pn)
      where b->>'kind'='text'),'[]'::jsonb));
$$;

alter function public.apply_editorial_section_change_v1(uuid,uuid,integer,uuid[],jsonb)
  rename to apply_editorial_section_change_before_boundaries;

create function public.apply_editorial_section_change_v1(
  p_book_id uuid,p_section_id uuid,p_expected_revision integer,p_expected_order uuid[],p_change jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare edit jsonb:=p_change->'boundary'; kind text:=edit->>'kind'; note text:=edit->>'note';
  marker uuid; anchor uuid; subsection uuid; group_key text; ids uuid[];
  first_row integer; last_row integer; offset_row integer; map jsonb; store jsonb; g record;
  receipt jsonb; source_rows jsonb; projected jsonb; output_group jsonb;
begin
  if p_change->>'operation' is distinct from 'save_text_boundary_v2' then
    return public.apply_editorial_section_change_before_boundaries(p_book_id,p_section_id,p_expected_revision,p_expected_order,p_change);
  end if;
  if coalesce(kind,'') not in ('split','join') or jsonb_typeof(edit->'nodes') is distinct from 'array' then
    raise exception 'editorial_invalid_target' using errcode='22023';
  end if;
  receipt:=public.apply_editorial_section_change_before_boundaries(p_book_id,p_section_id,p_expected_revision,p_expected_order,
    jsonb_set(p_change-'boundary'-'archive','{operation}',to_jsonb(case when p_change->'archive'='true'::jsonb then 'save_text_v2_recover' else 'save_text_v2' end)));
  marker:=(edit->>'id')::uuid;
  anchor:=(edit->>'after')::uuid;
  subsection:=(p_change->>'subsection_id')::uuid;
  group_key:=coalesce(subsection::text,'opening');
  select settings->'editorial_builder_v1',settings->'editorial_text_v2' into map,store
    from public.kdp_sections where id=p_section_id and book_id=p_book_id;
  -- A split on a paragraph boundary can leave the underlying rich text byte-for-byte unchanged.
  store:=coalesce(store,'{"version":2,"groups":{}}'::jsonb);
  if not (store->'groups') ? group_key then
    store:=jsonb_set(store,array['groups',group_key],receipt->'group');
  end if;
  first_row:=coalesce(array_position(p_expected_order,subsection),0);
  select coalesce(min(array_position(p_expected_order,(m->>'heading_block_id')::uuid)),cardinality(p_expected_order)+1)
    into last_row from jsonb_array_elements(map->'subsections') m
    where array_position(p_expected_order,(m->>'heading_block_id')::uuid)>first_row;
  if kind='split' then
    offset_row:=case when anchor is null then 0 else array_position(p_expected_order,anchor) end;
    if marker is null or offset_row is null or offset_row<first_row or offset_row>=last_row or
      coalesce(note,'') not in ('editorial-text-boundary-v1','editorial-text-boundary-v1:inline') then
      raise exception 'editorial_invalid_target' using errcode='22023';
    end if;
    insert into public.kdp_section_blocks(id,book_id,section_id,block_type,sort_order,editor_notes,print_visibility,
      created_by_user_id,created_by_email,updated_by_user_id,updated_by_email)
    values(marker,p_book_id,p_section_id,'internal_note',cardinality(p_expected_order)+1,note,'internal_only',
      auth.uid(),auth.jwt()->>'email',auth.uid(),auth.jwt()->>'email');
    ids:=p_expected_order[:offset_row] || array[marker] || p_expected_order[offset_row+1:];
  else
    if marker is null or array_position(p_expected_order,marker) is null or
      array_position(p_expected_order,marker)<=first_row or array_position(p_expected_order,marker)>=last_row then
      raise exception 'editorial_invalid_target' using errcode='22023';
    end if;
    delete from public.kdp_section_blocks where id=marker and section_id=p_section_id and book_id=p_book_id
      and block_type='internal_note' and editor_notes in ('editorial-text-boundary-v1','editorial-text-boundary-v1:inline');
    if not found then raise exception 'editorial_invalid_target' using errcode='22023'; end if;
    ids:=array_remove(p_expected_order,marker);
  end if;
  update public.kdp_section_blocks b set sort_order=x.n,updated_by_user_id=auth.uid(),updated_by_email=auth.jwt()->>'email'
    from unnest(ids) with ordinality x(id,n) where b.id=x.id and b.book_id=p_book_id and b.section_id=p_section_id
    and b.sort_order<>x.n;
  for g in select * from jsonb_each(store->'groups') loop
    first_row:=coalesce(array_position(ids,nullif(g.key,'opening')::uuid),0);
    select coalesce(min(array_position(ids,(m->>'heading_block_id')::uuid)),cardinality(ids)+1)
      into last_row from jsonb_array_elements(map->'subsections') m where array_position(ids,(m->>'heading_block_id')::uuid)>first_row;
    select coalesce(jsonb_agg(to_jsonb(b) order by sort_order,created_at,id),'[]') into source_rows
      from public.kdp_section_blocks b where section_id=p_section_id and book_id=p_book_id
        and array_position(ids,b.id)>first_row and array_position(ids,b.id)<last_row;
    projected:=jsonb_set(g.value,'{source,blocks}',source_rows);
    if g.key=group_key then
      projected:=jsonb_set(projected,'{nodes}',edit->'nodes');
      if public.editorial_image_group_content_v2(projected) is distinct from public.editorial_image_group_content_v2(g.value) then
        raise exception 'editorial_v2_image_text_changed' using errcode='22023';
      end if;
      output_group:=projected;
    end if;
    store:=jsonb_set(store,array['groups',g.key],projected);
  end loop;
  update public.kdp_sections set settings=jsonb_set(jsonb_set(settings,'{editorial_text_v2}',store),'{editorial_builder_v1,revision}',to_jsonb(p_expected_revision+1)),
    updated_by_user_id=auth.uid(),updated_by_email=auth.jwt()->>'email'
    where id=p_section_id and book_id=p_book_id;
  for g in select * from jsonb_each(store->'groups') loop
    perform public.apply_editorial_section_change_before_boundaries(p_book_id,p_section_id,p_expected_revision+1,ids,
      jsonb_build_object('operation','save_text_v2','subsection_id',g.value->'subsection_id','expected_group',g.value,'group',g.value));
  end loop;
  update public.kdp_books set updated_by_user_id=auth.uid(),updated_by_email=auth.jwt()->>'email' where id=p_book_id;
  return jsonb_build_object('revision',p_expected_revision+1,'updated',1,'group',output_group);
end;
$$;
revoke all on function public.apply_editorial_section_change_v1(uuid,uuid,integer,uuid[],jsonb) from public,anon;
grant execute on function public.apply_editorial_section_change_v1(uuid,uuid,integer,uuid[],jsonb) to authenticated;
