-- To undo: first deploy `contest` and `tutor` from before `may_email`, then
--          select cron.unschedule('forget-email-counts');
--          drop function public.may_email(text); drop table private.email_counts;

create table private.email_counts (
  day date not null,
  connection text not null check (char_length(connection) <= 64),
  asked integer not null,
  primary key (day, connection)
);
alter table private.email_counts enable row level security;
revoke all on private.email_counts from public, anon, authenticated;

create function public.may_email(connection text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  today constant date := (now() at time zone 'UTC')::date;
  everyone integer;
  mine integer;
begin
  -- Or else many requests at the same moment would all see the same count.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('may_email'));
  select coalesce(sum(counts.asked), 0), coalesce(sum(counts.asked) filter (where counts.connection = may_email.connection), 0)
    into everyone, mine
    from private.email_counts counts where counts.day = today;
  everyone := everyone + (
    select count(*) from public.competition_mail mail where mail.claimed_at >= date_trunc('day', now(), 'UTC')
  );
  -- The mail service sends 100 a day until midnight UTC. The last 30 are for connections that asked for few.
  if everyone >= 70 and mine >= 5 then
    return false;
  end if;
  insert into private.email_counts as counts (day, connection, asked)
    values (today, may_email.connection, 1)
    on conflict on constraint email_counts_pkey do update set asked = counts.asked + 1;
  return true;
end;
$$;
revoke all on function public.may_email(text) from public, anon, authenticated;
grant execute on function public.may_email(text) to service_role;

select cron.schedule(
  'forget-email-counts',
  '5 * * * *',
  $$delete from private.email_counts where day < (now() at time zone 'UTC')::date$$
);
