-- =============================================================================
-- Segretario Digitale — schema iniziale
-- Multi-azienda fin dall'inizio (Arte e Mestiere è la prima "organization"):
-- lo stesso prodotto si riusa per altri artigiani cambiando solo catalogo e config.
-- Sicurezza: Row Level Security su TUTTE le tabelle; accesso solo ai dati della
-- propria azienda. La service role key resta lato server.
-- =============================================================================

create extension if not exists pgcrypto;

-- ---------- Aziende e utenti ----------
create table organizations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  settings      jsonb not null default jsonb_build_object(
                  'iva', jsonb_build_object('privato', 10, 'azienda', 22, 'condominio', 22, 'default', 22),
                  'pagamento', 'Bonifico bancario a fine lavori',
                  'validita', '60gg'),
  created_at    timestamptz not null default now()
);
comment on column organizations.settings is
  'Regola IVA per tipo cliente (DA CONFERMARE con il commercialista), condizioni predefinite. Niente IBAN qui: va in un vault/variabile server.';

create type member_role as enum ('owner', 'admin', 'member');

create table memberships (
  org_id     uuid not null references organizations(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- Helper per le policy: l'utente corrente appartiene all'azienda?
create or replace function is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships m where m.org_id = p_org and m.user_id = auth.uid());
$$;
create or replace function is_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships m where m.org_id = p_org and m.user_id = auth.uid() and m.role in ('owner','admin'));
$$;

-- ---------- Catalogo lavorazioni (versionato) ----------
create table catalog_items (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  code          text not null,                 -- es. v001 (id usato dal prompt)
  category      text not null,
  unit          text not null check (unit in ('Mq','Ml','A corpo','gg','Q.tà','Pezzo')),
  descr_short   text not null,
  descr_long    text not null,
  price_cents   integer not null check (price_cents >= 0),
  price_min_cents integer,
  price_max_cents integer,
  history_count integer not null default 0,
  active        boolean not null default true,
  catalog_version integer not null default 1,
  updated_at    timestamptz not null default now(),
  unique (org_id, code)
);

-- ---------- Numerazione atomica (niente doppioni tra dispositivi) ----------
create table quote_counters (
  org_id uuid not null references organizations(id) on delete cascade,
  year   integer not null,
  last_n integer not null default 0,
  primary key (org_id, year)
);

create or replace function next_quote_number(p_org uuid) returns text
language plpgsql security definer set search_path = public as $$
declare y int := extract(year from now() at time zone 'Europe/Rome'); n int;
begin
  if not is_member(p_org) then raise exception 'not a member'; end if;
  insert into quote_counters(org_id, year, last_n) values (p_org, y, 1)
  on conflict (org_id, year) do update set last_n = quote_counters.last_n + 1
  returning last_n into n;                     -- atomico: una sola riga, lock implicito
  return y::text || '-' || lpad(n::text, 3, '0');
end $$;

-- ---------- Preventivi ----------
create type quote_status as enum ('bozza', 'inviato', 'accettato', 'rifiutato', 'scaduto');
create type client_type as enum ('privato', 'azienda', 'condominio');

create table quotes (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  number        text,                          -- assegnato da next_quote_number() alla prima conferma
  status        quote_status not null default 'bozza',
  client        jsonb not null default '{}'::jsonb,   -- {nome, indirizzo, citta, telefono}: dati personali
  client_type   client_type,
  subject       text,
  validity      text,
  start_note    text,
  payment       text,
  included      text,
  excluded      text,
  subtotal_cents integer not null default 0,
  vat_cents     integer not null default 0,
  total_cents   integer not null default 0,
  pdf_path      text,                          -- storage: bucket privato "preventivi"
  sent_at       timestamptz,
  created_by    uuid references auth.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (org_id, number)
);

create table quote_items (
  id            uuid primary key default gen_random_uuid(),
  quote_id      uuid not null references quotes(id) on delete cascade,
  position      integer not null,
  catalog_code  text,                          -- null = voce libera
  descr         text not null,
  unit          text not null,
  qty           numeric(12,2),
  price_cents   integer,
  vat_rate      integer not null default 22 check (vat_rate in (0,4,10,22)),
  price_source  text not null default 'listino' check (price_source in ('listino','dettato','manuale')),
  evidence      text,                          -- frase della trascrizione da cui nasce la voce
  ai_proposed   boolean not null default false,
  confirmed     boolean not null default false
);

-- ---------- Audit delle estrazioni (banco di prova automatico) ----------
create table extraction_runs (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  quote_id        uuid references quotes(id) on delete set null,
  user_id         uuid references auth.users(id),
  transcript      text,                        -- testo (l'audio NON viene conservato)
  raw_response    jsonb,
  valid           boolean not null,
  error           text,
  prompt_version  text not null,
  catalog_version integer,
  model           text not null,
  latency_ms      integer,
  created_at      timestamptz not null default now()
);
comment on table extraction_runs is 'Conservazione: 12 mesi (job di pulizia da schedulare). Contiene dati personali nella trascrizione.';

-- ---------- Feedback a fine preventivo ----------
create type feedback_rating as enum ('ottimo', 'discreto', 'pessimo');

create table feedback (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  quote_id      uuid references quotes(id) on delete set null,
  user_id       uuid references auth.users(id),
  rating        feedback_rating not null,
  issues        text[] not null default '{}',  -- misure, lavorazione, voce_mancante, prezzi, lento, altro
  note          text,                          -- nota vocale trascritta (facoltativa)
  -- metriche automatiche, senza dati del cliente finale:
  items_proposed  integer,
  items_corrected integer,
  fields_corrected text[] not null default '{}',
  created_at    timestamptz not null default now()
);

-- ---------- Row Level Security ----------
alter table organizations   enable row level security;
alter table memberships     enable row level security;
alter table catalog_items   enable row level security;
alter table quote_counters  enable row level security;
alter table quotes          enable row level security;
alter table quote_items     enable row level security;
alter table extraction_runs enable row level security;
alter table feedback        enable row level security;

create policy org_read   on organizations for select using (is_member(id));
create policy org_admin  on organizations for update using (is_admin(id));
create policy mem_read   on memberships   for select using (user_id = auth.uid() or is_admin(org_id));

create policy cat_read   on catalog_items for select using (is_member(org_id));
create policy cat_write  on catalog_items for all    using (is_admin(org_id)) with check (is_admin(org_id));

create policy q_all      on quotes        for all    using (is_member(org_id)) with check (is_member(org_id));
create policy qi_all     on quote_items   for all
  using (exists (select 1 from quotes q where q.id = quote_id and is_member(q.org_id)))
  with check (exists (select 1 from quotes q where q.id = quote_id and is_member(q.org_id)));

-- Log e feedback: scrive chiunque dell'azienda, legge solo l'admin (pagina riservata).
create policy er_insert  on extraction_runs for insert with check (is_member(org_id));
create policy er_read    on extraction_runs for select using (is_admin(org_id));
create policy fb_insert  on feedback        for insert with check (is_member(org_id));
create policy fb_read    on feedback        for select using (is_admin(org_id));
-- quote_counters: nessuna policy => accessibile solo tramite next_quote_number() (security definer).

-- ---------- Vista per la pagina riservata (qualità) ----------
create view quality_summary with (security_invoker = true) as
select f.org_id,
       count(*)                                         as feedback_count,
       count(*) filter (where rating = 'ottimo')        as ottimo,
       count(*) filter (where rating = 'discreto')      as discreto,
       count(*) filter (where rating = 'pessimo')       as pessimo,
       sum(items_proposed)                              as items_proposed,
       sum(items_corrected)                             as items_corrected,
       round(100.0 * (1 - sum(items_corrected)::numeric / nullif(sum(items_proposed),0)), 1) as accuracy_pct
from feedback f group by f.org_id;

-- updated_at automatico
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger quotes_touch before update on quotes for each row execute function touch_updated_at();
