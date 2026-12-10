# Segretario Digitale — Arte e Mestiere

App web installabile (PWA) per creare preventivi edili **a voce**: il dipendente detta cliente, lavorazioni e misure; l'AI compila i campi dal catalogo; lui controlla, genera il PDF e lo invia su WhatsApp. Progetto MitiCosmo, pensato per essere riusato con altri artigiani cambiando solo catalogo e configurazione.

## Stato — v0.3.1-alpha (Windows)

**Due modalità, decise in automatico dalle variabili d'ambiente** (`/api/config`):

| | Modalità **prova** (nessuna chiave) | Modalità **completa** |
|---|---|---|
| Estrazione | regole locali (`local-extract.ts`), gratis | Gemini a pagamento, con login |
| Dettatura | riconoscimento vocale di Edge/Chrome | registrazione → Gemini (audio non conservato) |
| Catalogo | incluso (94 voci) | database Supabase |
| Bozze, numerazione, feedback | nel browser di quel PC | database (numerazione atomica) |

| Parte | Stato |
|---|---|
| App installabile da Edge/Chrome (manifest, icone, service worker, pulsante «Installa app») | ✅ |
| Schermata a due colonne per PC (si impila su telefono) | ✅ |
| Detta o scrivi → cliente, voci, domande sulle misure mancanti | ✅ |
| Conferma / conferma tutte, Annulla (Ctrl+Z), scelta doppioni, suggerimento di listino, avvisi cliccabili, prezzo fuori range | ✅ |
| Anteprima foglio A4 con logo → Stampa / Salva PDF, copia testo | ✅ |
| Feedback Ottimo/Discreto/Pessimo (in prova resta nel browser) | ✅ |
| Voci fuori listino: prezzi di riferimento e «Salva nel listino» | ✅ |
| **v0.3** Archivio preventivi con stati (bozza/inviato/accettato/rifiutato), ricerca, Duplica / Nuova versione | ✅ |
| **v0.3** Preventivo inviato in sola lettura con impronta SHA-256 verificata all'apertura e stampata nel PDF | ✅ |
| **v0.3** Rubrica clienti dall'archivio con completamento automatico | ✅ |
| **v0.3** Listino modificabile (prezzi, testi, voci nascoste, voci aggiunte) | ✅ |
| **v0.3** Sconto % o € (ripartito per aliquota IVA) e note nel preventivo | ✅ |
| **v0.3** Impostazioni: dati impresa e IBAN nel PDF, regola IVA, copia di sicurezza con impronta, invio valutazioni | ✅ |
| Logica di dominio + estrattore locale | ✅ 51 test vitest |
| E2E (desktop 1366×768 e telefono) | ✅ 58 controlli Playwright |
| Database con RLS, endpoint Gemini, `/admin` | ✅ scritti, da provare con chiavi reali |
| **v0.3.1** Correzioni pre-beta: limite audio sotto i 4,5 MB di Netlify, tetto giornaliero AI, preventivi inviati immutabili nel database, registro estrazioni non falsificabile, errori 4xx espliciti | ✅ 29 controlli SQL + 20 test API |
| PDF generato dal server e invio WhatsApp | ⏳ beta |

Attivazione dei servizi e installazione sul PC del cliente: **[docs/ATTIVAZIONE-SERVIZI.md](docs/ATTIVAZIONE-SERVIZI.md)**.

## Regole che il codice garantisce

1. **Prezzi e calcoli solo dal codice.** Il modello riceve il catalogo senza prezzi; il prezzo è quello di listino o quello dettato (segnalato). Importi in centesimi, arrotondamento per riga (verificato sul modello Excel reale: 8.098,20 €).
2. **Misure mai stimate.** Quantità mancante o illeggibile → domanda.
3. **Dati cliente mai inventati né sovrascritti.**
4. **Voci confermate intoccabili** salvo correzione esplicita ("anzi…", "togli…").
5. **Doppia validazione** della risposta AI: `responseSchema` di Gemini + zod sul server, un solo nuovo tentativo.
6. **Tracciabilità:** ogni estrazione salvata in `extraction_runs` (trascrizione, risposta, versione prompt, modello, latenza). L'audio non viene conservato.

## Avvio

### 1. Servizi da creare
- **Supabase**: nuovo progetto in regione **UE (Francoforte)**. Auth → Email con magic link; disattiva le iscrizioni libere (gli utenti li inviti tu).
- **Google Cloud**: progetto **con fatturazione attiva**, abilita la Gemini API, crea la chiave. Il livello gratuito non è utilizzabile: per utenti nell'UE servono i servizi a pagamento, e solo questi non usano i dati per migliorare i prodotti Google.
- **Netlify**: sito collegato al repository (build `npm run build`).

### 2. Configurazione
```bash
cp .env.example .env.local      # compila le chiavi
npm install
npx supabase link --project-ref <ref> && npx supabase db push   # applica lo schema
```
Crea l'azienda e il primo utente (SQL editor di Supabase):
```sql
insert into organizations(name) values ('Arte e Mestiere') returning id;   -- annota l'id
-- invita l'utente da Auth → Users, poi:
insert into memberships(org_id, user_id, role) values ('<org_id>', '<user_id>', 'owner');
```
Importa il catalogo (94 voci dai modelli Excel):
```bash
ORG_ID=<org_id> npm run catalog:import
```

### 3. Sviluppo
```bash
npm run dev          # http://localhost:3000
npm test             # test di dominio ed estrattore locale
npm run build && npm start   # poi, in un altro terminale:
npm run eval         # banco di prova delle dettature (vedi eval/README.md)
npm run test:db      # migrazioni su un Postgres 16 temporaneo (serve PostgreSQL installato)
npm run test:e2e     # E2E Playwright in modalità prova (pip install playwright && playwright install chromium)
npm run typecheck
```

## Struttura

```
src/
  app/
    page.tsx                 schermata unica (Detta → Controlla → Genera)
    login/                   accesso con link via email
    admin/                   qualità dell'AI (solo owner/admin)
    api/estrai/              audio/testo → Gemini → stato aggiornato
    api/feedback/            voto a fine preventivo
    api/preventivi/[id]/pdf  (settimana 3)
  components/                microfono (MediaRecorder), popup feedback
  lib/
    domain/                  logica pura e testata: numeri, calcoli, IVA, catalogo, doppioni, unione
    ai/                      prompt v2.2, schema, client Gemini
    supabase/                client server/browser
supabase/
  migrations/0001_init.sql   tabelle, RLS, numerazione atomica, vista qualità
  seed/catalogo.json         catalogo estratto dai preventivi reali
tests/                       vitest
```

## Piano (≈ 40 ore, 2 h/giorno)

| Settimana | Obiettivo | Fatto quando |
|---|---|---|
| 1 · 4-10 dic | Servizi attivi, schema applicato, catalogo importato, `/api/estrai` provato con dettature reali | Una dettatura vera produce voci corrette e una riga in `extraction_runs` |
| 2 · 11-17 dic | Schermata completa: proposta di catalogo, scelta doppioni, annulla, avvisi cliccabili, regola IVA | Un preventivo completo si fa dal telefono senza toccare la tastiera |
| 3 · 18-24 dic | PDF con layout Arte e Mestiere, condivisione WhatsApp, archivio e stati, numero ufficiale | PDF inviato su WhatsApp con numero 2026-NNN |
| 4 · fine dic / inizio gen | Prova con Arte e Mestiere, correzioni, informativa privacy, consegna | Beta in uso, feedback in arrivo su `/admin` |

## Da decidere con Arte e Mestiere
- Regola IVA per tipo cliente (oggi 10/22/22, **da confermare con il commercialista**) → `organizations.settings.iva`.
- Revisione del catalogo: titoli brevi, unità, prezzi 2026, voci da tenere.
- Dati bancari e intestazione per il PDF (in variabile server, non nel database).

## Privacy (GDPR)
- Dati in UE (Supabase Francoforte); Gemini a pagamento (nessun uso dei dati per addestramento).
- Audio non conservato; trascrizioni in `extraction_runs` con conservazione 12 mesi (job di pulizia da schedulare).
- Feedback senza dati del cliente finale.
- Da preparare: informativa per i clienti di Arte e Mestiere, nomina dei fornitori come responsabili del trattamento.

## Sicurezza e limiti (v0.3.1)

| Rischio | Protezione | Dove |
|---|---|---|
| Richiesta oltre il limite di Netlify (6 MB, ~4,5 MB per dati binari) | audio max 4 MB, richiesta max 4,4 MB; registratore a 32 kbps che si ferma a 10 minuti o a 3,6 MB e compila subito | `src/lib/server/request-guards.ts`, `useRecorder.ts` |
| Spesa AI fuori controllo (account rubato, ciclo) | tetto per utente e per azienda sulle ultime 24 ore, conteggio dal database; se il conteggio fallisce si nega | `ai_usage()` in `0002`, `/api/estrai` |
| Preventivo inviato modificato o cancellato | trigger: solo bozza → inviato → accettato/rifiutato/scaduto; contenuto e voci immutabili; `sent_at` scritto dal database; valido anche per la service role | `quotes_guard`, `quote_items_guard` |
| Registro estrazioni falsificato | `user_id = auth.uid()` obbligatorio; nessun UPDATE possibile | policy `er_insert`/`fb_insert`, trigger `*_append_only` |
| Corpo malformato → errore 500 | parse protetto, limiti di dimensione prima del parse, 400/413/415 espliciti | `parseDraftField`, `checkAudio` |

**Limite dichiarato:** il codice di controllo SHA-256 dei preventivi e dei backup in modalità prova non ha chiave ed è salvato accanto ai dati: rileva modifiche accidentali, non una manomissione deliberata. La garanzia vera (registro lato server in sola aggiunta, firma HMAC) è il punto 5 della revisione, previsto durante la beta.
