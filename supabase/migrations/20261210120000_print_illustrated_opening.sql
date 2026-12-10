alter table public.kdp_book_settings
  drop constraint kdp_print_options_check,
  add constraint kdp_print_options_check check (
    jsonb_typeof(print_options) = 'object'
    and (print_options = '{}'::jsonb or (
      print_options ?& array['preset', 'ornaments', 'tocLevel']
      and print_options - array['preset', 'ornaments', 'tocLevel', 'illustratedOpening'] = '{}'::jsonb
      and print_options->>'preset' in ('classic', 'ornamental', 'essential')
      and jsonb_typeof(print_options->'ornaments') = 'boolean'
      and print_options->'tocLevel' in ('0'::jsonb, '1'::jsonb, '2'::jsonb)
      and (not (print_options ? 'illustratedOpening')
        or jsonb_typeof(print_options->'illustratedOpening') = 'boolean')
    ) is true)
  );
