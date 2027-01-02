alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;

revoke select on public.mathgen_models from anon, authenticated;
revoke select on sequence public.mathgen_models_id_seq, public.scores_id_seq from anon;
revoke select on sequence public.mathgen_models_id_seq from authenticated;
revoke update, delete, truncate, references, trigger on public.scores from authenticated;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.delete_user() from public, anon;
