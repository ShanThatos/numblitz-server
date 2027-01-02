begin;
\ir helpers.psql
select plan(13);

select is_empty(
  $$ select relname from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity $$,
  'every public table has row rules'
);

select results_eq(
  $$ select (relname || ': ' || string_agg(distinct lower(allowed.privilege_type), ', ' order by lower(allowed.privilege_type))) collate "default"
    from pg_class, aclexplode(relacl) allowed
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm')
      and allowed.grantee in (0, 'anon'::regrole)
    group by relname order by relname::text collate "C" $$,
  array[
    'contact: select', 'models_top_practice_quiz_scores_view: select', 'profiles: select', 'scores: select',
    'trick_families: select', 'tricks_view: select'
  ],
  'signed out, people can read these tables and change nothing'
);

select results_eq(
  $$ select (relname || ': ' || string_agg(distinct lower(allowed.privilege_type), ', ' order by lower(allowed.privilege_type))) collate "default"
    from pg_class, aclexplode(relacl) allowed
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm')
      and allowed.grantee in (0, 'authenticated'::regrole)
    group by relname order by relname::text collate "C" $$,
  array[
    'contact: select', 'models_top_practice_quiz_scores_view: select', 'profiles: select',
    'scores: insert, select', 'trick_families: select', 'tricks_view: select'
  ],
  'signed in, people can read these tables and only add scores'
);

select results_eq(
  $$ select distinct (attrelid::regclass || '.' || attname || ': ' || lower(allowed.privilege_type)) collate "default" as line
    from pg_attribute, aclexplode(attacl) allowed
    where attrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)
      and allowed.grantee in (0, 'anon'::regrole, 'authenticated'::regrole)
    order by line $$,
  $$ select 'contests.' || name || ': select' as line
    from unnest(array['id', 'title', 'event', 'level', 'minutes', 'opens_at', 'closes_at', 'results_at', 'members_only']) name
    order by line $$,
  'of competitions, people can read these columns, never the questions'
);

select results_eq(
  $$ select proname::text collate "default" from pg_proc
    where pronamespace = 'public'::regnamespace and has_function_privilege('anon', oid, 'execute')
    order by proname::text collate "C" $$,
  array['get_numblitz_server', 'get_oldest_app', 'health', 'send_feedback', 'send_website_error', 'take_review_note'],
  'signed out, people can call these functions'
);

select results_eq(
  $$ select proname::text collate "default" from pg_proc
    where pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', oid, 'execute')
    order by proname::text collate "C" $$,
  array[
    'delete_user', 'get_numblitz_server', 'get_oldest_app', 'health', 'my_deletion_email', 'my_parent_email',
    'send_feedback', 'send_website_error', 'take_device_scores'
  ],
  'signed in, people can call these functions'
);

select is_empty(
  $$ select who from unnest(array['anon', 'authenticated', 'service_role']) who
    where has_schema_privilege(who, 'private', 'usage') $$,
  'nobody from outside gets into the private tables'
);

select is_empty(
  $$ select oid::regprocedure from pg_proc
    where pronamespace::regnamespace::text in ('public', 'private') and prosecdef
      and not coalesce(proconfig @> array['search_path=""'], false) $$,
  'functions with our rights always have an empty search path'
);

select is_empty(
  $$ select relname from pg_class
    where relnamespace = 'public'::regnamespace and relkind = 'v' and relname <> 'tricks_view'
      and not coalesce(reloptions @> array['security_invoker=true'], false) $$,
  'views follow the row rules of whoever reads them, except the public list of topics'
);

create table public.someone_forgot (id int);
create function public.someone_forgot_too() returns int language sql as 'select 1';

select ok(
  not has_table_privilege('anon', 'public.someone_forgot', 'select, insert, update, delete')
    and not has_table_privilege('authenticated', 'public.someone_forgot', 'select, insert, update, delete'),
  'a new table is closed until a migration opens it'
);
select ok(has_table_privilege('service_role', 'public.someone_forgot', 'insert'), 'our server can use a new table');
select ok(
  not has_function_privilege('anon', 'public.someone_forgot_too()', 'execute')
    and not has_function_privilege('authenticated', 'public.someone_forgot_too()', 'execute'),
  'a new function is closed until a migration opens it'
);
select ok(has_function_privilege('service_role', 'public.someone_forgot_too()', 'execute'), 'our server can call it');

select * from finish();
rollback;
