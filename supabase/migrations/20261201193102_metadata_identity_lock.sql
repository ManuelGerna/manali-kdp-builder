-- Both operations lock the book before the metadata head, including first insert.
create function public.kdp_save_publishing_metadata(p_book_id uuid, p_expected_book_updated_at timestamptz,
  p_expected_revision integer, p_document jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare b public.kdp_books%rowtype; m public.kdp_publishing_metadata%rowtype; result integer;
begin
  if auth.uid() is null or p_expected_revision is null or p_expected_revision < 0 or jsonb_typeof(p_document) is distinct from 'object' then
    raise exception 'metadata_invalid' using errcode='22023'; end if;
  select * into b from public.kdp_books where id=p_book_id for update;
  if not found then raise exception 'metadata_access_denied' using errcode='42501'; end if;
  if b.archived_at is not null or b.status='archived' then raise exception 'metadata_archived' using errcode='22023'; end if;
  if b.updated_at is distinct from p_expected_book_updated_at then raise exception 'metadata_conflict' using errcode='40001'; end if;
  select * into m from public.kdp_publishing_metadata where book_id=p_book_id for update;
  if coalesce(m.revision,0) <> p_expected_revision then raise exception 'metadata_conflict' using errcode='40001'; end if;
  if m.revision is null then
    insert into public.kdp_publishing_metadata(book_id,document) values (p_book_id,p_document) returning revision into result;
  else
    update public.kdp_publishing_metadata set document=p_document, revision=m.revision+1 where book_id=p_book_id returning revision into result;
  end if;
  return result;
end $$;
revoke all on function public.kdp_save_publishing_metadata(uuid,timestamptz,integer,jsonb) from public,anon;
grant execute on function public.kdp_save_publishing_metadata(uuid,timestamptz,integer,jsonb) to authenticated;
