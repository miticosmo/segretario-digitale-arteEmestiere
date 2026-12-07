-- Su Supabase i ruoli API hanno i privilegi sulle tabelle di public; la protezione la fa la RLS.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
