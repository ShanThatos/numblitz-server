begin;
\ir helpers.psql
select plan(32);

select pg_temp.account('new@example.com') as child, pg_temp.account('late@example.com') as late \gset
insert into public.mathgen_models (name, hidden) values ('shown_trick', false);
select id as trick from public.mathgen_models where name = 'shown_trick' \gset
insert into private.tutor_setup (teacher, instructions) values ('a-model', 'how it teaches');
select format($$ insert into public.scores (user_id, model_id, type, result) values (%L, %s, 'practice_quiz', '{}') $$, :'child', :'trick') as add_score \gset
select format($$ select public.take_device_scores('{"%s": "80"}') $$, :'trick') as hand_over \gset

select is((select waits from public.parents_yes_of(:'child', true)), true, 'a new account waits for a parent');
select public.parents_yes_of(:'late', true);

select pg_temp.be(:'child');
select throws_ok(:'add_score', 'PT403', null, 'until then it cannot save a score');
select results_eq(:'hand_over', array[false], 'or hand over those of the device');
select throws_ok(format('select public.parents_yes_of(%L)', :'child'), '42501', null, 'it cannot look up a parent''s yes');
select throws_ok(format('select public.agree_to_all(%L)', gen_random_uuid()), '42501', null, 'or give it');
reset role;

insert into public.parent_requests (id, account_id, email, hash, sent_at)
  values (gen_random_uuid(), :'child', 'Parent@Example.com', 'x', now() - interval '8 days');
select id as request from public.parent_requests where account_id = :'child' \gset
select is(public.agree_to_all(:'request'), false, 'an email from 8 days ago is too old');
select is(private.has_agreed(:'child'), false, 'so nobody agreed');
update public.parent_requests set sent_at = now();
select is(public.agree_to_all(:'request'), true, 'a parent says yes');
select is(private.has_agreed(:'child'), true, 'which is saved');
select is(private.parent_of(:'child'), 'parent@example.com', 'with the parent''s address');
select is_empty(format('select from public.parent_requests where account_id = %L', :'child'), 'and the question is deleted');
select is(public.agree_to_all(:'request'), false, 'the same email works only once');

select pg_temp.be(:'child');
select results_eq(:'hand_over', array[true], 'now it hands over the scores of the device');
select lives_ok(:'add_score', 'and saves new ones');
reset role;

select is((select access from public.tutor_access_of(:'child')), 'member', 'the tutor is for members');
select is((select instructions from public.tutor_access_of(:'child')), null, 'and keeps how it teaches from others');
insert into public.membership_gifts (email, free_until) values ('new@example.com', now() + interval '1 day');
select isnt((select free_until from public.membership_of(:'child')), null, 'a gift to the account counts');
select is((select access from public.tutor_access_of(:'child')), 'open', 'so the tutor is open');
delete from public.membership_gifts;
insert into public.membership_gifts (email, free_until) values ('parent@example.com', now() + interval '1 day');
select isnt((select free_until from public.membership_of(:'child')), null, 'a gift to the parent counts too');
update public.membership_gifts set free_until = now() - interval '1 minute';
select is((select free_until from public.membership_of(:'child')), null, 'until it ends');

insert into public.memberships (account_id, status, paid_until) values (:'child', 'active', now() + interval '1 day');
select isnt((select paid_until from public.membership_of(:'child')), null, 'a paid membership counts');
select is((select paid_until from public.membership_of(:'late')), null, 'for that account only');
insert into public.memberships (account_id, status, paid_until) values (:'late', 'active', now() + interval '1 day');
select is((select access from public.tutor_access_of(:'late')), 'permission', 'a member still needs the parent''s yes for the tutor');

select private.turn_off_tutor(:'child');
select is((select access from public.tutor_access_of(:'child')), 'off', 'a parent can turn off the tutor');
select is((select reached from public.count_tutor_message(:'child')), 'messages', 'and then it takes no message');

update private.parent_waiting set since = now() - interval '8 days';
select is(private.forget_unanswered_parents(), 0, 'an account that someone paid for is never deleted for waiting');
delete from public.memberships where account_id = :'late';
select is(private.forget_unanswered_parents(), 1, 'without a yes, an account is deleted after a week');
select isnt_empty(format('select from auth.users where id = %L', :'child'), 'with one it stays');

select pg_temp.be_signed_out();
select lives_ok(
  $$ select public.send_feedback('Write to me@example.com or 555-123-4567', '/tests?code=1', 'web') $$,
  'anyone can send feedback'
);
reset role;
select results_eq(
  'select message, page from private.feedback',
  $$ values ('Write to (email) or (phone)', '/tests') $$,
  'without an address, a phone number or what the page''s address says'
);

select is((select is_on from public.membership_of(:'child')), false, 'nobody can pay while paying is off');
select throws_ok(
  'update private.membership_switch set is_on = true', '23514', null,
  'and nobody turns it on without writing down the owner''s yes'
);

select * from finish();
rollback;
