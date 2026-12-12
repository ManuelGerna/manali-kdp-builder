-- Archive the reviewed document in the same revision-checked transaction as its replacement.
create or replace function public.apply_editorial_section_change_before_images_v2(
  p_book_id uuid, p_section_id uuid, p_expected_revision integer, p_expected_order uuid[], p_change jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s record; m jsonb; ids uuid[]; marker_ids uuid[]; target uuid; key text;
  start_at integer; end_at integer; source_rows jsonb; source jsonb; store jsonb; current_group jsonb;
  expected jsonb; proposed jsonb; node jsonb; previous jsonb; item jsonb;
  node_index integer:=0; row_index integer:=0; anchor text:='start'; run_ids jsonb; source_count integer;
begin
  perform public.editorial_book_access_v1(p_book_id);
  select * into s from public.kdp_sections where id=p_section_id and book_id=p_book_id for update;
  if not found then raise exception 'editorial_access_denied' using errcode='42501'; end if;
  store:=s.settings->'editorial_text_v2';
  if coalesce(p_change->>'operation','') not in ('save_text_v2','save_text_v2_recover') then
    if store is not null and coalesce(store->'groups','{}'::jsonb)<>'{}'::jsonb then
      -- Non-converted groups retain V1 batch editing; structural operations in
      -- a partially converted section are frozen for this local first phase.
      if p_change->>'operation' is distinct from 'update_text_batch' then
        raise exception 'editorial_v2_structure_locked' using errcode='22023';
      end if;
      for item in select value from jsonb_array_elements(p_change->'changes') loop
        if (item->>'block_id'=p_section_id::text and store->'groups' ? 'opening') or exists (
          select 1 from jsonb_each(store->'groups') g, jsonb_array_elements(g.value->'source'->'blocks') b
          where b->>'id'=item->>'block_id') then
          raise exception 'editorial_v2_legacy_write_rejected' using errcode='22023';
        end if;
      end loop;
    end if;
    return public.apply_editorial_section_change_text_v1(p_book_id,p_section_id,p_expected_revision,p_expected_order,p_change);
  end if;
  perform 1 from public.kdp_section_blocks where book_id=p_book_id and section_id=p_section_id order by id for update;
  m:=public.editorial_section_map_v1(p_book_id,p_section_id);
  select coalesce(array_agg(id order by sort_order,created_at,id),'{}'::uuid[]) into ids
    from public.kdp_section_blocks where book_id=p_book_id and section_id=p_section_id;
  if (m->>'revision')::integer is distinct from p_expected_revision or ids is distinct from p_expected_order then
    raise exception 'editorial_conflict' using errcode='40001'; end if;
  if not p_change ? 'subsection_id' or jsonb_typeof(p_change->'subsection_id') not in ('string','null') then
    raise exception 'editorial_invalid_target' using errcode='22023'; end if;
  target:=nullif(p_change->>'subsection_id','')::uuid;
  key:=coalesce(target::text,'opening');
  select coalesce(array_agg((value->>'heading_block_id')::uuid),'{}'::uuid[]) into marker_ids from jsonb_array_elements(m->'subsections');
  if target is not null and not target=any(marker_ids) then raise exception 'editorial_invalid_target' using errcode='22023'; end if;
  start_at:=coalesce(array_position(ids,target),0);
  select coalesce(min(array_position(ids,id)),cardinality(ids)+1) into end_at from unnest(marker_ids) id where array_position(ids,id)>start_at;
  select coalesce(jsonb_agg(to_jsonb(b) order by sort_order,created_at,id),'[]'::jsonb) into source_rows
    from public.kdp_section_blocks b where book_id=p_book_id and section_id=p_section_id
      and array_position(ids,b.id)>start_at and array_position(ids,b.id)<end_at;
  source:=jsonb_build_object('blocks',source_rows);
  if target is null then source:=source || jsonb_build_object('section_body',jsonb_build_object('id',p_section_id,'value',s.body)); end if;
  if target is not null then
    select source || jsonb_build_object('marker_body',jsonb_build_object('id',id,'value',body,'visibility',print_visibility,'layout',layout_preset)) into source
      from public.kdp_section_blocks where id=target and body is not null;
    if source is null then source:=jsonb_build_object('blocks',source_rows); end if;
  end if;
  expected:=p_change->'expected_group'; proposed:=p_change->'group';
  if jsonb_typeof(expected) is distinct from 'object' or expected->'version' is distinct from '2'::jsonb
    or expected->'subsection_id' is distinct from coalesce(to_jsonb(target),'null'::jsonb)
    or expected->'source' is distinct from source or expected-array['version','subsection_id','source','nodes']<>'{}'::jsonb
    or jsonb_typeof(expected->'nodes') is distinct from 'array' or jsonb_typeof(proposed) is distinct from 'object'
    or proposed-'nodes' is distinct from expected-'nodes' or jsonb_typeof(proposed->'nodes') is distinct from 'array'
    or jsonb_array_length(proposed->'nodes')<>jsonb_array_length(expected->'nodes') then
    raise exception 'editorial_v2_source_mismatch' using errcode='22023'; end if;
  if store is not null and (store->'version' is distinct from '2'::jsonb or jsonb_typeof(store->'groups') is distinct from 'object') then
    raise exception 'editorial_v2_invalid_store' using errcode='22023'; end if;
  current_group:=store->'groups'->key;
  if current_group is not null and current_group is distinct from expected then raise exception 'editorial_conflict' using errcode='40001'; end if;
  source_count:=jsonb_array_length(source_rows);
  -- Validate every run, source UUID, image/structural boundary and their order.
  loop
    run_ids:='[]'::jsonb;
    while row_index<source_count and source_rows->row_index->>'block_type' not in ('image','image_prompt','internal_note','page_break','heading') loop
      run_ids:=run_ids || jsonb_build_array(source_rows->row_index->'id'); row_index:=row_index+1;
    end loop;
    previous:=expected->'nodes'->node_index; node:=proposed->'nodes'->node_index;
    if previous-'doc' is distinct from jsonb_build_object('kind','text','id','segment:'||key||':'||anchor,'source_ids',run_ids)
      or node-'doc' is distinct from previous-'doc'
      or not public.editorial_text_v2_doc_valid(previous->'doc') or not public.editorial_text_v2_doc_valid(node->'doc') then
      raise exception 'editorial_v2_invalid_document' using errcode='22023'; end if;
    node_index:=node_index+1;
    exit when row_index=source_count;
    anchor:=source_rows->row_index->>'id'; previous:=expected->'nodes'->node_index; node:=proposed->'nodes'->node_index;
    if previous is distinct from jsonb_build_object('kind','block','id',anchor) or node is distinct from previous then
      raise exception 'editorial_v2_boundary_mismatch' using errcode='22023'; end if;
    node_index:=node_index+1; row_index:=row_index+1;
  end loop;
  if node_index<>jsonb_array_length(proposed->'nodes') then raise exception 'editorial_v2_boundary_mismatch' using errcode='22023'; end if;
  if proposed=expected then return jsonb_build_object('revision',p_expected_revision,'updated',0,'group',proposed); end if;
  store:=coalesce(store,'{"version":2,"groups":{}}'::jsonb);
  store:=jsonb_set(store,array['groups',key],proposed);
  m:=jsonb_set(m,'{revision}',to_jsonb(p_expected_revision+1));
  update public.kdp_sections set settings=jsonb_set(jsonb_set(settings,'{editorial_text_v2}',store),'{editorial_builder_v1}',m) ||
    case when p_change->>'operation'='save_text_v2_recover' then jsonb_build_object('editorial_text_recovery',
      coalesce(settings->'editorial_text_recovery','[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'id',gen_random_uuid(),'saved_at',clock_timestamp(),'group',coalesce(current_group,expected)))) else '{}'::jsonb end,
    updated_by_user_id=auth.uid(),updated_by_email=auth.jwt()->>'email' where id=p_section_id and book_id=p_book_id;
  if not found then raise exception 'editorial_conflict' using errcode='40001'; end if;
  update public.kdp_books set updated_by_user_id=auth.uid(),updated_by_email=auth.jwt()->>'email' where id=p_book_id;
  return jsonb_build_object('revision',p_expected_revision+1,'updated',1,'group',proposed);
end;
$$;
