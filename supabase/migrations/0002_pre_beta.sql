-- =====================================================================
-- 0002 · Correzioni pre-beta (dalla revisione del 7 dicembre 2026)
--   A. Registro estrazioni e feedback: chi scrive è l'utente autenticato,
--      e il registro non si modifica a posteriori.
--   B. Uso dell'AI: conteggio per il tetto giornaliero (leggibile da ogni membro
--      solo come numero, senza esporre le trascrizioni).
--   C. Preventivi inviati immutabili a livello di database (non solo nell'interfaccia).
--   D. Permessi minimi sulle funzioni.
-- Idempotente dove possibile: si può rieseguire su un database già migrato.
-- =====================================================================

-- ---------- A. Integrità del registro ----------
-- Prima: bastava essere membri dell'azienda, e user_id poteva indicare un altro utente.
drop policy if exists er_insert on extraction_runs;
create policy er_insert on extraction_runs for insert
  with check (is_member(org_id) and user_id = auth.uid());

drop policy if exists fb_insert on feedback;
create policy fb_insert on feedback for insert
  with check (is_member(org_id) and user_id = auth.uid());

alter table extraction_runs alter column user_id set default auth.uid();
alter table feedback        alter column user_id set default auth.uid();

-- Il registro è in sola aggiunta: nessuno lo modifica, nemmeno con la service role.
-- La cancellazione resta possibile (pulizia per conservazione, vedi commento in 0001).
create or replace function forbid_update() returns trigger
language plpgsql as $$
begin
  raise exception 'Il registro % non si modifica: si aggiungono solo righe nuove', tg_table_name
    using errcode = 'P0001';
end $$;

drop trigger if exists extraction_runs_append_only on extraction_runs;
create trigger extraction_runs_append_only before update on extraction_runs
  for each row execute function forbid_update();
drop trigger if exists feedback_append_only on feedback;
create trigger feedback_append_only before update on feedback
  for each row execute function forbid_update();

-- Indice per il conteggio del tetto giornaliero.
create index if not exists extraction_runs_org_time on extraction_runs (org_id, created_at desc);

-- ---------- B. Uso dell'AI per il tetto giornaliero ----------
-- La lettura di extraction_runs è riservata agli admin (contiene dati personali):
-- questa funzione restituisce SOLO i conteggi, a qualsiasi membro, per la sua azienda.
create or replace function ai_usage(p_org uuid, p_hours integer default 24)
returns table (org_count integer, user_count integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_member(p_org) then raise exception 'not a member' using errcode = '42501'; end if;
  if p_hours < 1 or p_hours > 744 then raise exception 'finestra non valida'; end if;
  return query
    select count(*)::integer,
           count(*) filter (where r.user_id = auth.uid())::integer
    from extraction_runs r
    where r.org_id = p_org and r.created_at > now() - make_interval(hours => p_hours);
end $$;

-- ---------- C. Preventivi inviati immutabili ----------
-- Transizioni ammesse:  bozza → inviato → accettato | rifiutato | scaduto.
-- Un preventivo non in bozza cambia solo stato, updated_at e (una volta) pdf_path.
-- Per correggerlo si crea una nuova versione (nuova bozza).
create or replace function quotes_guard() returns trigger
language plpgsql as $$
declare
  allowed text[] := array['status', 'updated_at', 'pdf_path'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'bozza' then
      raise exception 'Il preventivo % è %: non si può eliminare', coalesce(old.number, old.id::text), old.status
        using errcode = 'P0001';
    end if;
    return old;
  end if;

  -- sent_at lo imposta solo il database
  if new.status = 'bozza' then new.sent_at := null; end if;

  if new.status is distinct from old.status then
    if not ((old.status = 'bozza'   and new.status = 'inviato')
         or (old.status = 'inviato' and new.status in ('accettato', 'rifiutato', 'scaduto'))) then
      raise exception 'Passaggio di stato non ammesso: % → %', old.status, new.status using errcode = 'P0001';
    end if;
    if new.status = 'inviato' then
      if new.number is null then
        raise exception 'Un preventivo senza numero non si può inviare' using errcode = 'P0001';
      end if;
      new.sent_at := now();
    end if;
  end if;

  if old.status <> 'bozza' then
    if (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
      raise exception 'Il preventivo % è %: il contenuto non si modifica, crea una nuova versione',
        coalesce(old.number, old.id::text), old.status using errcode = 'P0001';
    end if;
    if old.pdf_path is not null and new.pdf_path is distinct from old.pdf_path then
      raise exception 'Il PDF di un preventivo inviato non si sostituisce' using errcode = 'P0001';
    end if;
    new.sent_at := old.sent_at;
  end if;
  return new;
end $$;

drop trigger if exists quotes_guard on quotes;
create trigger quotes_guard before update or delete on quotes
  for each row execute function quotes_guard();

-- Le voci seguono il preventivo: si toccano solo finché è in bozza.
-- security definer: legge lo stato del preventivo anche dove la RLS non lo mostrerebbe.
create or replace function quote_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare s quote_status;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    select status into s from quotes where id = old.quote_id;
    -- s nullo = preventivo già eliminato (cancellazione a cascata di una bozza): consentito
    if s is not null and s <> 'bozza' then
      raise exception 'Le voci di un preventivo % non si modificano', s using errcode = 'P0001';
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    select status into s from quotes where id = new.quote_id;
    if s is not null and s <> 'bozza' then
      raise exception 'Le voci di un preventivo % non si modificano', s using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists quote_items_guard on quote_items;
create trigger quote_items_guard before insert or update or delete on quote_items
  for each row execute function quote_items_guard();

-- ---------- D. Permessi minimi sulle funzioni ----------
-- In Postgres ogni funzione nuova è eseguibile da PUBLIC: le funzioni operative solo agli utenti con accesso.
revoke all on function next_quote_number(uuid) from public;
revoke all on function ai_usage(uuid, integer)  from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function next_quote_number(uuid) from anon';
    execute 'revoke all on function ai_usage(uuid, integer) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function next_quote_number(uuid) to authenticated';
    execute 'grant execute on function ai_usage(uuid, integer) to authenticated';
  end if;
end $$;
