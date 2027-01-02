with content as (
  select json_build_object(
    'public.trick_families', (select json_agg(t order by name) from public.trick_families t),
    'public.mathgen_models', (select json_agg(t order by id) from public.mathgen_models t),
    'public.trick_pages', (select json_agg(t order by model_id) from public.trick_pages t),
    'public.trick_search', (select json_agg(t order by model_id) from public.trick_search t),
    'public.trick_versions', (select json_agg(t order by trick, version) from public.trick_versions t),
    'public.contests', (select json_agg(t order by opens_at, id) from public.contests t where testers = '{}'),
    'private.competition_days', (select json_agg(t order by day) from private.competition_days t),
    'private.tutor_setup', (select json_agg(t) from private.tutor_setup t)
  )::text as script
)
select script, md5(script) as checksum from content;
