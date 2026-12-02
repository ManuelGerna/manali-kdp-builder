-- Serialize the identity change with writes to the commercial metadata head.
create function public.kdp_update_book_identity(p_book_id uuid, p_expected_updated_at timestamptz,
  p_expected_metadata_revision integer, p_title text, p_subtitle text, p_author text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare b public.kdp_books%rowtype; m public.kdp_publishing_metadata%rowtype;
  doc jsonb; changed text[] := '{}'; result timestamptz;
begin
  if auth.uid() is null or length(btrim(coalesce(p_title,''))) not between 1 and 200
    or length(btrim(coalesce(p_author,''))) not between 1 and 200
    or length(coalesce(p_subtitle,'')) > 200 then raise exception 'invalid_identity' using errcode='22023'; end if;
  select * into b from public.kdp_books where id=p_book_id for update;
  if not found then raise exception 'identity_access_denied' using errcode='42501'; end if;
  if b.updated_at is distinct from p_expected_updated_at then raise exception 'identity_conflict' using errcode='40001'; end if;
  if b.archived_at is not null or b.status='archived' then raise exception 'identity_archived' using errcode='22023'; end if;
  select * into m from public.kdp_publishing_metadata where book_id=p_book_id for update;
  if coalesce(m.revision,0) is distinct from p_expected_metadata_revision then raise exception 'identity_conflict' using errcode='40001'; end if;
  if b.title is distinct from p_title then changed:=array_append(changed,'title'); end if;
  if coalesce(b.subtitle,'') is distinct from coalesce(p_subtitle,'') then changed:=array_append(changed,'subtitle'); end if;
  if b.author_name is distinct from p_author then changed:=array_append(changed,'author'); end if;
  if cardinality(changed)=0 then return jsonb_build_object('updated_at',b.updated_at,'metadata_revision',coalesce(m.revision,0)); end if;
  if m.revision is not null then
    doc:=m.document;
    if 'title'=any(changed) then doc:=jsonb_set(doc,'{values,title}',to_jsonb(p_title)); end if;
    if 'subtitle'=any(changed) then doc:=jsonb_set(doc,'{values,subtitle}',to_jsonb(coalesce(p_subtitle,''))); end if;
    if 'author'=any(changed) then doc:=jsonb_set(doc,'{values,author}',to_jsonb(p_author)); end if;
    doc:=jsonb_set(doc,'{approved}',coalesce((select jsonb_agg(x.value) from jsonb_array_elements(doc->'approved') x where not (x.value #>> '{}')=any(changed)), '[]'::jsonb));
    update public.kdp_publishing_metadata set document=doc, revision=m.revision+1 where book_id=p_book_id;
  end if;
  update public.kdp_books set title=p_title, subtitle=nullif(p_subtitle,''), author_name=p_author,
    updated_by_user_id=auth.uid(), updated_by_email=auth.jwt()->>'email' where id=p_book_id returning updated_at into result;
  return jsonb_build_object('updated_at',result,'metadata_revision',case when m.revision is null then 0 else m.revision+1 end);
end $$;
revoke all on function public.kdp_update_book_identity(uuid,timestamptz,integer,text,text,text) from public, anon;
grant execute on function public.kdp_update_book_identity(uuid,timestamptz,integer,text,text,text) to authenticated;
