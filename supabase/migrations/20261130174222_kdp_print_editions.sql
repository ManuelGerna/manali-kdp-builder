alter table public.kdp_book_settings
  add column print_options jsonb not null default '{}'::jsonb,
  add constraint kdp_print_options_check check (
    jsonb_typeof(print_options) = 'object'
    and (print_options = '{}'::jsonb or (
      print_options ?& array['preset', 'ornaments', 'tocLevel']
      and print_options - array['preset', 'ornaments', 'tocLevel'] = '{}'::jsonb
      and print_options->>'preset' in ('classic', 'ornamental', 'essential')
      and jsonb_typeof(print_options->'ornaments') = 'boolean'
      and print_options->'tocLevel' in ('0'::jsonb, '1'::jsonb, '2'::jsonb)
    ) is true)
  );

-- A single read statement supplies one MVCC snapshot, without a REST row cap.
create function public.kdp_print_snapshot(p_book_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'book', to_jsonb(b), 'settings', to_jsonb(s),
    'importProject', case when exists (
      select 1 from public.kdp_sections x where x.book_id = b.id and x.section_status <> 'archived'
        and x.settings ? 'editorialImporter' and not (x.settings ? 'editorial_builder_v1')
    ) then (
      select r.normalized_project from public.kdp_import_runs r where r.book_id = b.id and r.import_kind = 'editorial_draft_v1'
        order by r.created_at desc, r.id desc limit 1
    ) end,
    'sections', coalesce((select jsonb_agg(x order by x.id) from public.kdp_sections x where x.book_id = b.id), '[]'),
    'blocks', coalesce((select jsonb_agg(x order by x.id) from public.kdp_section_blocks x where x.book_id = b.id), '[]'),
    'assets', coalesce((select jsonb_agg(x order by x.id) from public.kdp_assets x where x.book_id = b.id
      and exists (select 1 from public.kdp_section_blocks t where t.book_id = b.id and t.asset_id = x.id
        and t.block_type in ('image', 'image_prompt') and t.print_visibility = 'print')), '[]')
  )
  from public.kdp_books b
  left join public.kdp_book_settings s on s.book_id = b.id
  where b.id = p_book_id
    and exists (select 1 from public.kdp_import_runs r where r.book_id = b.id and r.import_kind = 'editorial_draft_v1')
    and not exists (select 1 from public.kdp_import_runs r where r.book_id = b.id and r.import_kind <> 'editorial_draft_v1')
    and not exists (select 1 from public.kdp_imported_pages p where p.book_id = b.id);
$$;
revoke execute on function public.kdp_print_snapshot(uuid) from public, anon;
grant execute on function public.kdp_print_snapshot(uuid) to authenticated;

alter table public.kdp_exports drop constraint kdp_exports_export_type_check;
alter table public.kdp_exports add column print_created_by uuid;
grant select, insert on public.kdp_exports to authenticated;
alter table public.kdp_exports add constraint kdp_exports_export_type_check check (
  export_type in ('interior_pdf', 'kdp_fields_txt', 'validation_report_txt', 'preview_images', 'print_edition')
);
alter table public.kdp_exports add constraint kdp_print_edition_path_check check (
  export_type <> 'print_edition' or
  (file_path = book_id::text || '/' || print_created_by::text || '/' || id::text || '.zip') is true
);
create policy "immutable_print_edition_update" on public.kdp_exports as restrictive
  for update to authenticated using (export_type <> 'print_edition') with check (export_type <> 'print_edition');
create policy "immutable_print_edition_delete" on public.kdp_exports as restrictive
  for delete to authenticated using (export_type <> 'print_edition');
create policy "print_edition_creator" on public.kdp_exports as restrictive
  for insert to authenticated with check (export_type <> 'print_edition' or print_created_by = (select auth.uid()));
create unique index kdp_print_edition_path_idx on public.kdp_exports(file_path)
  where export_type = 'print_edition';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kdp-print-editions', 'kdp-print-editions', false, 52428800, array['application/zip']);

create policy "print_edition_object_insert" on storage.objects for insert to authenticated
with check (bucket_id = 'kdp-print-editions'
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.zip$'
  and split_part(name, '/', 2) = (select auth.uid())::text
  and exists (select 1 from public.kdp_books b where b.id::text = split_part(name, '/', 1)));

create policy "print_edition_object_select" on storage.objects for select to authenticated
using (bucket_id = 'kdp-print-editions' and (
  exists (select 1 from public.kdp_exports e where e.export_type = 'print_edition' and e.file_path = storage.objects.name)
  or (split_part(name, '/', 2) = (select auth.uid())::text
    and exists (select 1 from public.kdp_books b where b.id::text = split_part(name, '/', 1)))
));

create policy "print_edition_unregistered_cleanup" on storage.objects for delete to authenticated
using (bucket_id = 'kdp-print-editions'
  and split_part(name, '/', 2) = (select auth.uid())::text
  and exists (select 1 from public.kdp_books b where b.id::text = split_part(name, '/', 1))
  and not exists (select 1 from public.kdp_exports e where e.export_type = 'print_edition' and e.file_path = storage.objects.name));
