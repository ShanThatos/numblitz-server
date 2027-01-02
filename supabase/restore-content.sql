\set ON_ERROR_STOP on
\set content `gzip -dc "$CONTENT"`
begin;
create temp table content on commit drop as select key, value from jsonb_each(:'content'::jsonb);
do $$
declare
  place text;
begin
  foreach place in array array[
    'public.trick_families', 'public.mathgen_models', 'public.trick_pages', 'public.trick_search',
    'public.trick_versions', 'public.contests', 'private.competition_days', 'private.tutor_setup'
  ] loop
    execute format(
      'insert into %1$s select rows.* from content, jsonb_populate_recordset(null::%1$s, value) rows
       where key = %1$L and jsonb_typeof(value) = ''array''', place
    );
  end loop;
end $$;
select setval(pg_get_serial_sequence('public.mathgen_models', 'id'), (select max(id) from public.mathgen_models));
commit;
