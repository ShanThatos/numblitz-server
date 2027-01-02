begin;
\ir helpers.psql
select plan(33);

select pg_temp.account('ann@example.com') as ann, pg_temp.account('ben@example.com') as ben \gset

insert into public.trick_families (name, display_name, "order", tab, about) values ('made_up', 'Made Up', 1, 'mental', 'x');
insert into public.mathgen_models (name, code, hidden) values ('shown_trick', 'secret code', false), ('hidden_trick', 'secret code', true);
insert into public.trick_pages (model_id, family, "order", title, example)
  select id, 'made_up', 1, name, '1 + 1' from public.mathgen_models;
select id as trick from public.mathgen_models where name = 'shown_trick' \gset
insert into public.contests (title, level, opens_at, closes_at, results_at, hidden, questions)
  select title, 'middle', now(), now() + interval '1 day', now() + interval '2 days', hidden,
    (select jsonb_agg(jsonb_build_object('format', 'number')) from generate_series(1, 80))
  from (values ('Shown', false), ('Hidden', true)) made (title, hidden);

select is(
  (select raw_user_meta_data from auth.users where id = :'ann'), '{"email": "kept@example.com"}',
  'names and pictures from Google and Apple are not kept'
);
select isnt_empty(format('select from public.profiles where id = %L', :'ann'), 'a new account gets a profile');

select pg_temp.be(:'ann');
select lives_ok(
  format($$ insert into public.scores (user_id, model_id, type, result) values (%L, %s, 'practice_quiz', '{"score": 90}') $$, :'ann', :'trick'),
  'an account saves its own score'
);
select throws_ok(
  format($$ insert into public.scores (user_id, model_id, type, result) values (%L, %s, 'practice_quiz', '{}') $$, :'ben', :'trick'),
  '42501', null, 'but none for someone else'
);
select throws_ok('update public.scores set result = ''{}''', '42501', null, 'it cannot change a score');
select throws_ok('delete from public.scores', '42501', null, 'or delete one');
select throws_ok('update public.profiles set full_name = ''Someone''', '42501', null, 'or type a name past our server');
select is((select count(*) from public.scores), 1::bigint, 'it reads its own scores');
select throws_ok('select code from public.mathgen_models', '42501', null, 'it never reads the code of a topic');
select throws_ok('select questions from public.contests', '42501', null, 'or the questions of a competition');
select throws_ok('select * from public.tournament_students', '42501', null, 'or the names of students');
select throws_ok('select * from public.parent_permissions', '42501', null, 'or the emails of parents');
select throws_ok('select * from public.tutor_chats', '42501', null, 'or chats with the tutor');
select throws_ok('select * from private.feedback', '42501', null, 'or feedback');

select pg_temp.be(:'ben');
select is((select count(*) from public.scores), 0::bigint, 'another account reads none of them');
select is((select count(*) from public.models_top_practice_quiz_scores_view), 0::bigint, 'also not the best ones');
select is((select count(*) from public.profiles), 1::bigint, 'and only its own profile');

select pg_temp.be_signed_out();
select is((select count(*) from public.scores), 0::bigint, 'signed out, nobody reads scores');
select is((select count(*) from public.profiles), 0::bigint, 'or profiles');
select results_eq('select name collate "default" from public.tricks_view', array['shown_trick'], 'topics are public once shown');
select results_eq('select title from public.contests', array['Shown'], 'and so are competitions');
select throws_ok('select public.delete_user()', '42501', null, 'only an account can delete itself');
reset role;

insert into public.tournament_students (account_id, name, grade, parent_email, agreed_at)
  values (:'ann', 'Ann', 6, 'parent@example.com', now());
select id as student from public.tournament_students where account_id = :'ann' \gset
insert into public.parent_permissions (account_id, parent_email) values (:'ann', 'parent@example.com');
insert into public.tournament_entries (student_id, questions) values (:'student', '[]');
insert into public.practice_scores (student_id, subject, taken_at, score) values (:'student', 'math', now(), 5);
insert into public.printed_tests (account_id, level, questions) values (:'ann', 'middle', '[]');
insert into public.custom_quizzes (account_id, topics, level, shuffled) values (:'ann', '[]', 'middle', false);
insert into public.tutor_chats (id, account_id, messages) values (gen_random_uuid(), :'ann', '[]');
insert into public.tutor_photos (id, chat_id, type, data)
  select gen_random_uuid(), id, 'image/jpeg', 'x' from public.tutor_chats where account_id = :'ann';
insert into public.tutor_notes (account_id, note) values (:'ann', 'x');
insert into public.memberships (account_id, status) values (:'ann', 'canceled');

select pg_temp.be(:'ann');
select is(public.my_parent_email(), 'parent@example.com', 'an account sees the email of its own parent');
select throws_ok('select public.delete_user()', 'PT403', null, 'it cannot be deleted without the parent');
select throws_ok(format('select public.allow_account_deletion(%L)', :'ann'), '42501', null, 'or say the parent''s yes by itself');
reset role;
select public.allow_account_deletion(:'ann');
update private.allowed_deletions set allowed_at = now() - interval '16 minutes';
select pg_temp.be(:'ann');
select throws_ok('select public.delete_user()', 'PT403', null, 'a yes from 16 minutes ago is too old');
reset role;
select public.allow_account_deletion(:'ann');
select pg_temp.be(:'ann');
select lives_ok('select public.delete_user()', 'with the parent''s yes it is deleted');
reset role;

create function pg_temp.rows_that_name(account uuid, student uuid) returns setof text language plpgsql as $$
declare
  place record;
  found_any boolean;
begin
  for place in
    select format('%I.%I', n.nspname, c.relname) as held, a.attname as spot
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
      and a.atttypid = 'uuid'::regtype
  loop
    execute format('select exists (select from %s where %I in ($1, $2))', place.held, place.spot)
      into found_any using account, student;
    if found_any then return next place.held || '.' || place.spot; end if;
  end loop;
end $$;
select is_empty(format('select * from pg_temp.rows_that_name(%L, %L)', :'ann', :'student'), 'and no table knows it any more');
select is((select count(*) from public.tutor_photos), 0::bigint, 'its photos are gone too');
select is((select count(*) from public.tournament_entries), 0::bigint, 'and its tests');
select isnt_empty(format('select from auth.users where id = %L', :'ben'), 'the other account is still there');

select pg_temp.be(:'ben');
select lives_ok('select public.delete_user()', 'without a parent''s email an account deletes itself');
reset role;
select is_empty(format('select from auth.users where id = %L', :'ben'), 'and is gone');

select * from finish();
rollback;
