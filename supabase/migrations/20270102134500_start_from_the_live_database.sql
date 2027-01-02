set check_function_bodies = off;
create extension if not exists http with schema extensions;
create extension if not exists pg_cron;
create schema if not exists private;
revoke all on schema private from public;

create table private.account_use (
  account_id uuid not null,
  last_used timestamp with time zone not null,
  keep boolean default false not null
);

create table private.allowed_deletions (
  account_id uuid not null,
  allowed_at timestamp with time zone default now() not null
);
alter table private.allowed_deletions enable row level security;

create table private.competition_days (
  day date not null,
  tests text[] not null
);

create table private.competition_mail_switch (
  only_row boolean default true not null,
  is_on boolean default false not null,
  approved text,
  most_a_day smallint default 40 not null
);

create table private.feedback (
  id bigint generated always as identity not null,
  created_at timestamp with time zone default now() not null,
  message text not null,
  page text not null,
  app text not null
);
alter table private.feedback enable row level security;

create table private.membership_switch (
  only_row boolean default true not null,
  is_on boolean default false not null,
  approved text,
  prints_locked boolean default false not null,
  testers uuid[] default '{}'::uuid[] not null,
  owners uuid[] default '{}'::uuid[] not null,
  topics_locked boolean default false not null
);

create table private.oldest_app (
  only_row boolean default true not null,
  version text,
  ios text,
  is_automatic boolean default true not null
);
alter table private.oldest_app enable row level security;

create table private.parent_waiting (
  account_id uuid not null,
  since timestamp with time zone default now() not null
);
alter table private.parent_waiting enable row level security;

create table private.review_notes (
  id uuid default gen_random_uuid() not null,
  note text not null,
  account text not null,
  password text not null,
  ends_at timestamp with time zone default (now() + '00:30:00'::interval) not null
);

create table private.review_sign_ins (
  email text not null,
  code text not null,
  ends_at timestamp with time zone not null
);

create table private.test_accounts (
  account_id uuid not null,
  email text not null,
  kinds text[] not null,
  made_at timestamp with time zone default now() not null,
  ends_at timestamp with time zone not null
);

create table private.tutor_limits (
  account_id uuid not null,
  messages_a_day integer not null
);
alter table private.tutor_limits enable row level security;

create table private.tutor_passes (
  id uuid default gen_random_uuid() not null,
  made_at timestamp with time zone default now() not null
);

create table private.tutor_setup (
  only_row boolean default true not null,
  instructions text default ''::text not null,
  teacher text not null,
  messages_a_day integer default 60 not null,
  dollars_a_day numeric default 15 not null,
  test_dollars_a_day numeric default 10 not null,
  test_dollars_a_month numeric default 20 not null
);

create table private.tutor_test_use (
  day date not null,
  dollars numeric default 0 not null
);
alter table private.tutor_test_use enable row level security;

create table private.tutor_turned_off (
  account_id uuid not null,
  turned_off_at timestamp with time zone default now() not null
);
alter table private.tutor_turned_off enable row level security;

create table private.tutor_use (
  day date not null,
  account_id uuid not null,
  messages integer default 0 not null,
  dollars numeric default 0 not null
);
alter table private.tutor_use enable row level security;

create table private.website_errors (
  id bigint generated always as identity not null,
  created_at timestamp with time zone default now() not null,
  message text not null,
  places text not null,
  page text not null,
  browser text not null
);
alter table private.website_errors enable row level security;

create table public.access_codes (
  code text not null,
  note text not null,
  free_until timestamp with time zone not null,
  places integer not null,
  off boolean default false not null,
  created_at timestamp with time zone default now() not null
);
alter table public.access_codes enable row level security;

create table public.apple_purchases (
  id text not null,
  account_id uuid not null,
  is_test boolean not null,
  status text not null,
  paid_until timestamp with time zone,
  renews_at timestamp with time zone not null,
  ends_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);
alter table public.apple_purchases enable row level security;

create table public.competition_mail (
  student_id uuid not null,
  contest_id uuid not null,
  kind text not null,
  claimed_at timestamp with time zone default now() not null
);
alter table public.competition_mail enable row level security;

create table public.contact (
  only_row boolean default true not null,
  name text not null,
  address text not null,
  phone text not null,
  email text not null,
  company text
);
alter table public.contact enable row level security;

create table public.contests (
  id uuid default gen_random_uuid() not null,
  title text not null,
  event text default 'number_sense'::text not null,
  level text not null,
  minutes smallint default 10 not null,
  opens_at timestamp with time zone not null,
  closes_at timestamp with time zone not null,
  results_at timestamp with time zone not null,
  hidden boolean default true not null,
  testers uuid[] default '{}'::uuid[] not null,
  members_only boolean default true not null,
  questions jsonb
);
alter table public.contests enable row level security;

create table public.custom_quiz_entries (
  id uuid default gen_random_uuid() not null,
  quiz_id uuid not null,
  student_id uuid not null,
  questions jsonb not null,
  length smallint generated always as (jsonb_array_length(questions)) stored,
  answers jsonb default '[]'::jsonb not null,
  started_at timestamp with time zone default now() not null,
  finished_at timestamp with time zone,
  correct smallint
);
alter table public.custom_quiz_entries enable row level security;

create table public.custom_quizzes (
  id uuid default gen_random_uuid() not null,
  account_id uuid not null,
  topics jsonb not null,
  level text not null,
  shuffled boolean not null,
  created_at timestamp with time zone default now() not null
);
alter table public.custom_quizzes enable row level security;

create table public.mathgen_models (
  id bigint generated by default as identity not null,
  created_at timestamp with time zone default now() not null,
  name text default ''::text not null,
  code text default ''::text not null,
  format text default 'auto'::text not null,
  units text default ''::text not null,
  rtl boolean default false not null,
  category_name text default ''::text not null,
  hidden boolean default true not null,
  "order" integer default 0 not null
);
alter table public.mathgen_models enable row level security;

create table public.membership_gifts (
  email text not null,
  free_until timestamp with time zone not null,
  created_at timestamp with time zone default now() not null
);
alter table public.membership_gifts enable row level security;

create table public.memberships (
  id uuid default gen_random_uuid() not null,
  account_id uuid,
  access_code text,
  code_tries smallint default 0 not null,
  tried_at timestamp with time zone,
  agreed_at timestamp with time zone,
  agreed_terms text,
  customer text,
  checkout text,
  subscription text,
  status text,
  paid_until timestamp with time zone,
  renews_at timestamp with time zone,
  ends_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);
alter table public.memberships enable row level security;

create table public.owner_mail (
  id uuid default gen_random_uuid() not null,
  day date default ((now() AT TIME ZONE 'America/Chicago'::text))::date not null,
  subject text not null,
  body text not null,
  created_at timestamp with time zone default now() not null,
  sent_at timestamp with time zone
);
alter table public.owner_mail enable row level security;

create table public.parent_links (
  token uuid not null,
  email text not null,
  made_at timestamp with time zone default now() not null
);
alter table public.parent_links enable row level security;

create table public.parent_permissions (
  account_id uuid not null,
  parent_email text not null,
  terms integer default 1 not null,
  is_adult boolean default false not null,
  agreed_at timestamp with time zone default now() not null,
  confirm_mail text
);
alter table public.parent_permissions enable row level security;

create table public.parent_requests (
  id uuid not null,
  account_id uuid not null,
  email text not null,
  hash text not null,
  token uuid default gen_random_uuid() not null,
  is_adult boolean default false not null,
  tries integer default 0 not null,
  sent_at timestamp with time zone default now() not null
);
alter table public.parent_requests enable row level security;

create table public.practice_scores (
  id uuid default gen_random_uuid() not null,
  student_id uuid not null,
  subject text not null,
  taken_at timestamp with time zone not null,
  score smallint not null
);
alter table public.practice_scores enable row level security;

create table public.printed_files (
  test_id uuid not null,
  file text not null,
  pdf text not null,
  created_at timestamp with time zone default now() not null
);
alter table public.printed_files enable row level security;

create table public.printed_tests (
  id uuid default gen_random_uuid() not null,
  account_id uuid not null,
  level text,
  questions jsonb not null,
  created_at timestamp with time zone default now() not null,
  subject text default 'number_sense'::text not null,
  topics jsonb,
  shuffled boolean,
  length smallint generated always as (jsonb_array_length(questions)) stored
);
alter table public.printed_tests enable row level security;

create table public.profiles (
  id uuid not null,
  full_name text,
  grade smallint
);
alter table public.profiles enable row level security;

create table public.scores (
  id bigint generated by default as identity not null,
  created_at timestamp with time zone default now() not null,
  user_id uuid not null,
  model_id bigint not null,
  type text not null,
  result json not null,
  started_at timestamp with time zone
);
alter table public.scores enable row level security;

create table public.stripe_setup (
  only_row boolean default true not null,
  key_hash text not null,
  prices jsonb not null,
  portal text not null,
  hook jsonb
);
alter table public.stripe_setup enable row level security;

create table public.tournament_codes (
  id uuid not null,
  email text not null,
  hash text not null,
  tries smallint default 0 not null,
  sent_at timestamp with time zone default now() not null,
  account_id uuid
);
alter table public.tournament_codes enable row level security;

create table public.tournament_entries (
  id uuid default gen_random_uuid() not null,
  contest_id uuid,
  student_id uuid not null,
  questions jsonb not null,
  answers jsonb default '[]'::jsonb not null,
  started_at timestamp with time zone default now() not null,
  finished_at timestamp with time zone,
  score smallint,
  correct smallint,
  missed smallint,
  grade smallint,
  subject text default 'number_sense'::text not null,
  seconds jsonb default '[]'::jsonb not null
);
alter table public.tournament_entries enable row level security;

create table public.tournament_students (
  id uuid default gen_random_uuid() not null,
  account_id uuid not null,
  name text not null,
  grade smallint not null,
  parent_email text not null,
  asks smallint default 0 not null,
  asked_at timestamp with time zone,
  agreed_at timestamp with time zone,
  confirm_mail text,
  signed_up_at timestamp with time zone default now() not null,
  free_until timestamp with time zone,
  mail_token uuid default gen_random_uuid() not null,
  mail_stopped_at timestamp with time zone
);
alter table public.tournament_students enable row level security;

create table public.trick_families (
  name text not null,
  display_name text not null,
  "order" integer not null,
  tab text not null,
  about text not null,
  elementary_about text
);
alter table public.trick_families enable row level security;

create table public.trick_pages (
  model_id bigint not null,
  family text not null,
  "order" integer not null,
  title text not null,
  example text not null,
  typing jsonb default '{}'::jsonb not null,
  lesson jsonb,
  timed boolean default false not null,
  section text,
  short text,
  in_elementary boolean default false not null,
  for_members boolean default false not null,
  related text[] default '{}'::text[] not null,
  searched text
);
alter table public.trick_pages enable row level security;

create table public.trick_search (
  model_id bigint not null,
  rules jsonb not null
);
alter table public.trick_search enable row level security;

create table public.trick_versions (
  trick text not null,
  version text not null,
  kind text not null,
  parts text[] default '{}'::text[] not null,
  rules text default ''::text not null,
  middle smallint[],
  elementary smallint[],
  math smallint[],
  middle_chance smallint,
  elementary_chance smallint,
  elementary_math smallint[],
  math_chance smallint,
  elementary_math_chance smallint,
  elementary_quiz smallint[],
  ideas text[]
);
alter table public.trick_versions enable row level security;

create table public.tutor_chats (
  id uuid not null,
  account_id uuid not null,
  notes jsonb,
  messages jsonb not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  title text default ''::text not null,
  talk jsonb
);
alter table public.tutor_chats enable row level security;

create table public.tutor_codes (
  id uuid not null,
  account_id uuid not null,
  email text not null,
  hash text not null,
  tries integer default 0 not null,
  sent_at timestamp with time zone not null
);
alter table public.tutor_codes enable row level security;

create table public.tutor_notes (
  account_id uuid not null,
  note text default ''::text not null,
  updated_at timestamp with time zone default now() not null
);
alter table public.tutor_notes enable row level security;

create table public.tutor_permissions (
  account_id uuid not null,
  parent_email text not null,
  terms integer not null,
  agreed_at timestamp with time zone not null,
  confirm_mail text
);
alter table public.tutor_permissions enable row level security;

create table public.tutor_photos (
  id uuid not null,
  chat_id uuid not null,
  type text not null,
  data text not null,
  created_at timestamp with time zone default now() not null
);
alter table public.tutor_photos enable row level security;

alter table private.account_use add constraint account_use_pkey PRIMARY KEY (account_id);
alter table private.allowed_deletions add constraint allowed_deletions_pkey PRIMARY KEY (account_id);
alter table private.competition_days add constraint competition_days_pkey PRIMARY KEY (day);
alter table private.competition_mail_switch add constraint competition_mail_switch_pkey PRIMARY KEY (only_row);
alter table private.feedback add constraint feedback_pkey PRIMARY KEY (id);
alter table private.membership_switch add constraint membership_switch_pkey PRIMARY KEY (only_row);
alter table private.oldest_app add constraint oldest_app_pkey PRIMARY KEY (only_row);
alter table private.parent_waiting add constraint parent_waiting_pkey PRIMARY KEY (account_id);
alter table private.review_notes add constraint review_notes_pkey PRIMARY KEY (id);
alter table private.review_sign_ins add constraint review_sign_ins_pkey PRIMARY KEY (email);
alter table private.test_accounts add constraint test_accounts_pkey PRIMARY KEY (account_id);
alter table private.tutor_limits add constraint tutor_limits_pkey PRIMARY KEY (account_id);
alter table private.tutor_passes add constraint tutor_passes_pkey PRIMARY KEY (id);
alter table private.tutor_setup add constraint tutor_setup_pkey PRIMARY KEY (only_row);
alter table private.tutor_test_use add constraint tutor_test_use_pkey PRIMARY KEY (day);
alter table private.tutor_turned_off add constraint tutor_turned_off_pkey PRIMARY KEY (account_id);
alter table private.tutor_use add constraint tutor_use_pkey PRIMARY KEY (day, account_id);
alter table private.website_errors add constraint website_errors_pkey PRIMARY KEY (id);
alter table public.access_codes add constraint access_codes_pkey PRIMARY KEY (code);
alter table public.apple_purchases add constraint apple_purchases_pkey PRIMARY KEY (id);
alter table public.competition_mail add constraint competition_mail_pkey PRIMARY KEY (student_id, contest_id, kind);
alter table public.contact add constraint contact_pkey PRIMARY KEY (only_row);
alter table public.contests add constraint contests_pkey PRIMARY KEY (id);
alter table public.custom_quiz_entries add constraint custom_quiz_entries_pkey PRIMARY KEY (id);
alter table public.custom_quizzes add constraint custom_quizzes_pkey PRIMARY KEY (id);
alter table public.mathgen_models add constraint mathgen_models_pkey PRIMARY KEY (id);
alter table public.membership_gifts add constraint membership_gifts_pkey PRIMARY KEY (email);
alter table public.memberships add constraint memberships_pkey PRIMARY KEY (id);
alter table public.owner_mail add constraint owner_mail_pkey PRIMARY KEY (id);
alter table public.parent_links add constraint parent_links_pkey PRIMARY KEY (token);
alter table public.parent_permissions add constraint parent_permissions_pkey PRIMARY KEY (account_id);
alter table public.parent_requests add constraint parent_requests_pkey PRIMARY KEY (id);
alter table public.practice_scores add constraint practice_scores_pkey PRIMARY KEY (id);
alter table public.printed_files add constraint printed_files_pkey PRIMARY KEY (test_id, file);
alter table public.printed_tests add constraint printed_tests_pkey PRIMARY KEY (id);
alter table public.profiles add constraint profiles_pkey PRIMARY KEY (id);
alter table public.scores add constraint scores_pkey PRIMARY KEY (id, user_id, model_id);
alter table public.stripe_setup add constraint stripe_setup_pkey PRIMARY KEY (only_row);
alter table public.tournament_codes add constraint tournament_codes_pkey PRIMARY KEY (id);
alter table public.tournament_entries add constraint tournament_entries_pkey PRIMARY KEY (id);
alter table public.tournament_students add constraint tournament_students_pkey PRIMARY KEY (id);
alter table public.trick_families add constraint trick_families_pkey PRIMARY KEY (name);
alter table public.trick_pages add constraint trick_pages_pkey PRIMARY KEY (model_id);
alter table public.trick_search add constraint trick_search_pkey PRIMARY KEY (model_id);
alter table public.trick_versions add constraint trick_versions_pkey PRIMARY KEY (trick, version);
alter table public.tutor_chats add constraint tutor_chats_pkey PRIMARY KEY (id);
alter table public.tutor_codes add constraint tutor_codes_pkey PRIMARY KEY (id);
alter table public.tutor_notes add constraint tutor_notes_pkey PRIMARY KEY (account_id);
alter table public.tutor_permissions add constraint tutor_permissions_pkey PRIMARY KEY (account_id);
alter table public.tutor_photos add constraint tutor_photos_pkey PRIMARY KEY (id);
alter table private.test_accounts add constraint test_accounts_email_key UNIQUE (email);
alter table public.mathgen_models add constraint mathgen_models_name_key UNIQUE (name);
alter table public.memberships add constraint memberships_account_id_key UNIQUE (account_id);
alter table public.memberships add constraint memberships_customer_key UNIQUE (customer);
alter table public.owner_mail add constraint owner_mail_day_key UNIQUE (day);
alter table public.parent_requests add constraint parent_requests_token_key UNIQUE (token);
alter table public.tournament_entries add constraint tournament_entries_contest_id_student_id_key UNIQUE (contest_id, student_id);
alter table public.tournament_students add constraint tournament_students_account_id_key UNIQUE (account_id);
alter table public.tournament_students add constraint tournament_students_mail_token_key UNIQUE (mail_token);
alter table private.competition_days add constraint competition_days_day_check CHECK ((EXTRACT(isodow FROM day) = (5)::numeric));
alter table private.competition_days add constraint competition_days_tests_check CHECK (((tests <> '{}'::text[]) AND (tests <@ ARRAY['number_sense'::text, 'math'::text])));
alter table private.competition_mail_switch add constraint competition_mail_switch_approved_check CHECK ((approved <> ''::text));
alter table private.competition_mail_switch add constraint competition_mail_switch_check CHECK (((NOT is_on) OR (approved IS NOT NULL)));
alter table private.competition_mail_switch add constraint competition_mail_switch_only_row_check CHECK (only_row);
alter table private.feedback add constraint feedback_app_check CHECK ((char_length(app) <= 40));
alter table private.feedback add constraint feedback_message_check CHECK (((char_length(message) >= 1) AND (char_length(message) <= 1000)));
alter table private.feedback add constraint feedback_page_check CHECK ((char_length(page) <= 200));
alter table private.membership_switch add constraint membership_switch_approved_check CHECK ((approved <> ''::text));
alter table private.membership_switch add constraint membership_switch_check CHECK (((NOT is_on) OR (approved IS NOT NULL)));
alter table private.membership_switch add constraint membership_switch_only_row_check CHECK (only_row);
alter table private.oldest_app add constraint oldest_app_check CHECK (((version IS NULL) OR (ios IS NOT NULL)));
alter table private.oldest_app add constraint oldest_app_ios_check CHECK ((ios ~ '^\d+(\.\d+)*$'::text));
alter table private.oldest_app add constraint oldest_app_only_row_check CHECK (only_row);
alter table private.oldest_app add constraint oldest_app_version_check CHECK ((version ~ '^\d{1,4}(\.\d{1,4}){1,2}$'::text));
alter table private.review_sign_ins add constraint review_sign_ins_code_check CHECK ((code ~ '^\d{6}$'::text));
alter table private.review_sign_ins add constraint review_sign_ins_email_check CHECK ((email ~ '^delivered\+[a-z0-9-]+@resend\.dev$'::text));
alter table private.review_sign_ins add constraint review_sign_ins_ends_at_check CHECK ((ends_at < (now() + '60 days'::interval)));
alter table private.tutor_limits add constraint tutor_limits_messages_a_day_check CHECK ((messages_a_day >= 0));
alter table private.tutor_setup add constraint tutor_setup_dollars_a_day_check CHECK ((dollars_a_day >= (0)::numeric));
alter table private.tutor_setup add constraint tutor_setup_messages_a_day_check CHECK ((messages_a_day >= 0));
alter table private.tutor_setup add constraint tutor_setup_only_row_check CHECK (only_row);
alter table private.tutor_setup add constraint tutor_setup_test_dollars_a_day_check CHECK ((test_dollars_a_day >= (0)::numeric));
alter table private.website_errors add constraint website_errors_browser_check CHECK ((char_length(browser) <= 60));
alter table private.website_errors add constraint website_errors_message_check CHECK ((char_length(message) <= 300));
alter table private.website_errors add constraint website_errors_page_check CHECK ((char_length(page) <= 200));
alter table private.website_errors add constraint website_errors_places_check CHECK ((char_length(places) <= 1000));
alter table public.access_codes add constraint access_codes_code_check CHECK ((code ~ '^[A-Z0-9]{8}$'::text));
alter table public.access_codes add constraint access_codes_places_check CHECK ((places > 0));
alter table public.apple_purchases add constraint apple_purchases_id_check CHECK ((id ~ '^\d{1,30}$'::text));
alter table public.apple_purchases add constraint apple_purchases_status_check CHECK ((status = ANY (ARRAY['active'::text, 'past_due'::text, 'ended'::text])));
alter table public.competition_mail add constraint competition_mail_kind_check CHECK ((kind = ANY (ARRAY['reminder'::text, 'results'::text])));
alter table public.contact add constraint contact_company_check CHECK ((company <> ''::text));
alter table public.contact add constraint contact_only_row_check CHECK (only_row);
alter table public.contests add constraint contests_check CHECK ((closes_at > opens_at));
alter table public.contests add constraint contests_check1 CHECK ((results_at > (closes_at + make_interval(mins => (minutes)::integer))));
alter table public.contests add constraint contests_event_check CHECK ((event = ANY (ARRAY['number_sense'::text, 'math'::text])));
alter table public.contests add constraint contests_level_check CHECK ((level = ANY (ARRAY['elementary'::text, 'middle'::text])));
alter table public.contests add constraint contests_minutes_check CHECK (((minutes >= 1) AND (minutes <= 60)));
alter table public.contests add constraint contests_number_sense_without_choices CHECK (((event <> 'number_sense'::text) OR (opens_at < '2026-12-25 19:37:00+00'::timestamp with time zone) OR (NOT jsonb_path_exists(questions, 'strict $[*]?(@."choices".type() == "array" || @."format" == "multiplechoice")'::jsonpath))));
alter table public.contests add constraint contests_questions_check CHECK ((jsonb_array_length(questions) =
CASE event
    WHEN 'math'::text THEN 50
    ELSE 80
END));
alter table public.contests add constraint contests_shown_with_questions CHECK ((hidden OR (questions IS NOT NULL)));
alter table public.custom_quizzes add constraint custom_quizzes_level_check CHECK ((level = ANY (ARRAY['elementary'::text, 'middle'::text])));
alter table public.membership_gifts add constraint membership_gifts_email_check CHECK (((email = lower(btrim(email))) AND (char_length(email) <= 200)));
alter table public.owner_mail add constraint owner_mail_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 10000)));
alter table public.owner_mail add constraint owner_mail_subject_check CHECK (((char_length(subject) >= 1) AND (char_length(subject) <= 150)));
alter table public.parent_links add constraint parent_links_email_check CHECK ((char_length(email) <= 200));
alter table public.parent_permissions add constraint parent_permissions_parent_email_check CHECK ((char_length(parent_email) <= 200));
alter table public.parent_requests add constraint parent_requests_email_check CHECK ((char_length(email) <= 200));
alter table public.practice_scores add constraint practice_scores_subject_check CHECK ((subject = ANY (ARRAY['number_sense'::text, 'math'::text])));
alter table public.printed_files add constraint printed_files_file_check CHECK ((file = ANY (ARRAY['test'::text, 'key'::text, 'lessons'::text, 'all'::text])));
alter table public.printed_files add constraint printed_files_pdf_check CHECK ((length(pdf) <= 400000));
alter table public.printed_tests add constraint printed_tests_level_check CHECK ((level = ANY (ARRAY['elementary'::text, 'middle'::text])));
alter table public.printed_tests add constraint printed_tests_number_sense_without_choices CHECK (((subject <> 'number_sense'::text) OR (NOT jsonb_path_exists(questions, 'strict $[*]?(@."choices".type() == "array" || @."format" == "multiplechoice")'::jsonpath))));
alter table public.printed_tests add constraint printed_tests_subject_check CHECK ((subject = ANY (ARRAY['number_sense'::text, 'math'::text, 'worksheet'::text])));
alter table public.printed_tests add constraint printed_tests_worksheet_check CHECK (
CASE
    WHEN (subject = 'worksheet'::text) THEN ((level IS NULL) AND (topics IS NOT NULL) AND (shuffled IS NOT NULL))
    ELSE ((level IS NOT NULL) AND (topics IS NULL) AND (shuffled IS NULL))
END);
alter table public.profiles add constraint profiles_grade_check CHECK (((grade >= 3) AND (grade <= 8)));
alter table public.stripe_setup add constraint stripe_setup_only_row_check CHECK (only_row);
alter table public.tournament_codes add constraint tournament_codes_email_check CHECK ((char_length(email) <= 200));
alter table public.tournament_entries add constraint entries_number_sense_without_choices CHECK (((subject <> 'number_sense'::text) OR (started_at < '2026-12-25 19:37:00+00'::timestamp with time zone) OR (NOT jsonb_path_exists(questions, 'strict $[*]?(@."choices".type() == "array" || @."format" == "multiplechoice")'::jsonpath))));
alter table public.tournament_entries add constraint tournament_entries_grade_check CHECK (((grade >= 3) AND (grade <= 8)));
alter table public.tournament_entries add constraint tournament_entries_subject_check CHECK ((subject = ANY (ARRAY['number_sense'::text, 'math'::text])));
alter table public.tournament_students add constraint tournament_students_grade_check CHECK (((grade >= 3) AND (grade <= 8)));
alter table public.tournament_students add constraint tournament_students_name_check CHECK (((name = btrim(name)) AND ((char_length(name) >= 2) AND (char_length(name) <= 40))));
alter table public.tournament_students add constraint tournament_students_parent_email_check CHECK ((char_length(parent_email) <= 200));
alter table public.trick_families add constraint trick_families_tab_check CHECK ((tab = ANY (ARRAY['mental'::text, 'concepts'::text, 'problems'::text])));
alter table public.trick_versions add constraint trick_versions_elementary_chance_check CHECK ((elementary_chance > 0));
alter table public.trick_versions add constraint trick_versions_elementary_check CHECK (((cardinality(elementary) = 2) AND (1 <= elementary[1]) AND (elementary[1] <= elementary[2]) AND (elementary[2] <= 80)));
alter table public.trick_versions add constraint trick_versions_elementary_math_chance_check CHECK ((elementary_math_chance > 0));
alter table public.trick_versions add constraint trick_versions_elementary_math_check CHECK (((cardinality(elementary_math) = 2) AND (1 <= elementary_math[1]) AND (elementary_math[1] <= elementary_math[2]) AND (elementary_math[2] <= 50)));
alter table public.trick_versions add constraint trick_versions_elementary_quiz_check CHECK (((cardinality(elementary_quiz) = 2) AND (1 <= elementary_quiz[1]) AND (elementary_quiz[1] <= elementary_quiz[2]) AND (elementary_quiz[2] <= 80)));
alter table public.trick_versions add constraint trick_versions_ideas_check CHECK ((cardinality(ideas) > 0));
alter table public.trick_versions add constraint trick_versions_math_chance_check CHECK ((math_chance > 0));
alter table public.trick_versions add constraint trick_versions_math_check CHECK (((cardinality(math) = 2) AND (1 <= math[1]) AND (math[1] <= math[2]) AND (math[2] <= 50)));
alter table public.trick_versions add constraint trick_versions_middle_chance_check CHECK ((middle_chance > 0));
alter table public.trick_versions add constraint trick_versions_middle_check CHECK (((cardinality(middle) = 2) AND (1 <= middle[1]) AND (middle[1] <= middle[2]) AND (middle[2] <= 80)));
alter table public.tutor_notes add constraint tutor_notes_note_check CHECK ((length(note) <= 600));
alter table public.tutor_photos add constraint tutor_photos_data_check CHECK ((length(data) <= 4000000));
alter table public.tutor_photos add constraint tutor_photos_type_check CHECK ((type = 'image/jpeg'::text));
alter table private.account_use add constraint account_use_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table private.allowed_deletions add constraint allowed_deletions_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table private.parent_waiting add constraint parent_waiting_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table private.tutor_limits add constraint tutor_limits_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table private.tutor_turned_off add constraint tutor_turned_off_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table private.tutor_use add constraint tutor_use_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.apple_purchases add constraint apple_purchases_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.competition_mail add constraint competition_mail_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE CASCADE;
alter table public.competition_mail add constraint competition_mail_student_id_fkey FOREIGN KEY (student_id) REFERENCES tournament_students(id) ON DELETE CASCADE;
alter table public.custom_quiz_entries add constraint custom_quiz_entries_quiz_id_fkey FOREIGN KEY (quiz_id) REFERENCES custom_quizzes(id) ON DELETE CASCADE;
alter table public.custom_quiz_entries add constraint custom_quiz_entries_student_id_fkey FOREIGN KEY (student_id) REFERENCES tournament_students(id) ON DELETE CASCADE;
alter table public.custom_quizzes add constraint custom_quizzes_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.memberships add constraint memberships_access_code_fkey FOREIGN KEY (access_code) REFERENCES access_codes(code);
alter table public.memberships add constraint memberships_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public.parent_permissions add constraint parent_permissions_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.parent_requests add constraint parent_requests_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.practice_scores add constraint practice_scores_student_id_fkey FOREIGN KEY (student_id) REFERENCES tournament_students(id) ON DELETE CASCADE;
alter table public.printed_files add constraint printed_files_test_id_fkey FOREIGN KEY (test_id) REFERENCES printed_tests(id) ON DELETE CASCADE;
alter table public.printed_tests add constraint printed_tests_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.scores add constraint scores_model_id_fkey FOREIGN KEY (model_id) REFERENCES mathgen_models(id) ON UPDATE CASCADE ON DELETE RESTRICT;
alter table public.scores add constraint scores_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON UPDATE CASCADE ON DELETE CASCADE;
alter table public.tournament_codes add constraint tournament_codes_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.tournament_entries add constraint tournament_entries_contest_id_fkey FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE RESTRICT;
alter table public.tournament_entries add constraint tournament_entries_student_id_fkey FOREIGN KEY (student_id) REFERENCES tournament_students(id) ON DELETE CASCADE;
alter table public.tournament_students add constraint tournament_students_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.trick_pages add constraint trick_pages_family_fkey FOREIGN KEY (family) REFERENCES trick_families(name) ON UPDATE CASCADE;
alter table public.trick_pages add constraint trick_pages_model_id_fkey FOREIGN KEY (model_id) REFERENCES mathgen_models(id) ON DELETE CASCADE;
alter table public.trick_search add constraint trick_search_model_id_fkey FOREIGN KEY (model_id) REFERENCES mathgen_models(id) ON DELETE CASCADE;
alter table public.tutor_chats add constraint tutor_chats_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.tutor_codes add constraint tutor_codes_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.tutor_notes add constraint tutor_notes_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.tutor_permissions add constraint tutor_permissions_account_id_fkey FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.tutor_photos add constraint tutor_photos_chat_id_fkey FOREIGN KEY (chat_id) REFERENCES tutor_chats(id) ON DELETE CASCADE;

CREATE INDEX apple_purchases_account_id_idx ON public.apple_purchases USING btree (account_id);
CREATE INDEX competition_mail_claimed_at_idx ON public.competition_mail USING btree (claimed_at);
CREATE INDEX competition_mail_contest_id_idx ON public.competition_mail USING btree (contest_id);
CREATE INDEX custom_quiz_entries_quiz_id_idx ON public.custom_quiz_entries USING btree (quiz_id);
CREATE INDEX custom_quiz_entries_student_id_idx ON public.custom_quiz_entries USING btree (student_id, finished_at DESC);
CREATE INDEX custom_quizzes_account_id_idx ON public.custom_quizzes USING btree (account_id, created_at DESC);
CREATE INDEX feedback_created_at ON private.feedback USING btree (created_at);
CREATE INDEX memberships_access_code_idx ON public.memberships USING btree (access_code);
CREATE INDEX parent_links_email_idx ON public.parent_links USING btree (email);
CREATE INDEX parent_permissions_lower_idx ON public.parent_permissions USING btree (lower(parent_email));
CREATE INDEX parent_requests_account_id_idx ON public.parent_requests USING btree (account_id);
CREATE INDEX parent_requests_email_idx ON public.parent_requests USING btree (email);
CREATE INDEX practice_scores_student ON public.practice_scores USING btree (student_id, taken_at);
CREATE INDEX printed_files_created_at_idx ON public.printed_files USING btree (created_at DESC);
CREATE INDEX printed_tests_account_id_idx ON public.printed_tests USING btree (account_id, created_at DESC);
CREATE INDEX printed_tests_created_at_idx ON public.printed_tests USING btree (created_at DESC);
CREATE INDEX tournament_codes_account_id_idx ON public.tournament_codes USING btree (account_id);
CREATE INDEX tournament_codes_email_idx ON public.tournament_codes USING btree (email, sent_at DESC);
CREATE INDEX tournament_entries_student_id_idx ON public.tournament_entries USING btree (student_id);
CREATE INDEX trick_pages_family_idx ON public.trick_pages USING btree (family);
CREATE INDEX tutor_chats_account_id_idx ON public.tutor_chats USING btree (account_id, updated_at DESC);
CREATE INDEX tutor_codes_account_id_idx ON public.tutor_codes USING btree (account_id);
CREATE INDEX tutor_photos_chat_id_idx ON public.tutor_photos USING btree (chat_id);
CREATE INDEX tutor_use_account_id_idx ON private.tutor_use USING btree (account_id);
CREATE INDEX website_errors_created_at ON private.website_errors USING btree (created_at);
CREATE UNIQUE INDEX custom_quiz_entries_one_open ON public.custom_quiz_entries USING btree (quiz_id, student_id) WHERE (finished_at IS NULL);
CREATE UNIQUE INDEX scores_each_quiz_once ON public.scores USING btree (user_id, model_id, started_at);
CREATE UNIQUE INDEX tournament_entries_one_running_practice_each ON public.tournament_entries USING btree (student_id, subject) WHERE ((contest_id IS NULL) AND (finished_at IS NULL));

CREATE OR REPLACE FUNCTION private.add_competitions()
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  insert into public.contests
    (title, event, level, minutes, opens_at, closes_at, results_at, members_only)
  select
    'Weekly Competition',
    test.event,
    test.level,
    test.minutes,
    hours.opens,
    hours.ends - make_interval(mins => test.minutes),
    hours.ends + interval '10 seconds',
    true
  from generate_series(7, 34) as ahead
  cross join lateral (
    select (now() at time zone 'America/Chicago')::date + ahead as day
  ) as days
  cross join lateral private.competition_hours(days.day) as hours
  cross join (values
    ('number_sense', 'elementary', 10),
    ('number_sense', 'middle', 10),
    ('math', 'elementary', 40),
    ('math', 'middle', 40)
  ) as test (event, level, minutes)
  where extract(isodow from day) = 5
    and test.event = any (coalesce(
      (select chosen.tests from private.competition_days chosen where chosen.day = days.day),
      '{number_sense,math}'
    ))
    and not exists (
      select from public.contests as other
      where other.event = test.event
        and other.level = test.level
        and other.opens_at = hours.opens
        -- Those with testers are only for trying things out.
        and other.testers = '{}'
    )
  order by day;
$function$;

CREATE OR REPLACE FUNCTION private.add_test_history(account uuid, student uuid, grade integer)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  -- Tricks that are done.
  insert into public.scores (user_id, model_id, type, result, created_at)
  select account, id, 'device_quiz', '{"score": 100}', now() - interval '80 days'
  from public.tricks_view order by id limit 30;
  -- Quizzes of 20 questions. Every one gets better, but the last one goes badly.
  insert into public.scores (user_id, model_id, type, result, created_at)
  select account, trick.id, 'practice_quiz', json_build_object(
      'score', quiz.correct * 5, 'correct', quiz.correct, 'total', 20, 'time', 300 - quiz.n * 10,
      'problems', quiz.problems, 'answers', quiz.answers
    ), now() - quiz.ago
  from (
    select n, name, correct, ago, jsonb_agg(question order by row) problems,
      jsonb_agg(case when row <= correct then question ->> 'answer' else '$1$' end order by row) answers
    from (values
      (1, 'multiplying_by_11', 11, interval '70 days'), (2, 'multiplying_by_11', 15, interval '55 days'),
      (3, 'squares', 12, interval '40 days'), (4, 'multiplying_by_11', 19, interval '30 days'),
      (5, 'squares', 17, interval '15 days'), (6, 'multiplying_by_25', 9, interval '2 days')
    ) quiz (n, name, correct, ago)
    cross join lateral (
      select row_number() over (order by made.n) as row, made.question
      from private.test_questions(80, quiz.n) made where made.question ->> 'name' = quiz.name
    ) asked
    group by n, name, correct, ago
  ) quiz
  join public.tricks_view trick on trick.name = quiz.name;
  -- Older practice tests, of which only the score is kept.
  insert into public.practice_scores (student_id, subject, taken_at, score)
  select student, subject, now() - make_interval(days => 85 - n * 6), 40 + n * 12 + n % 3 * 15
  from generate_series(1, 9) n, unnest('{number_sense,math}'::text[]) subject;
  -- And the latest ones, whole. Every seventh answer is wrong.
  insert into public.tournament_entries
    (student_id, subject, grade, questions, answers, seconds, started_at, finished_at, score, correct, missed)
  select student, 'number_sense', add_test_history.grade, questions, answers, seconds, taken,
    taken + interval '10 minutes', (reached - wrong) * 5 - wrong * 4, reached - wrong, wrong
  from generate_series(1, 4) test
  cross join lateral (select 40 + test * 8 as reached, now() - make_interval(days => 26 - test * 6) as taken) plan
  cross join lateral (select reached / 7 as wrong) misses
  cross join lateral (
    select jsonb_agg(question order by n) as questions,
      jsonb_agg(case when n % 7 = 0 then '$1$' else question ->> 'answer' end order by n)
        filter (where n <= reached) as answers,
      jsonb_agg(case when n <= reached then 4 + n % 9 else 0 end order by n) as seconds
    from private.test_questions(80, test)
  ) made;
end;
$function$;

CREATE OR REPLACE FUNCTION private.app_store_version()
 RETURNS TABLE(version text, ios text, released_at timestamp with time zone)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  answer extensions.http_response;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '20000');
  -- The end of the address keeps Apple from sending an old copy.
  answer := extensions.http_get(
    'https://itunes.apple.com/lookup?id=6737863219&at=' || extract(epoch from clock_timestamp())::bigint
  );
  if answer.status <> 200 then
    return;
  end if;
  return query
    select app ->> 'version', app ->> 'minimumOsVersion', (app ->> 'currentVersionReleaseDate')::timestamptz
    from jsonb_array_elements(answer.content::jsonb -> 'results') app
    where app ->> 'version' is not null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.can_compete(student tournament_students, contest contests)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select (not contest.hidden or student.account_id = any (contest.testers))
    -- The same grades as `GRADES` in handler.ts.
    and student.grade between case contest.level when 'elementary' then 3 else 6 end
                          and case contest.level when 'elementary' then 5 else 8 end
    and (not contest.members_only or exists (
      select from public.membership_of(student.account_id) member
      where greatest(member.free_until, member.paid_until) > contest.opens_at
        -- A payment renews by itself, unless it was canceled.
        or exists (
          select from (
            select account_id, paid_until, ends_at from public.memberships
            union all
            select account_id, paid_until, ends_at from public.apple_purchases
          ) paid
          where paid.account_id = student.account_id and paid.paid_until > now()
            and (paid.ends_at is null or paid.ends_at > contest.opens_at)
        )
    ));
$function$;

CREATE OR REPLACE FUNCTION private.check_oldest_app()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  app record;
begin
  if new.version is null then
    new.ios := null;
    return new;
  end if;
  select * into app from private.app_store_version();
  if app.version is null then
    raise exception 'The App Store did not say which version it has';
  end if;
  if string_to_array(new.version, '.')::integer[] > string_to_array(app.version, '.')::integer[] then
    raise exception 'The App Store only has version %', app.version;
  end if;
  -- An older one may be asked for at any time, because this one is newer than that.
  if new.version = app.version and app.released_at > now() - interval '1 day' then
    raise exception 'Version % is in the App Store for less than a day', app.version;
  end if;
  new.ios := app.ios;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.competition_hours(friday date, OUT opens timestamp with time zone, OUT ends timestamp with time zone)
 RETURNS record
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select (friday + time '09:00') at time zone 'America/Chicago',
    (friday + 1 + time '20:00') at time zone 'America/Chicago';
$function$;

CREATE OR REPLACE FUNCTION private.delete_test_accounts(everyone boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  test private.test_accounts;
  deleted integer := 0;
begin
  for test in select * from private.test_accounts where everyone or ends_at <= now() loop
    begin
      -- An account that deleted itself leaves this row without its id. The job `membership-chores` deletes it.
      delete from public.memberships where account_id = test.account_id;
      delete from public.membership_gifts where email = test.email;
      delete from public.tournament_codes where account_id = test.account_id or email = test.email;
      -- All else goes with the account.
      delete from auth.users where id = test.account_id;
      delete from public.contests
      where hidden and title = 'Test competition' and testers = array[test.account_id];
      delete from private.test_accounts where account_id = test.account_id;
      deleted := deleted + 1;
    exception when others then
      raise warning 'The made-up account % is still there: %', test.email, sqlerrm;
    end;
  end loop;
  return deleted;
end;
$function$;

CREATE OR REPLACE FUNCTION private.delete_unused_accounts()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  deleted integer;
begin
  perform private.note_account_use();
  delete from auth.users
  where id in (
    select account_id from private.account_use
    where last_used < now() - interval '12 months' and not keep
  ) and not exists (
    select from public.memberships member
    where member.account_id = users.id and member.paid_until > now()
  ) and not exists (
    select from public.apple_purchases purchase
    where purchase.account_id = users.id and purchase.paid_until > now()
  );
  get diagnostics deleted = row_count;
  return deleted;
end;
$function$;

CREATE OR REPLACE PROCEDURE private.do_tutor_chores()
 LANGUAGE plpgsql
 SET search_path TO ''
AS $procedure$
begin
  delete from public.tutor_codes where sent_at < now() - interval '1 day';
  delete from public.tutor_photos where created_at < now() - interval '30 days';
end;
$procedure$;

CREATE OR REPLACE FUNCTION private.forget_gift()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.membership_gifts where email = lower(old.email);
  return old;
end;
$function$;

CREATE OR REPLACE FUNCTION private.forget_printed_lessons()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.printed_files as f
  using public.printed_tests as t, public.mathgen_models as m
  where m.id = new.model_id
    and t.id = f.test_id
    and f.file in ('lessons', 'all')
    and t.topics @> jsonb_build_array(jsonb_build_object('name', m.name));
  return null;
end $function$;

CREATE OR REPLACE FUNCTION private.forget_printed_solutions_of_code()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.printed_files as f
  using public.printed_tests as t
  where t.id = f.test_id
    and f.file <> 'test'
    and (
      t.questions @> jsonb_build_array(jsonb_build_object('made', jsonb_build_object('by', new.name)))
      or exists (
        -- Older questions name the whole trick, and its code may be in several parts.
        with recursive tricks (name) as (
          select new.name::text
          union
          select m.name::text
          from tricks as part
          join public.mathgen_models as m
            on m.code ~ '^\s*@group\s' and part.name = any (regexp_split_to_array(m.code, '\s+'))
        )
        select 1 from tricks where t.questions @> jsonb_build_array(jsonb_build_object('name', tricks.name))
      )
    );
  return null;
end $function$;

CREATE OR REPLACE FUNCTION private.forget_sign_ins()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from auth.audit_log_entries
  where payload ->> 'actor_id' = old.id::text
     or payload -> 'traits' ->> 'user_id' = old.id::text;
  return old;
end;
$function$;

CREATE OR REPLACE FUNCTION private.forget_unanswered_parents()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  deleted integer;
begin
  delete from auth.users
  where id in (select account_id from private.parent_waiting where since < now() - interval '6 days 23 hours')
    -- The week starts again with each email to a parent.
    and not exists (
      select from public.parent_requests asking
      where asking.account_id = users.id and asking.sent_at > now() - interval '6 days 23 hours'
    )
    -- Never what someone paid for or was given.
    and not exists (
      select from public.membership_of(users.id) member
      where member.free_until is not null or member.paid_until is not null
    );
  get diagnostics deleted = row_count;
  delete from public.parent_requests where sent_at < now() - interval '6 days 23 hours';
  delete from public.parent_links link
  where link.made_at < now() - interval '30 days'
    or not exists (select from private.students_of_parent(link.email));
  return deleted;
end;
$function$;

CREATE OR REPLACE FUNCTION private.has_agreed(account uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select from public.parent_permissions where account_id = account)
    or (
      exists (select from public.tournament_students where account_id = account and agreed_at is not null)
      and exists (select from public.tutor_permissions where account_id = account and terms >= 2)
    );
$function$;

CREATE OR REPLACE FUNCTION private.keep_latest_printed_files()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.printed_files as f
  using (
    select t.id,
      row_number() over (partition by t.account_id order by t.created_at desc) as of_account,
      row_number() over (order by t.created_at desc) as of_all
    from public.printed_tests as t
    where exists (select 1 from public.printed_files as x where x.test_id = t.id)
  ) as ranked
  where f.test_id = ranked.id and (ranked.of_account > 20 or ranked.of_all > 500);
  return null;
end $function$;

CREATE OR REPLACE FUNCTION private.keep_test_accounts_from_paying()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select from private.test_accounts where account_id = new.account_id)
    and (select is_on from private.membership_switch) then
    raise exception 'A made-up account can''t pay with real money';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.keep_test_accounts_out()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (
    select from public.tournament_students student
    join private.test_accounts test on test.account_id = student.account_id
    where student.id = new.student_id and not exists (
      select from public.contests contest
      where contest.id = new.contest_id and contest.hidden and test.account_id = any (contest.testers)
    )
  ) then
    raise exception 'A made-up account can''t take a competition of families';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.keep_test_accounts_quiet()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select from private.test_accounts where account_id = new.account_id) then
    new.mail_stopped_at := coalesce(new.mail_stopped_at, now());
    new.confirm_mail := coalesce(new.confirm_mail, 'none');
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.make_test_account(kinds text[] DEFAULT '{new}'::text[], grade integer DEFAULT 7, page text DEFAULT '/'::text, hours integer DEFAULT 6, label text DEFAULT ('agent-'::text || encode(gen_random_bytes(6), 'hex'::text)), site text DEFAULT 'https://numblitz.app'::text)
 RETURNS TABLE(link text, email text, account_id uuid, ends_at timestamp with time zone)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  account constant uuid := gen_random_uuid();
  -- A test address of our mail service. Its mail reaches nobody.
  address constant text := 'delivered+' || label || '@resend.dev';
  stops constant timestamptz := now() + make_interval(hours => hours);
  is_member constant boolean := kinds && '{member,history,mid_test,tutor}';
  is_signed_up constant boolean := kinds && '{signed_up,member,free,ended,history,mid_test,competition,tutor}';
  student uuid;
begin
  if not kinds <@ '{new,student,signed_up,member,free,ended,history,mid_test,competition,tutor}' then
    raise exception 'There is no such kind of account: %', kinds;
  end if;
  if 'new' = any (kinds) and is_signed_up then
    raise exception 'A new account has no student yet, so it goes with nothing else';
  end if;
  if num_nulls(kinds, grade, page, hours, label, site) > 0 then raise exception 'Nothing may be null'; end if;
  if 'competition' = any (kinds)
    and (select count(*) from private.test_accounts test where 'competition' = any (test.kinds)) >= 5 then
    raise exception 'There are already 5 accounts with competitions of their own. Delete them first';
  end if;
  if grade not between 3 and 8 then raise exception 'NumBlitz is for grades 3 to 8'; end if;
  if hours not between 2 and 24 then raise exception 'An account lasts 2 to 24 hours'; end if;
  if label !~ '^[a-z0-9-]{1,40}$' then raise exception 'A label has only a-z, 0-9 and -'; end if;

  -- First of all, so that the rules below already know it.
  insert into private.test_accounts (account_id, email, kinds, ends_at)
  values (account, address, make_test_account.kinds, stops);
  -- Like one that Supabase makes for a new address. An address that has an account is refused.
  insert into auth.users (
    instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new
  ) values (
    '00000000-0000-0000-0000-000000000000', account, 'authenticated', 'authenticated', address, now(),
    '{"provider": "email", "providers": ["email"]}', '{"email_verified": true}',
    case when 'history' = any (kinds) then now() - interval '90 days' else now() end, now(), '', '', '', ''
  );
  insert into auth.identities (
    id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(), account, 'email', account::text,
    jsonb_build_object('sub', account, 'email', address, 'email_verified', false, 'phone_verified', false),
    now(), now(), now()
  );

  if is_signed_up then
    insert into public.tournament_students (account_id, name, grade, parent_email, agreed_at)
    values (account, 'Test Student', make_test_account.grade, address, now())
    returning id into student;
    insert into public.parent_permissions (account_id, parent_email, agreed_at, confirm_mail)
    values (account, address, now(), 'none');
  end if;
  if is_signed_up or 'student' = any (kinds) then
    perform public.save_student(account, 'Test Student', make_test_account.grade);
  end if;

  if is_member and not kinds && '{free,ended}' then
    insert into public.memberships (account_id, agreed_at, status, paid_until, renews_at)
    values (account, now(), 'active', now() + interval '33 days', now() + interval '30 days');
  elsif 'ended' = any (kinds) then
    insert into public.memberships (account_id, agreed_at, status, paid_until, renews_at, ends_at)
    values (account, now() - interval '37 days', 'canceled', now() - interval '7 days',
      now() - interval '7 days', now() - interval '7 days');
  end if;
  if 'free' = any (kinds) then
    insert into public.membership_gifts (email, free_until) values (address, stops);
  end if;

  if 'history' = any (kinds) then perform private.add_test_history(account, student, make_test_account.grade); end if;
  if 'mid_test' = any (kinds) then
    insert into public.tournament_entries (student_id, subject, grade, questions, answers, seconds, started_at)
    select student, 'number_sense', make_test_account.grade, jsonb_agg(question order by n),
      jsonb_agg(question -> 'answer' order by n) filter (where n <= 12),
      jsonb_agg(case when n <= 12 then 5 else 0 end order by n), now() - interval '1 minute'
    from private.test_questions(80, 0);
  end if;
  if 'competition' = any (kinds) then
    -- With questions, or the function `contest` would make them for the next family that opens the list.
    -- Several at once are too much work for it, and that family would get an error.
    insert into public.contests
      (title, event, level, minutes, opens_at, closes_at, results_at, hidden, testers, members_only, questions)
    select 'Test competition', event, case when grade <= 5 then 'elementary' else 'middle' end, minutes, now(),
      now() + (stops - now()) / 2, now() + (stops - now()) / 2 + make_interval(mins => minutes, secs => 10),
      true, array[account], false,
      (select jsonb_agg(question order by n) from private.test_questions(amount, 9, event = 'math'))
    from (values ('number_sense', 10, 80), ('math', 40, 50)) test (event, minutes, amount);
  end if;
  if 'tutor' = any (kinds) then
    -- With a second email already sent, because this one's mail reaches nobody.
    insert into public.tutor_permissions (account_id, parent_email, terms, agreed_at, confirm_mail)
    values (account, address, 2, now(), 'none');
  end if;

  return query select private.test_account_link(address, page, site), address, account, stops;
end;
$function$;

CREATE OR REPLACE FUNCTION private.note_account_use()
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  insert into private.account_use (account_id, last_used)
  select id, greatest(
    created_at,
    last_sign_in_at,
    (select max(greatest(created_at, updated_at, refreshed_at at time zone 'utc'))
      from auth.sessions where user_id = users.id),
    (select max(created_at) from public.scores where user_id = users.id),
    (select max(entry.started_at) from public.tournament_entries entry
      join public.tournament_students student on student.id = entry.student_id
      where student.account_id = users.id)
  )
  from auth.users users
  on conflict (account_id) do update
    set last_used = greatest(account_use.last_used, excluded.last_used);
$function$;

CREATE OR REPLACE FUNCTION private.parent_of(account uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    (select parent_email from public.parent_permissions where account_id = account),
    (select parent_email from public.tutor_permissions where account_id = account),
    (select parent_email from public.tournament_students where account_id = account)
  );
$function$;

CREATE OR REPLACE FUNCTION private.require_newest_app()
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  update private.oldest_app oldest set version = app.version
  from private.app_store_version() app
  where oldest.is_automatic and oldest.version is distinct from app.version
    and app.released_at <= now() - interval '1 day';
$function$;

CREATE OR REPLACE FUNCTION private.save_no_person()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_table_name = 'users' then
    new.raw_user_meta_data := private.without_person(new.raw_user_meta_data);
  elsif tg_table_name = 'identities' then
    new.identity_data := private.without_person(new.identity_data);
  else
    -- The log of sign-ins.
    new.payload := (new.payload::jsonb - 'actor_name')::json;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.set_competition_tests(friday date, chosen text[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  opens constant timestamptz := (private.competition_hours(friday)).opens;
begin
  if friday < (now() at time zone 'America/Chicago')::date + 7 then
    raise exception 'Choose the tests at least a week before';
  end if;
  if exists (
    select from public.contests
    where opens_at = opens and testers = '{}' and not hidden and event <> all (chosen)
  ) then
    raise exception 'Families can already see a test that this takes away. Hide it first';
  end if;
  insert into private.competition_days (day, tests) values (friday, chosen)
    on conflict (day) do update set tests = excluded.tests;
  delete from public.contests
    where opens_at = opens and testers = '{}' and hidden and event <> all (chosen);
  perform private.add_competitions();
end;
$function$;

CREATE OR REPLACE FUNCTION private.stop_waiting()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from private.parent_waiting where account_id = new.account_id;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.students_of_parent(email text)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select account.id from (
    select account_id as id from public.parent_permissions where lower(parent_email) = lower(email)
    union select account_id from public.tutor_permissions where lower(parent_email) = lower(email)
    union select account_id from public.tournament_students where lower(parent_email) = lower(email)
  ) account
  -- The newest yes decides, if their addresses differ.
  where lower(private.parent_of(account.id)) = lower(students_of_parent.email);
$function$;

CREATE OR REPLACE FUNCTION private.test_account_link(address text, page text DEFAULT '/'::text, site text DEFAULT 'https://numblitz.app'::text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  account uuid := (
    select test.account_id from private.test_accounts test
    join auth.users on users.id = test.account_id and users.email = test.email
    where test.email = address and test.ends_at > now()
  );
  token text := encode(extensions.gen_random_bytes(28), 'hex');
begin
  if account is null then raise exception 'This is not a made-up account that still works'; end if;
  if page !~ '^/[A-Za-z0-9/_?=.-]*$' or page like '//%' then
    raise exception 'The page must be an address on the site, such as /progress';
  end if;
  update auth.users set recovery_token = token, recovery_sent_at = now() where id = account;
  delete from auth.one_time_tokens where user_id = account;
  insert into auth.one_time_tokens (id, user_id, token_type, token_hash, relates_to)
  values (gen_random_uuid(), account, 'recovery_token', token, address);
  return split_part(public.get_numblitz_server(), '/functions/', 1)
    || '/auth/v1/verify?type=magiclink&token=' || token || '&redirect_to=' || site
    -- The address that Supabase goes to is itself part of an address.
    || replace(replace(page, '?', '%3F'), '=', '%3D');
end;
$function$;

CREATE OR REPLACE FUNCTION private.test_questions(amount integer, variant integer, with_choices boolean DEFAULT false)
 RETURNS TABLE(n integer, question jsonb)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select n, jsonb_build_object(
    'name', name, 'question', format('$%s$', asked), 'units', '', 'rtl', false, 'any_form', false
  ) || case when with_choices then jsonb_build_object(
    'choices', (select jsonb_agg(format('$%s$', answer + (place - n % 5) * 10) order by place)
      from generate_series(0, 4) place),
    'answer', substr('ABCDE', n % 5 + 1, 1), 'written', format('$%s$', answer), 'format', 'multiplechoice'
  ) else jsonb_build_object('choices', null, 'answer', format('$%s$', answer), 'format', 'number') end
  from generate_series(1, amount) n
  cross join lateral (select 12 + (n * 7 + variant * 5) % 77 as a) number
  cross join lateral (values
    (0, 'multiplying_by_11', a || ' \times 11', a * 11),
    (1, 'squares', a || '^2', a * a),
    (2, 'multiplying_by_25', a || ' \times 25', a * 25),
    (3, 'warmup', a || ' + ' || (a + 19), a + a + 19)
  ) kind (kind, name, asked, answer)
  where kind = n % 4;
$function$;

CREATE OR REPLACE FUNCTION private.turn_off_tutor(account uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into private.tutor_turned_off (account_id) values (account) on conflict do nothing;
  delete from public.tutor_codes where account_id = account;
  delete from public.tutor_permissions where account_id = account;
  -- Their photos go with them.
  delete from public.tutor_chats where account_id = account;
  delete from public.tutor_notes where account_id = account;
end;
$function$;

CREATE OR REPLACE FUNCTION private.turn_on_tutor(account uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  delete from private.tutor_turned_off where account_id = account;
$function$;

CREATE OR REPLACE FUNCTION private.tutor_accounts_of(email text)
 RETURNS TABLE(account_id uuid, student text, account_email text, parent_email text, access text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select account.id, coalesce(student.name, profile.full_name), account.email,
    private.parent_of(account.id),
    (select found.access from public.tutor_access_of(account.id) found)
  from auth.users account
  left join public.profiles profile on profile.id = account.id
  left join public.tournament_students student on student.account_id = account.id
  left join public.tutor_permissions permission on permission.account_id = account.id
  where lower(trim(tutor_accounts_of.email)) in
    (lower(account.email), lower(student.parent_email), lower(permission.parent_email),
     lower(private.parent_of(account.id)));
$function$;

CREATE OR REPLACE FUNCTION private.use_review_code()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  given text := (select r.code from private.review_sign_ins r where r.email = new.email and r.ends_at > now());
begin
  -- As `hashOf` in the function `contest` writes it.
  if given is not null then
    new.hash := encode(extensions.digest(new.id::text || ' ' || given, 'sha256'), 'base64');
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.wait_for_parent()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select from private.parent_waiting where account_id = new.user_id) then
    raise exception 'A parent has to agree first' using errcode = 'PT403';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.without_person(given jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select given - array[
    'name', 'full_name', 'given_name', 'family_name', 'nickname', 'preferred_username',
    'user_name', 'avatar_url', 'picture'
  ];
$function$;

CREATE OR REPLACE FUNCTION public.add_tutor_cost(account uuid, cost numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  today date := (now() at time zone 'America/Chicago')::date;
begin
  if account is null then
    insert into private.tutor_test_use as used (day, dollars) values (today, cost)
    on conflict (day) do update set dollars = used.dollars + excluded.dollars;
  else
    insert into private.tutor_use as used (day, account_id, dollars) values (today, account, cost)
    on conflict (day, account_id) do update set dollars = used.dollars + excluded.dollars;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.agree_to_all(request uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  asking public.parent_requests;
begin
  select * into asking from public.parent_requests
  where id = request and sent_at > now() - interval '7 days';
  if not found then return false; end if;
  insert into public.parent_permissions (account_id, parent_email, is_adult)
  values (asking.account_id, lower(asking.email), asking.is_adult)
  on conflict (account_id) do nothing;
  delete from private.parent_waiting where account_id = asking.account_id;
  -- The new second email says all that the older ones would.
  update public.tournament_students set confirm_mail = 'none'
  where account_id = asking.account_id and confirm_mail is null;
  update public.tutor_permissions set confirm_mail = 'none'
  where account_id = asking.account_id and confirm_mail is null;
  -- Someone who typed the name and grade earlier doesn't have to again.
  insert into public.tournament_students (account_id, name, grade, parent_email, agreed_at, confirm_mail)
  select id, btrim(full_name), grade, lower(asking.email), now(), 'none'
  from public.profiles
  where id = asking.account_id and grade between 3 and 8 and char_length(btrim(full_name)) between 2 and 40
  on conflict (account_id) do nothing;
  delete from public.parent_requests where account_id = asking.account_id;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.allow_account_deletion(account uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  insert into private.allowed_deletions (account_id) values (account)
  on conflict (account_id) do update set allowed_at = now();
$function$;

CREATE OR REPLACE FUNCTION public.change_parent_email(account uuid, email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  next text := lower(btrim(change_parent_email.email));
begin
  -- Free access can hang on the old address. This account keeps it, with the address that it signs in with.
  insert into public.membership_gifts (email, free_until)
  select lower(btrim(users.email)), gift.free_until
  from auth.users users
  join public.membership_gifts gift on gift.email = lower(private.parent_of(account))
  where users.id = account and gift.free_until > now() and users.email <> ''
  on conflict on constraint membership_gifts_pkey
    do update set free_until = greatest(membership_gifts.free_until, excluded.free_until);

  -- With an empty `confirm_mail`, the new address gets a second email with a link of its own.
  update public.parent_permissions
  set parent_email = next, confirm_mail = null
  where account_id = account;
  update public.tournament_students
  set parent_email = next, mail_token = gen_random_uuid(),
    confirm_mail = case when exists (select from public.parent_permissions where account_id = account)
      then 'none' end
  where account_id = account;
  update public.tutor_permissions
  set parent_email = next,
    confirm_mail = case when exists (select from public.parent_permissions where account_id = account)
      then 'none' end
  where account_id = account;
end;
$function$;

CREATE OR REPLACE FUNCTION public.claim_competition_mail()
 RETURNS TABLE(student_id uuid, contest_id uuid, kind text, name text, parent_email text, mail_token uuid, opens_at timestamp with time zone, tests jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  switch private.competition_mail_switch;
  picked record;
begin
  -- One at a time, or two calls at once could go over the limit.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('competition_mail'));
  select * into strict switch from private.competition_mail_switch;
  if (select count(*) from public.competition_mail mail
      where mail.claimed_at >= date_trunc('day', now(), 'UTC')) >= switch.most_a_day then
    return;
  end if;

  select student.id as student, contest.id as contest, contest.opens_at as opens, due.kind
  into picked
  from public.tournament_students student
  join public.contests contest
    on not contest.hidden or student.account_id = any (contest.testers)
  cross join lateral (
    select 'results' as kind
    where now() >= contest.results_at and now() < contest.results_at + interval '2 days'
      and exists (
        select from public.tournament_entries entry
        where entry.student_id = student.id and entry.contest_id = contest.id
      )
    union all
    select 'reminder'
    where now() >= contest.opens_at - interval '2 days'
      -- Not on the day itself (in UTC, like the mail service's limit): then families need codes.
      and now() < date_trunc('day', contest.opens_at, 'UTC')
      and private.can_compete(student, contest)
      -- Nobody registers, so not everyone who may take part gets one: only new students, and those who
      -- took part lately. The mail service allows few emails a day.
      and (student.agreed_at > now() - interval '14 days'
        or exists (
          select from public.memberships member
          where member.account_id = student.account_id
            and (member.agreed_at > now() - interval '14 days'
              or (member.access_code is not null and member.created_at > now() - interval '14 days'))
        )
        or exists (
          select from public.membership_gifts gift
          where gift.email in (
              (select lower(users.email) from auth.users users where users.id = student.account_id),
              lower(private.parent_of(student.account_id))
            )
            and gift.created_at > now() - interval '14 days'
        )
        or exists (
          select from public.tournament_entries entry
          where entry.student_id = student.id and entry.contest_id is not null
            and entry.started_at > now() - interval '28 days'
        ))
  ) due
  where student.agreed_at is not null
    and student.mail_stopped_at is null
    and (switch.is_on or student.parent_email like '%@resend.dev')
    and not exists (
      select from public.competition_mail mail
      join public.contests mailed on mailed.id = mail.contest_id
      where mail.student_id = student.id and mail.kind = due.kind
        and mailed.opens_at = contest.opens_at
    )
  order by due.kind desc, student.agreed_at, student.id
  limit 1;
  if not found then return; end if;

  insert into public.competition_mail (student_id, contest_id, kind)
  values (picked.student, picked.contest, picked.kind);
  return query
    select student.id, picked.contest, picked.kind, student.name, student.parent_email,
      student.mail_token, picked.opens, (
        select jsonb_agg(
          jsonb_build_object(
            'subject', contest.event, 'closes_at', contest.closes_at, 'minutes', contest.minutes
          )
          order by contest.event desc
        )
        from public.contests contest
        where contest.opens_at = picked.opens and private.can_compete(student, contest)
      )
    from public.tournament_students student
    where student.id = picked.student;
end;
$function$;

CREATE OR REPLACE FUNCTION public.count_tutor_message(account uuid)
 RETURNS TABLE(reached text, most integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  today date := (now() at time zone 'America/Chicago')::date;
  setup private.tutor_setup;
begin
  if (select a.access from public.tutor_access_of(account) a) <> 'open' then
    return query select 'messages', 0;
    return;
  end if;
  select * into setup from private.tutor_setup;
  most := coalesce((select l.messages_a_day from private.tutor_limits l where l.account_id = account), setup.messages_a_day);
  if (select coalesce(sum(u.dollars), 0) from private.tutor_use u where u.day = today) >= setup.dollars_a_day then
    reached := 'dollars';
  else
    insert into private.tutor_use as used (day, account_id) values (today, account) on conflict do nothing;
    update private.tutor_use u set messages = u.messages + 1
    where u.day = today and u.account_id = account and u.messages < most;
    if not found then reached := 'messages'; end if;
  end if;
  return next;
end;
$function$;

CREATE OR REPLACE FUNCTION public.delete_user()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if public.my_deletion_email() is not null
    and not exists (
      select from private.allowed_deletions
      where account_id = auth.uid() and allowed_at > now() - interval '15 minutes'
    )
  then
    raise exception 'A parent has to agree' using errcode = 'PT403';
  end if;
  delete from auth.users where id = auth.uid();
end;
$function$;

CREATE OR REPLACE FUNCTION public.forget_practices(entries uuid[])
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  with gone as (
    delete from public.tournament_entries
    where id = any (entries) and contest_id is null
    returning student_id, subject, started_at, score, answers
  )
  insert into public.practice_scores (student_id, subject, taken_at, score)
  select student_id, subject, started_at, score
  from gone
  -- A test that was only opened says nothing.
  where score is not null
    and exists (select from jsonb_array_elements_text(answers) as answer where answer <> '');
$function$;

CREATE OR REPLACE FUNCTION public.get_numblitz_server()
 RETURNS text
 LANGUAGE sql
 STABLE
AS $function$
  select 'https://uhfwvrttwkpkezltxzpv.supabase.co/functions/v1/problems';
$function$;

CREATE OR REPLACE FUNCTION public.get_oldest_app()
 RETURNS TABLE(version text, ios text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select oldest.version, oldest.ios from private.oldest_app oldest where oldest.version is not null;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.health()
 RETURNS text
 LANGUAGE plpgsql
AS $function$BEGIN
RETURN 'OK';
END;$function$;

CREATE OR REPLACE FUNCTION public.may_test_tutor()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(sum(t.dollars) filter (where t.day = today.day), 0) < s.test_dollars_a_day
    and coalesce(sum(t.dollars), 0) < s.test_dollars_a_month
  from private.tutor_setup s
  cross join (select (now() at time zone 'America/Chicago')::date as day) today
  left join private.tutor_test_use t on t.day > today.day - 30
  group by s.test_dollars_a_day, s.test_dollars_a_month;
$function$;

CREATE OR REPLACE FUNCTION public.membership_of(account uuid)
 RETURNS TABLE(free_until timestamp with time zone, paid_until timestamp with time zone, is_on boolean, is_live boolean, is_owner boolean, prints_locked boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    (select max(free.until) from (
      select code.free_until as until
      from public.memberships member
      join public.access_codes code on code.code = member.access_code
      where member.account_id = account
      union all
      select gift.free_until from public.membership_gifts gift
      where gift.email in (
        select lower(users.email) from auth.users users where users.id = account
        union all
        select lower(private.parent_of(account))
      )
    ) free where free.until > now()),
    (select max(paid.until) from (
      select member.paid_until as until from public.memberships member
      where member.account_id = account
      union all
      select purchase.paid_until from public.apple_purchases purchase
      where purchase.account_id = account
    ) paid where paid.until > now()),
    case when switch.is_on
      then not exists (select from private.test_accounts test where test.account_id = account)
      else coalesce(account = any (switch.testers), false)
    end,
    switch.is_on,
    coalesce(account = any (switch.owners), false),
    switch.prints_locked
  from private.membership_switch switch;
$function$;

CREATE OR REPLACE FUNCTION public.my_deletion_email()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select email from public.my_parent_email() email where email not like 'delivered+review-%@resend.dev';
$function$;

CREATE OR REPLACE FUNCTION public.my_parent_email()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.parent_of(auth.uid()) $function$;

CREATE OR REPLACE FUNCTION public.owner_mail_to_send(mail_id uuid)
 RETURNS TABLE(address text, subject text, body text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select secret.decrypted_secret, mail.subject, mail.body
  from public.owner_mail mail
  join vault.decrypted_secrets secret on secret.name = 'owner_email'
  where mail.id = mail_id
    and mail.sent_at is null
    and mail.created_at > now() - interval '23 hours';
$function$;

CREATE OR REPLACE FUNCTION public.parent_email_of(account uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.parent_of(account) $function$;

CREATE OR REPLACE FUNCTION public.parents_page_of(email text)
 RETURNS TABLE(id uuid, name text, grade integer, topics jsonb, tests jsonb, tutor jsonb, mails boolean, is_adult boolean, pays_apple boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select account, coalesce(student.name, nullif(btrim(profile.full_name), ''), 'Student'),
    coalesce(student.grade, profile.grade)::integer,
    (
      select jsonb_build_object('all', count(*), 'done', count(*) filter (where exists (
        select from public.scores score
        where score.user_id = account and score.model_id = trick.id
          and score.type in ('practice_quiz', 'device_quiz') and (score.result ->> 'score')::numeric >= 80
      )))
      from public.mathgen_models trick
      join public.trick_pages page on page.model_id = trick.id
      where not trick.hidden and (
        coalesce(student.grade, profile.grade, 6) > 5 or page.in_elementary
        or exists (
          select from public.trick_versions version
          where version.trick = trick.name and version.elementary is not null
        )
      )
    ),
    (
      select coalesce(jsonb_agg(jsonb_build_object(
        'title', test.title, 'taken_at', test.started_at, 'score', test.score
      ) order by test.started_at desc), '[]')
      from (
        select entry.started_at, entry.score,
          case entry.subject when 'math' then 'General Math' else 'Number Sense' end
            || case when contest.id is null then ' Practice Test' else ' Competition' end as title
        from public.tournament_entries entry
        left join public.contests contest on contest.id = entry.contest_id
        where entry.student_id = student.id and entry.finished_at is not null
          -- As for the student: nothing before the results are out, and nothing that was only opened.
          and (contest.id is null or contest.results_at <= now())
          and exists (select from jsonb_array_elements_text(entry.answers) answer where answer <> '')
        order by entry.started_at desc limit 3
      ) test
    ),
    jsonb_build_object(
      'is_on', not off.is_off and yes.is_given,
      -- A parent who agreed only to competitions. The student's page of the tutor asks them first.
      'needs_yes', not off.is_off and not yes.is_given,
      'has_data', exists (select from public.tutor_chats where account_id = account)
        or exists (select from public.tutor_notes where account_id = account)
    ),
    -- Null while there is no student who could compete.
    case when student.id is not null then student.mail_stopped_at is null end,
    exists (select from public.parent_permissions yes where yes.account_id = account and yes.is_adult),
    -- Only the buyer can end that, so the page says it before deleting the account.
    exists (
      select from public.apple_purchases bought
      where bought.account_id = account and bought.status = 'active' and bought.ends_at is null
    )
  from private.students_of_parent(parents_page_of.email) account
  left join public.profiles profile on profile.id = account
  left join public.tournament_students student on student.account_id = account
  cross join lateral (
    select exists (select from private.tutor_turned_off where account_id = account) as is_off
  ) off
  cross join lateral (
    select exists (select from public.parent_permissions where account_id = account)
      or exists (select from public.tutor_permissions where account_id = account and terms >= 2) as is_given
  ) yes
  order by 2, account;
$function$;

CREATE OR REPLACE FUNCTION public.parents_to_confirm(most integer)
 RETURNS TABLE(account_id uuid, email text, name text, is_adult boolean, agreed_to text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select yes.account_id, yes.parent_email,
    coalesce(student.name, nullif(btrim(profile.full_name), '')), yes.is_adult, yes.agreed_to
  from (
    select account_id, parent_email, is_adult, 'everything' as agreed_to, agreed_at
    from public.parent_permissions where confirm_mail is null
    union all
    select account_id, parent_email, false, 'competitions', agreed_at
    from public.tournament_students where confirm_mail is null
    union all
    select account_id, parent_email, false, 'tutor', agreed_at
    from public.tutor_permissions where confirm_mail is null
  ) yes
  left join public.profiles profile on profile.id = yes.account_id
  left join public.tournament_students student on student.account_id = yes.account_id
  where yes.agreed_at < now() - interval '1 day'
  order by yes.agreed_at limit most;
$function$;

CREATE OR REPLACE FUNCTION public.parents_yes_of(account uuid, marks boolean DEFAULT false)
 RETURNS TABLE(agreed boolean, parent_email text, account_email text, is_new boolean, waits boolean, request uuid, asked text, is_adult boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  made timestamptz := (select created_at from auth.users where id = account);
begin
  if marks and made > now() - interval '1 day' and private.parent_of(account) is null
    and not exists (select from public.scores where user_id = account)
  then
    insert into private.parent_waiting (account_id) values (account) on conflict do nothing;
  end if;
  return query
    select private.has_agreed(account), private.parent_of(account),
      (select lower(users.email) from auth.users users where users.id = account),
      coalesce(made > now() - interval '1 day', false),
      exists (select from private.parent_waiting waiting where waiting.account_id = account),
      latest.id, latest.email,
      coalesce(
        (select yes.is_adult from public.parent_permissions yes where yes.account_id = account),
        latest.is_adult, false
      )
    from (select 1) one
    left join lateral (
      select asking.id, asking.email, asking.is_adult from public.parent_requests asking
      where asking.account_id = account and asking.sent_at > now() - interval '7 days'
      order by asking.sent_at desc limit 1
    ) latest on true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_student(account uuid, name text, grade integer)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  update public.profiles
  set full_name = save_student.name, grade = save_student.grade
  where id = account;
  update public.tournament_students
  set name = save_student.name, grade = save_student.grade
  where account_id = account;
  insert into public.tournament_students (account_id, name, grade, parent_email, agreed_at, confirm_mail)
  select account_id, save_student.name, save_student.grade, parent_email, agreed_at, 'none'
  from public.parent_permissions where account_id = account
  on conflict (account_id) do nothing;
$function$;

CREATE OR REPLACE FUNCTION public.send_feedback(message text, page text, app text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  words text := btrim(left(send_feedback.message, 1000), E' \t\r\n');
begin
  if coalesce(words, '') = '' then
    raise exception 'Nothing is written' using errcode = 'PT400';
  end if;
  -- Nobody can fill the database with it.
  if (select count(*) from private.feedback where created_at > now() - interval '1 day') >= 500 then
    raise exception 'Too much feedback today' using errcode = 'PT429';
  end if;
  words := regexp_replace(words, '[^\s@]+@[^\s@]+\.[^\s@]+', '(email)', 'g');
  words := regexp_replace(words, '(\+?1[-. ]?)?(\(\d{3}\) ?|\m\d{3}[-. ])\d{3}[-. ]\d{4}\M', '(phone)', 'g');
  insert into private.feedback (message, page, app)
  values (
    left(words, 1000),
    left(split_part(split_part(coalesce(send_feedback.page, ''), '?', 1), '#', 1), 200),
    left(coalesce(send_feedback.app, ''), 40)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.send_website_error(message text, stack text, page text, browser text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  words text := left(coalesce(send_website_error.message, ''), 2000);
  places text;
begin
  words := regexp_replace(words, '"[^"]*("|$)', '(text)', 'g');
  words := regexp_replace(words, '[^\s@]+@[^\s@]+', '(email)', 'g');
  words := regexp_replace(words, '[?#][^\s]*[=&][^\s]*', '', 'g');
  words := regexp_replace(words, '[\w-]{24,}', '(id)', 'g');
  words := regexp_replace(words, '\d[\d\s().-]{5,}\d', '(number)', 'g');
  words := left(btrim(words, E' \t\r\n'), 300);

  select string_agg(place[1], E'\n') into places
  from (
    select place
    from regexp_matches(
      left(coalesce(send_website_error.stack, ''), 20000),
      '/_expo/static/js/web/([\w.-]{1,80}\.js(?::\d{1,9}){0,2})', 'g'
    ) with ordinality as found (place, at)
    order by at
    limit 10
  ) as first_places;
  if places is null then
    return;
  end if;

  if (select count(*) from private.website_errors as e
      where e.created_at > now() - interval '1 day') >= 500
    or (select count(*) from private.website_errors as e
      where e.created_at > now() - interval '1 day' and e.message = words) >= 20
  then
    return;
  end if;

  insert into private.website_errors (message, places, page, browser)
  values (
    words,
    places,
    left(regexp_replace(
      split_part(split_part(coalesce(send_website_error.page, ''), '?', 1), '#', 1),
      '/(\d+|[0-9a-f-]{24,})(?=/|$)', '/(id)', 'g'
    ), 200),
    coalesce(substring(send_website_error.browser from '^[A-Za-z]+/\d+(?: [A-Za-z ]+)?$'), '')
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_tutor(account uuid, is_on boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if is_on then
    delete from private.tutor_turned_off where account_id = account;
  else
    insert into private.tutor_turned_off (account_id) values (account) on conflict do nothing;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.take_device_scores(best jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  account uuid := (select auth.uid());
begin
  if account is null or jsonb_typeof(best) is distinct from 'object'
    or exists (select from private.parent_waiting where account_id = account)
    or not exists (
      select from auth.users
      where id = account and (
        -- New means: this is the first time anyone signed in to it,
        last_sign_in_at < created_at + interval '5 minutes'
        -- or nobody could save anything in it until now.
        or (
          exists (
            select from public.parent_permissions
            where account_id = account and agreed_at < created_at + interval '8 days'
              and agreed_at > now() - interval '8 days'
          )
          and not exists (select from public.scores where user_id = account and type <> 'device_quiz')
        )
      )
    )
  then
    return false;
  end if;
  -- Only the score is known, not the problems, so these are not in the list of quizzes.
  insert into public.scores (user_id, model_id, type, result)
  select account, trick.id, 'device_quiz', json_build_object('score', one.score::numeric)
  from jsonb_each_text(best) one (trick_id, score)
  join public.mathgen_models trick on trick.id::text = one.trick_id
  where one.score ~ '^(100|\d{1,2}(\.\d{1,20})?)$'
    -- The device asks again if the answer got lost.
    and not exists (
      select from public.scores
      where user_id = account and model_id = trick.id and type = 'device_quiz'
    );
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.take_review_note(note_id uuid)
 RETURNS TABLE(note text, account text, password text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  delete from private.review_notes found where found.id = note_id and found.ends_at > now()
  returning found.note, found.account, found.password;
$function$;

CREATE OR REPLACE FUNCTION public.try_parent_request(account uuid, request uuid)
 RETURNS TABLE(hash text, email text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.parent_requests asking set tries = asking.tries + 1
  where asking.id = request and asking.account_id = account and asking.tries < 5
    and asking.sent_at > now() - interval '7 days'
  returning asking.hash, asking.email;
$function$;

CREATE OR REPLACE FUNCTION public.try_tutor_code(account uuid, code uuid)
 RETURNS TABLE(hash text, email text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.tutor_codes sent set tries = sent.tries + 1
  where sent.id = code and sent.account_id = account and sent.tries < 5
    and sent.sent_at > now() - interval '15 minutes'
  returning sent.hash, sent.email;
$function$;

CREATE OR REPLACE FUNCTION public.tutor_access_of(account uuid, counts_payment boolean DEFAULT true)
 RETURNS TABLE(access text, parent_email text, name text, teacher text, instructions text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select found.access, private.parent_of(account),
    nullif(split_part(trim(coalesce(student.name, (select p.full_name from public.profiles p where p.id = account))), ' ', 1), ''),
    case when found.access = 'open' then setup.teacher end,
    case when found.access = 'open' then setup.instructions end
  from private.tutor_setup setup
  left join public.tournament_students student on student.account_id = account
  cross join lateral (select case
    when not exists (
      select from public.membership_of(account) member
      where member.free_until is not null or (counts_payment and member.paid_until is not null)
    ) then 'member'
    when exists (select from private.tutor_turned_off off where off.account_id = account) then 'off'
    when not exists (
      select from public.tutor_permissions permission
      where permission.account_id = account and permission.terms >= 2
    ) and not exists (
      select from public.parent_permissions yes where yes.account_id = account
    ) then 'permission'
    else 'open'
  end as access) found;
$function$;

CREATE OR REPLACE FUNCTION public.tutor_setup_for(pass uuid)
 RETURNS TABLE(teacher text, instructions text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select setup.teacher, setup.instructions
  from private.tutor_setup setup, private.tutor_passes passes
  where passes.id = pass and passes.made_at > now() - interval '1 day';
$function$;

CREATE OR REPLACE FUNCTION public.use_access_code(account uuid, given text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  member public.memberships;
  code public.access_codes;
begin
  insert into public.memberships (account_id) values (account) on conflict do nothing;
  select * into strict member from public.memberships where account_id = account for update;
  if member.tried_at is null or member.tried_at <= now() - interval '1 day' then
    member.code_tries := 0;
  end if;
  if member.code_tries >= 10 then return 'wait'; end if;

  -- Locked, so that two students can't both take the last place.
  select * into code from public.access_codes where access_codes.code = given and not off for update;
  if not found then
    update public.memberships
    set code_tries = member.code_tries + 1,
      tried_at = case when member.code_tries = 0 then now() else tried_at end
    where id = member.id;
    return 'wrong';
  end if;
  if code.free_until <= now() then return 'ended'; end if;
  if member.access_code is distinct from code.code then
    if (select count(*) from public.memberships where access_code = code.code) >= code.places then
      return 'full';
    end if;
    update public.memberships set access_code = code.code where id = member.id;
  end if;
  return 'used';
end;
$function$;

create view private.tutor_spending as
 SELECT days.day,
    days.messages,
    days.students,
    days.tests,
    sum((days.students + days.tests)) OVER (ORDER BY days.day RANGE BETWEEN '29 days'::interval PRECEDING AND CURRENT ROW) AS dollars_in_30_days
   FROM ( SELECT each_use.day,
            sum(each_use.messages) AS messages,
            sum(each_use.students) AS students,
            sum(each_use.tests) AS tests
           FROM ( SELECT tutor_use.day,
                    tutor_use.messages,
                    tutor_use.dollars AS students,
                    0 AS tests
                   FROM private.tutor_use
                UNION ALL
                 SELECT tutor_test_use.day,
                    0,
                    0,
                    tutor_test_use.dollars
                   FROM private.tutor_test_use) each_use
          GROUP BY each_use.day) days;

create view public.models_top_practice_quiz_scores_view with (security_invoker=true) as
 SELECT _.user_id,
    _.model_id,
    (array_agg(_.score ORDER BY _.score DESC))[:3] AS topscores
   FROM ( SELECT scores.user_id,
            scores.model_id,
            ((scores.result ->> 'score'::text))::double precision AS score
           FROM scores
          WHERE (scores.type = ANY (ARRAY['practice_quiz'::text, 'device_quiz'::text]))) _
  GROUP BY _.user_id, _.model_id;

create view public.tricks_view as
 SELECT models.id,
    models.name,
    models.category_name,
    pages.title,
    pages.family,
    pages."order",
    pages.example,
    pages.typing,
    pages.lesson,
    ( SELECT
                CASE
                    WHEN (pages.in_elementary OR (count(versions.elementary) > 0)) THEN 'main'::text
                    ELSE NULL::text
                END AS "case"
           FROM trick_versions versions
          WHERE (versions.trick = models.name)) AS elementary,
    jsonb_build_object('find', (pages.lesson -> 'find'::text), 'tabs', ( SELECT jsonb_agg(jsonb_build_object('label', (parts.section -> 'label'::text), 'find', (parts.section -> 'find'::text), 'problem', (parts.section -> 'problem'::text)) ORDER BY parts.place) AS jsonb_agg
           FROM jsonb_array_elements((pages.lesson -> 'sections'::text)) WITH ORDINALITY parts(section, place))) AS topics,
    (pages.lesson ->> 'inside'::text) AS inside,
    pages.timed,
    pages.section,
    pages.short,
    (pages.for_members AND ( SELECT membership_switch.topics_locked
           FROM private.membership_switch)) AS for_members,
    pages.searched,
    ( SELECT jsonb_agg(jsonb_build_object('name', others.name, 'category_name', others.category_name, 'title', other_pages.title) ORDER BY (array_position(pages.related, others.name))) AS jsonb_agg
           FROM (mathgen_models others
             JOIN trick_pages other_pages ON ((other_pages.model_id = others.id)))
          WHERE ((others.name = ANY (pages.related)) AND (NOT others.hidden))) AS related,
    ( SELECT jsonb_build_object('title', families.display_name, 'tab', families.tab) AS jsonb_build_object
           FROM trick_families families
          WHERE (families.name = pages.family)) AS drawer
   FROM (mathgen_models models
     JOIN trick_pages pages ON ((pages.model_id = models.id)))
  WHERE (NOT models.hidden);

CREATE TRIGGER save_no_person BEFORE INSERT OR UPDATE OF payload ON auth.audit_log_entries FOR EACH ROW EXECUTE FUNCTION private.save_no_person();
CREATE TRIGGER save_no_person BEFORE INSERT OR UPDATE OF identity_data ON auth.identities FOR EACH ROW EXECUTE FUNCTION private.save_no_person();
CREATE TRIGGER forget_gift BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION private.forget_gift();
CREATE TRIGGER forget_sign_ins BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION private.forget_sign_ins();
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user();
CREATE TRIGGER save_no_person BEFORE INSERT OR UPDATE OF raw_user_meta_data ON auth.users FOR EACH ROW EXECUTE FUNCTION private.save_no_person();
CREATE TRIGGER check_oldest_app BEFORE INSERT OR UPDATE ON private.oldest_app FOR EACH ROW EXECUTE FUNCTION private.check_oldest_app();
CREATE TRIGGER forget_printed_solutions AFTER UPDATE OF code ON public.mathgen_models FOR EACH ROW WHEN ((new.code IS DISTINCT FROM old.code)) EXECUTE FUNCTION private.forget_printed_solutions_of_code();
CREATE TRIGGER keep_test_accounts_from_paying BEFORE INSERT OR UPDATE OF customer ON public.memberships FOR EACH ROW WHEN ((new.customer IS NOT NULL)) EXECUTE FUNCTION private.keep_test_accounts_from_paying();
CREATE TRIGGER keep_latest_printed_files AFTER INSERT ON public.printed_files FOR EACH STATEMENT EXECUTE FUNCTION private.keep_latest_printed_files();
CREATE TRIGGER wait_for_parent BEFORE INSERT ON public.scores FOR EACH ROW EXECUTE FUNCTION private.wait_for_parent();
CREATE TRIGGER use_review_code BEFORE INSERT ON public.tournament_codes FOR EACH ROW EXECUTE FUNCTION private.use_review_code();
CREATE TRIGGER keep_test_accounts_out BEFORE INSERT OR UPDATE OF contest_id, student_id ON public.tournament_entries FOR EACH ROW WHEN ((new.contest_id IS NOT NULL)) EXECUTE FUNCTION private.keep_test_accounts_out();
CREATE TRIGGER keep_test_accounts_quiet BEFORE INSERT OR UPDATE ON public.tournament_students FOR EACH ROW WHEN (((new.mail_stopped_at IS NULL) OR (new.confirm_mail IS NULL))) EXECUTE FUNCTION private.keep_test_accounts_quiet();
CREATE TRIGGER stop_waiting AFTER INSERT OR UPDATE OF agreed_at ON public.tournament_students FOR EACH ROW WHEN ((new.agreed_at IS NOT NULL)) EXECUTE FUNCTION private.stop_waiting();
CREATE TRIGGER forget_printed_lessons AFTER UPDATE OF lesson, title ON public.trick_pages FOR EACH ROW WHEN (((new.lesson IS DISTINCT FROM old.lesson) OR (new.title IS DISTINCT FROM old.title))) EXECUTE FUNCTION private.forget_printed_lessons();
CREATE TRIGGER stop_waiting AFTER INSERT OR UPDATE OF agreed_at ON public.tutor_permissions FOR EACH ROW WHEN ((new.agreed_at IS NOT NULL)) EXECUTE FUNCTION private.stop_waiting();

create policy "Anyone can read how to reach us" on public.contact as permissive for select to public using (true);
create policy "Contests are public once shown." on public.contests as permissive for select to public using ((NOT hidden));
create policy "Users can view own profile." on public.profiles as permissive for select to public using ((( SELECT auth.uid() AS uid) = id));
create policy "Enable insert for users based on user_id" on public.scores as permissive for insert to public with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Enable users to view their own data only" on public.scores as permissive for select to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Anyone can read trick families" on public.trick_families as permissive for select to anon, authenticated using (true);

revoke all on all tables in schema public, private from public, anon, authenticated, service_role;
revoke all on all sequences in schema public, private from public, anon, authenticated, service_role;
revoke all on all routines in schema public, private from public, anon, authenticated, service_role;

grant delete, insert, references, select, trigger, truncate, update on public.access_codes to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.apple_purchases to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.competition_mail to service_role;
grant select on public.contact to anon;
grant select on public.contact to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.contact to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.contests to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.custom_quiz_entries to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.custom_quizzes to service_role;
grant select on public.mathgen_models to anon;
grant select on public.mathgen_models to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.mathgen_models to service_role;
grant select on sequence public.mathgen_models_id_seq to anon;
grant select on sequence public.mathgen_models_id_seq to authenticated;
grant select, update, usage on sequence public.mathgen_models_id_seq to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.membership_gifts to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.memberships to service_role;
grant select on public.models_top_practice_quiz_scores_view to anon;
grant select on public.models_top_practice_quiz_scores_view to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.models_top_practice_quiz_scores_view to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.owner_mail to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.parent_links to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.parent_permissions to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.parent_requests to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.practice_scores to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.printed_files to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.printed_tests to service_role;
grant select on public.profiles to anon;
grant select on public.profiles to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.profiles to service_role;
grant select on public.scores to anon;
grant delete, insert, references, select, trigger, truncate, update on public.scores to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.scores to service_role;
grant select on sequence public.scores_id_seq to anon;
grant select, update, usage on sequence public.scores_id_seq to authenticated;
grant select, update, usage on sequence public.scores_id_seq to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.stripe_setup to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.tournament_codes to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.tournament_entries to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.tournament_students to service_role;
grant select on public.trick_families to anon;
grant select on public.trick_families to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.trick_families to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.trick_pages to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.trick_search to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.trick_versions to service_role;
grant select on public.tricks_view to anon;
grant select on public.tricks_view to authenticated;
grant delete, insert, references, select, trigger, truncate, update on public.tricks_view to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.tutor_chats to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.tutor_codes to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.tutor_notes to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.tutor_permissions to service_role;
grant delete, insert, references, select, trigger, truncate, update on public.tutor_photos to service_role;

grant select (id) on public.contests to anon;
grant select (id) on public.contests to authenticated;
grant select (title) on public.contests to anon;
grant select (title) on public.contests to authenticated;
grant select (event) on public.contests to anon;
grant select (event) on public.contests to authenticated;
grant select (level) on public.contests to anon;
grant select (level) on public.contests to authenticated;
grant select (minutes) on public.contests to anon;
grant select (minutes) on public.contests to authenticated;
grant select (opens_at) on public.contests to anon;
grant select (opens_at) on public.contests to authenticated;
grant select (closes_at) on public.contests to anon;
grant select (closes_at) on public.contests to authenticated;
grant select (results_at) on public.contests to anon;
grant select (results_at) on public.contests to authenticated;
grant select (members_only) on public.contests to anon;
grant select (members_only) on public.contests to authenticated;

grant execute on function private.forget_gift() to public;
grant execute on function private.save_no_person() to public;
grant execute on function private.without_person(given jsonb) to public;
grant execute on function public.add_tutor_cost(account uuid, cost numeric) to service_role;
grant execute on function public.agree_to_all(request uuid) to service_role;
grant execute on function public.allow_account_deletion(account uuid) to service_role;
grant execute on function public.change_parent_email(account uuid, email text) to service_role;
grant execute on function public.claim_competition_mail() to service_role;
grant execute on function public.count_tutor_message(account uuid) to service_role;
grant execute on function public.delete_user() to public;
grant execute on function public.delete_user() to anon;
grant execute on function public.delete_user() to authenticated;
grant execute on function public.delete_user() to service_role;
grant execute on function public.forget_practices(entries uuid[]) to service_role;
grant execute on function public.get_numblitz_server() to public;
grant execute on function public.get_numblitz_server() to anon;
grant execute on function public.get_numblitz_server() to authenticated;
grant execute on function public.get_numblitz_server() to service_role;
grant execute on function public.get_oldest_app() to anon;
grant execute on function public.get_oldest_app() to authenticated;
grant execute on function public.get_oldest_app() to service_role;
grant execute on function public.handle_new_user() to public;
grant execute on function public.handle_new_user() to anon;
grant execute on function public.handle_new_user() to authenticated;
grant execute on function public.handle_new_user() to service_role;
grant execute on function public.health() to public;
grant execute on function public.health() to anon;
grant execute on function public.health() to authenticated;
grant execute on function public.health() to service_role;
grant execute on function public.may_test_tutor() to service_role;
grant execute on function public.membership_of(account uuid) to service_role;
grant execute on function public.my_deletion_email() to authenticated;
grant execute on function public.my_deletion_email() to service_role;
grant execute on function public.my_parent_email() to authenticated;
grant execute on function public.my_parent_email() to service_role;
grant execute on function public.owner_mail_to_send(mail_id uuid) to service_role;
grant execute on function public.parent_email_of(account uuid) to service_role;
grant execute on function public.parents_page_of(email text) to service_role;
grant execute on function public.parents_to_confirm(most integer) to service_role;
grant execute on function public.parents_yes_of(account uuid, marks boolean) to service_role;
grant execute on function public.save_student(account uuid, name text, grade integer) to service_role;
grant execute on function public.send_feedback(message text, page text, app text) to anon;
grant execute on function public.send_feedback(message text, page text, app text) to authenticated;
grant execute on function public.send_feedback(message text, page text, app text) to service_role;
grant execute on function public.send_website_error(message text, stack text, page text, browser text) to anon;
grant execute on function public.send_website_error(message text, stack text, page text, browser text) to authenticated;
grant execute on function public.send_website_error(message text, stack text, page text, browser text) to service_role;
grant execute on function public.set_tutor(account uuid, is_on boolean) to service_role;
grant execute on function public.take_device_scores(best jsonb) to authenticated;
grant execute on function public.take_device_scores(best jsonb) to service_role;
grant execute on function public.take_review_note(note_id uuid) to anon;
grant execute on function public.take_review_note(note_id uuid) to service_role;
grant execute on function public.try_parent_request(account uuid, request uuid) to service_role;
grant execute on function public.try_tutor_code(account uuid, code uuid) to service_role;
grant execute on function public.tutor_access_of(account uuid, counts_payment boolean) to service_role;
grant execute on function public.tutor_setup_for(pass uuid) to service_role;
grant execute on function public.use_access_code(account uuid, given text) to service_role;

alter default privileges for role postgres in schema public grant execute on functions to anon;
alter default privileges for role postgres in schema public grant execute on functions to authenticated;
alter default privileges for role postgres in schema public grant execute on functions to service_role;
alter default privileges for role postgres in schema public grant select, update, usage on sequences to anon;
alter default privileges for role postgres in schema public grant select, update, usage on sequences to authenticated;
alter default privileges for role postgres in schema public grant select, update, usage on sequences to service_role;
alter default privileges for role postgres in schema public grant delete, insert, references, select, trigger, truncate, update on tables to anon;
alter default privileges for role postgres in schema public grant delete, insert, references, select, trigger, truncate, update on tables to authenticated;
alter default privileges for role postgres in schema public grant delete, insert, references, select, trigger, truncate, update on tables to service_role;

comment on column public.profiles.full_name is 'The student, as typed by whoever uses the account.';
comment on column public.tournament_entries.contest_id is 'Null for a practice test. The Edge Function `contest` keeps only the latest 10 of each subject for each student.';
comment on column public.tournament_entries.seconds is 'Seconds for each question, in order. Empty for tests from before December 27, 2026, or from older apps.';
comment on column public.trick_pages.example is 'The problem on the trick''s tile, such as 37 × 5';
comment on column public.trick_pages.lesson is 'The explanation. Its form is Lesson in lib/trickPage.ts of numblitz-app, and its source is in content/lessons there';
comment on column public.trick_pages.typing is 'Where typing starts, by problem name, with * for all others: left-to-right, right-to-left or two-parts';
comment on column public.trick_search.rules is 'A list of SearchRule, see supabase/functions/problems/search.ts of numblitz-server';
comment on column public.trick_versions.elementary_chance is 'How often elementary tests ask it, compared with 100, the usual chance. Null is 100.';
comment on column public.trick_versions.elementary_math is 'The first and last question of a general math test of elementary school that it suits, or null if it is never there.';
comment on column public.trick_versions.elementary_math_chance is 'How often general math tests of elementary school ask it, compared with 100, the usual chance. Null is 100.';
comment on column public.trick_versions.elementary_quiz is 'For quizzes of elementary school only: the first and last of 80 questions where its problems would suit a test. Wins over elementary.';
comment on column public.trick_versions.ideas is 'What a student would call "that one again". A test asks an idea only once or twice, whichever tricks ask it.';
comment on column public.trick_versions.math is 'The first and last question of a general math test of middle school that it suits, or null if it is never there.';
comment on column public.trick_versions.math_chance is 'How often general math tests of middle school ask it, compared with 100, the usual chance. Null is 100.';
comment on column public.trick_versions.middle_chance is 'How often middle school tests ask it, compared with 100, the usual chance. Null is 100.';
comment on table public.practice_scores is 'Practice tests whose questions and answers are deleted. Only the Edge Function contest reads it.';
comment on table public.tournament_students is 'Children in tournaments. Delete a row to delete everything we keep about one.';
comment on table public.trick_versions is 'Private, like the tricks'' code: which problems of each trick go where on a tournament test.';

select cron.schedule('add-competitions', '10 11 * * 0-4', 'select private.add_competitions()');
select cron.schedule('competition-mail', '7 * * * *', '
  select extensions.http_set_curlopt(''CURLOPT_TIMEOUT_MS'', ''60000'');
  select status from extensions.http_post(''https://uhfwvrttwkpkezltxzpv.supabase.co/functions/v1/contest/mail'', ''{}'', ''application/json'');
');
select cron.schedule('contest-chores', '37 * * * *', '
  select extensions.http_set_curlopt(''CURLOPT_TIMEOUT_MS'', ''60000'');
  select status from extensions.http_get(''https://uhfwvrttwkpkezltxzpv.supabase.co/functions/v1/contest'');
');
select cron.schedule('delete-old-feedback', '25 10 * * *', 'delete from private.feedback where created_at < now() - interval ''90 days''');
select cron.schedule('delete-old-website-errors', '27 10 * * *', 'delete from private.website_errors where created_at < now() - interval ''30 days''');
select cron.schedule('delete-test-accounts', '42 * * * *', 'select private.delete_test_accounts()');
select cron.schedule('delete-unused-accounts', '15 10 * * *', 'select private.delete_unused_accounts()');
select cron.schedule('forget-unanswered-parents', '52 * * * *', 'select private.forget_unanswered_parents()');
select cron.schedule('make-tests', '17 * * * *', '
  select extensions.http_set_curlopt(''CURLOPT_TIMEOUT_MS'', ''60000'');
  select status from extensions.http_post(''https://uhfwvrttwkpkezltxzpv.supabase.co/functions/v1/contest/make'', ''{}'', ''application/json'');
');
select cron.schedule('membership-chores', '22 * * * *', '
  select extensions.http_set_curlopt(''CURLOPT_TIMEOUT_MS'', ''60000'');
  select status from extensions.http_post(''https://uhfwvrttwkpkezltxzpv.supabase.co/functions/v1/membership/chores'', ''{}'', ''application/json'');
');
select cron.schedule('require-newest-app', '40 * * * *', 'select private.require_newest_app()');
select cron.schedule('tutor-chores', '47 * * * *', 'call private.do_tutor_chores()');

insert into private.competition_mail_switch default values;
insert into private.membership_switch default values;
insert into private.oldest_app default values;
