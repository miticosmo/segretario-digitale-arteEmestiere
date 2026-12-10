# Regole per gli agenti AI (Claude, Antigravity/Gemini, altri)

Progetto: Segretario Digitale per Arte e Mestiere — preventivi a voce per imbianchini e resine.
Stack: Next.js 15 (App Router, PWA) · TypeScript strict · Supabase (UE) · Gemini API · Vitest · Playwright.
Lingua: interfaccia, commenti e messaggi di commit in **italiano**.

## Regole del prodotto (non negoziabili)
1. **Prezzi, IVA e totali solo dal codice** (`src/lib/domain/money.ts`). Il modello AI non riceve prezzi e non li restituisce. Importi in **centesimi interi**, arrotondamento per riga.
2. **Misure mai stimate**: quantità mancante o illeggibile → domanda all'utente.
3. **Dati del cliente mai inventati né sovrascritti.**
4. **Voci confermate intoccabili** salvo correzione esplicita («anzi…», «togli…»).
5. **Doppioni mai sommati in silenzio**: scelta all'utente (`mergeParts`).
6. **Nessun endpoint AI a pagamento senza login.**
7. **Privacy**: audio mai salvato; il feedback non contiene dati del cliente finale; dati di prova solo con nomi inventati.

## Sicurezza
- Mai committare `.env`, `.env.local`, chiavi (Gemini, Supabase service role) o dati bancari.
- La service role key di Supabase si usa solo negli script lato server, mai nel browser.
- Ogni nuova tabella Supabase: RLS attiva con policy basate su `is_member()` / `is_admin()`.

## Come lavorare
- Prima di iniziare: `git pull`. Lavori lunghi su un ramo (`feat/...`, `fix/...`), poi unione su `main`.
- Ogni push su `main` ripubblica l'app su Netlify: su `main` solo codice che passa i controlli.
- Prima di ogni commit devono passare:
  ```bash
  npm run typecheck && npm test && npm run build
  ```
- Modifiche a `supabase/migrations/`: nuova migrazione numerata (mai modificare una già applicata) e `npm run test:db` deve passare.
- Modifiche alla logica di dominio (`src/lib/domain/`, `src/lib/ai/`) = test nuovi o aggiornati in `tests/`.
- Modifiche al prompt di estrazione: aggiornare `PROMPT_VERSION` in `src/lib/ai/prompt.ts`.
- Modifiche a `src/lib/ai/`, `local-extract.ts`, `merge.ts` o al listino: `npm run eval -- --split dev --check-baseline` non deve peggiorare. Mai modificare `eval/golden/test.jsonl` una volta congelato, e mai migliorare il prompt guardando i casi di test.
- Commit piccoli e descrittivi in italiano (es. `fix: misura a lettere "trentuno" non riconosciuta`).
- Versioni: tag `vX.Y.Z[-alpha|-beta]` e voce in README.

## Dove sono le cose
- `src/lib/domain/` logica pura e testata (calcoli, numeri, doppioni, catalogo, estrattore locale)
- `src/lib/ai/` schema, prompt e chiamata Gemini
- `src/app/` schermate e API (`/api/estrai`, `/api/catalogo`, `/api/feedback`, `/api/config`)
- `supabase/migrations/` schema database · `supabase/seed/catalogo.json` listino (94 voci)
- `docs/ATTIVAZIONE-SERVIZI.md` attivazione Netlify, Supabase, Gemini e installazione su Windows
