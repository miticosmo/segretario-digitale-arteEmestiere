-- Test della migrazione 0002. Ogni blocco verifica un comportamento; il primo errore ferma tutto (ON_ERROR_STOP).
\set QUIET on
\o /dev/null
-- Dati: un'azienda, due membri (owner e user), un estraneo
insert into auth.users values ('11111111-1111-1111-1111-111111111111','owner@test'),
                              ('22222222-2222-2222-2222-222222222222','dip@test'),
                              ('33333333-3333-3333-3333-333333333333','estraneo@test');
insert into organizations(id, name) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Impresa di prova');
insert into memberships(org_id, user_id, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111','owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','22222222-2222-2222-2222-222222222222','member');

-- helper: esegue come utente autenticato
create function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create function pg_temp.expect_error(sql text, pattern text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm !~* pattern then raise exception 'ERRORE ATTESO "%" ma ottenuto: %', pattern, sqlerrm; end if;
    raise notice '  ✓ rifiutato: %', left(sqlerrm, 90); return;
  end;
  raise exception 'ATTESO UN RIFIUTO per: %', sql;
end $$;

-- ===== A. registro estrazioni =====
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into extraction_runs(org_id, user_id, transcript, valid, prompt_version, model)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','22222222-2222-2222-2222-222222222222','prova',true,'t','m');
\echo '  ✓ un membro registra una estrazione a proprio nome'
insert into extraction_runs(org_id, transcript, valid, prompt_version, model)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','senza user_id: default auth.uid()',true,'t','m');
\echo '  ✓ user_id omesso = utente autenticato (default)'
select pg_temp.expect_error($$insert into extraction_runs(org_id, user_id, transcript, valid, prompt_version, model)
  values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111','falso',true,'t','m')$$, 'row-level security');
select pg_temp.expect_error($$insert into feedback(org_id, user_id, rating) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','11111111-1111-1111-1111-111111111111','ottimo')$$, 'row-level security');
insert into feedback(org_id, rating) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','discreto');
\echo '  ✓ feedback a proprio nome accettato'
reset role;
select pg_temp.expect_error($$update extraction_runs set transcript = 'alterato'$$, 'non si modifica');
select pg_temp.expect_error($$update feedback set rating = 'ottimo'$$, 'non si modifica');

-- ===== B. ai_usage =====
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
do $$ declare o int; u int; begin
  select org_count, user_count into o, u from ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
  if o <> 2 or u <> 2 then raise exception 'ai_usage atteso 2/2, ottenuto %/%', o, u; end if;
  if (select count(*) from extraction_runs) <> 0 then raise exception 'un utente non admin non deve leggere le trascrizioni'; end if;
end $$;
\echo '  ✓ ai_usage conta 2 estrazioni; il dipendente non legge le trascrizioni'
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ declare o int; u int; begin
  select org_count, user_count into o, u from ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
  if o <> 2 or u <> 0 then raise exception 'owner: atteso 2/0, ottenuto %/%', o, u; end if;
end $$;
\echo '  ✓ conteggio per utente separato da quello dell''azienda'
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.expect_error($$select * from ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$, 'not a member');
reset role; set role anon;
select pg_temp.expect_error($$select * from ai_usage('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$, 'permission denied');
select pg_temp.expect_error($$select next_quote_number('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$, 'permission denied');
reset role;

-- ===== C. preventivi =====
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into quotes(id, org_id, client, subtotal_cents) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{"nome":"Cliente di prova"}',10000);
insert into quote_items(quote_id, position, descr, unit, qty, price_cents) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',1,'Tinteggiatura','Mq',100,720);
update quote_items set qty = 120 where quote_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
update quotes set subtotal_cents = 86400, sent_at = now() where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
do $$ begin if (select sent_at from quotes where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb') is not null
  then raise exception 'sent_at su una bozza deve restare vuoto'; end if; end $$;
\echo '  ✓ la bozza si modifica liberamente; sent_at non si può forzare'
select pg_temp.expect_error($$update quotes set status='inviato' where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'senza numero');
update quotes set number = next_quote_number('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
update quotes set status = 'inviato' where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
do $$ begin if (select sent_at from quotes where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb') is null
  then raise exception 'sent_at deve essere impostato all''invio'; end if; end $$;
\echo '  ✓ invio con numero: sent_at impostato dal database'
select pg_temp.expect_error($$update quotes set subtotal_cents = 1 where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'non si modifica');
select pg_temp.expect_error($$update quotes set client = '{"nome":"Altro"}' where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'non si modifica');
select pg_temp.expect_error($$update quotes set sent_at = now() - interval '1 year' where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'non si modifica');
select pg_temp.expect_error($$update quotes set status = 'bozza' where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'non ammesso');
select pg_temp.expect_error($$update quote_items set price_cents = 1 where quote_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'non si modificano');
select pg_temp.expect_error($$insert into quote_items(quote_id, position, descr, unit) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',2,'Aggiunta','Mq')$$, 'non si modificano');
select pg_temp.expect_error($$delete from quote_items where quote_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'non si modificano');
select pg_temp.expect_error($$delete from quotes where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'non si può eliminare');
update quotes set pdf_path = 'preventivi/2026-001.pdf' where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
\echo '  ✓ il PDF si allega una volta dopo l''invio'
select pg_temp.expect_error($$update quotes set pdf_path = 'altro.pdf' where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'non si sostituisce');
update quotes set status = 'accettato' where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
\echo '  ✓ inviato → accettato consentito'
select pg_temp.expect_error($$update quotes set status = 'rifiutato' where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'non ammesso');
-- una bozza si elimina, voci comprese (cascata)
insert into quotes(id, org_id) values ('cccccccc-cccc-cccc-cccc-cccccccccccc','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
insert into quote_items(quote_id, position, descr, unit) values ('cccccccc-cccc-cccc-cccc-cccccccccccc',1,'x','Mq');
delete from quotes where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
\echo '  ✓ una bozza si elimina con le sue voci'
-- l'immutabilità vale anche senza RLS (service role / proprietario delle tabelle)
reset role;
select pg_temp.expect_error($$update quotes set total_cents = 1 where id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'non si modifica');
\echo 'OK: tutti i controlli della migrazione 0002 superati'
