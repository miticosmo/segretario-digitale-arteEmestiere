# Attivazione passo passo — Segretario Digitale v0.2 alpha

Questa guida va seguita **in ordine**. Le fasi 1-2 bastano per far provare l'app al cliente su Windows **senza alcun servizio a pagamento**. Le fasi 3-5 accendono l'AI vera e il database.

| Fase | Cosa ottieni | Costo | Tempo |
|---|---|---|---|
| 1. Pubblicazione su Netlify (modalità prova) | link https da aprire su Windows | 0 € | 15 min |
| 2. Installazione sul PC del cliente | icona sul desktop e nella barra delle applicazioni | 0 € | 5 min |
| 3. Supabase (database UE) | login, preventivi salvati, feedback centralizzati | 0 € (piano free) | 30 min |
| 4. Gemini API a pagamento | dettatura capita dall'AI | pochi centesimi a preventivo | 15 min |
| 5. Collegamento e verifica | modalità completa | — | 15 min |

---

## Fase 1 — Pubblicazione su Netlify (modalità prova)

1. Crea un repository **privato** su GitHub e carica il contenuto dello zip (senza `node_modules` e senza `.env.local`).
2. Su [app.netlify.com](https://app.netlify.com) → *Add new site* → *Import an existing project* → scegli il repository.
3. Impostazioni di build: comando `npm run build`, Node 20 o superiore. Netlify riconosce Next.js da solo.
4. **Non inserire variabili d'ambiente**: senza chiavi l'app parte in *modalità prova*.
5. Al termine annota il link (es. `https://preventivi-arteemestiere.netlify.app`). Facoltativo: *Domain settings* → rinomina il sito.

**Cosa fa la modalità prova**
- Catalogo incluso (94 voci dai preventivi reali) e prezzi di listino.
- Estrazione **senza AI**: regole locali che riconoscono lavorazioni, misure (anche a lettere: «centottanta»), prezzi detti («a 35 euro»), correzioni («anzi 210») e rimozioni («togli le ringhiere»). È meno brava di Gemini ma non costa nulla.
- Dettatura con il riconoscimento vocale del browser (Edge o Chrome).
- Bozze, numerazione e feedback salvati **solo su quel PC** (nel browser). Nessun dato arriva a noi.

> **Privacy della dettatura in prova:** Edge e Chrome inviano l'audio al proprio servizio di riconoscimento (Microsoft o Google). Per la prova va bene; in modalità completa l'audio passa invece da Gemini a pagamento e non viene conservato. Se il cliente preferisce, può scrivere invece di dettare.

---

## Fase 2 — Installazione sul PC Windows del cliente

1. Apri il link con **Microsoft Edge** (già presente su Windows) o Chrome.
2. Clicca **«⬇ Installa app»** in alto a destra nella pagina.
   In alternativa: icona *App disponibile* nella barra degli indirizzi, oppure menu `…` → *App* → *Installa questo sito come app*.
3. Spunta *Aggiungi alla barra delle applicazioni* e *Crea collegamento sul desktop*.
4. Alla prima pressione del microfono, il browser chiede il permesso: **Consenti**.
   Se l'hai negato per errore: lucchetto a sinistra dell'indirizzo → *Microfono* → *Consenti*.
5. Prova rapida da fare insieme al cliente (2 minuti):
   - premi il microfono e di': *«Signora Bianchi, via Roma 12, Alba. Tinteggiatura alloggio centottanta metri quadri. Verniciatura ringhiere esterne venticinque metri quadri a 35 euro.»*
   - premi di nuovo il microfono → compaiono cliente e 2 voci;
   - *Conferma tutte* → *Anteprima e PDF* → *Stampa / Salva PDF* → destinazione **Salva come PDF**;
   - rispondi al popup *Ottimo / Discreto / Pessimo*.

Suggerimenti per il cliente
- Il microfono del portatile va bene in ufficio; in cantiere meglio auricolari con microfono.
- `Ctrl+Z` annulla l'ultima modifica, `Ctrl+Invio` compila il testo scritto.
- Il preventivo in corso resta salvato anche chiudendo l'app.
- Per avere il PDF senza margini del browser: nella finestra di stampa, *Altre impostazioni* → *Margini: nessuno*, *Intestazioni e piè di pagina: disattivati*.

**Aggiornamenti:** ogni volta che pubblichi su Netlify, l'app installata si aggiorna da sola alla riapertura.

---

## Fase 3 — Supabase (database in UE)

1. [supabase.com](https://supabase.com) → *New project*. Nome `segretario-digitale`, regione **Central EU (Frankfurt)**, password robusta salvata nel gestore password.
2. *Authentication* → *Providers* → *Email*: attivo, con magic link. *Authentication* → *Sign In / Up*: **disattiva** le iscrizioni libere (gli utenti li inviti tu).
3. *Authentication* → *URL Configuration*: *Site URL* = il link Netlify.
4. Applica lo schema **in ordine**: *SQL Editor* → incolla `supabase/migrations/0001_init.sql` → *Run*, poi `0002_pre_beta.sql` → *Run* (oppure `npx supabase db push`, che le applica entrambe). La 0002 rende immutabili i preventivi inviati, protegge il registro delle estrazioni e crea il contatore per il tetto di spesa: senza, la dettatura AI risponde «Servizio momentaneamente non disponibile».
5. Crea l'azienda e invita l'utente:
   ```sql
   insert into organizations(name) values ('Arte e Mestiere') returning id;  -- annota l'id
   ```
   *Authentication* → *Users* → *Invite user* con l'email del cliente, poi:
   ```sql
   insert into memberships(org_id, user_id, role) values ('<org_id>', '<user_id>', 'owner');
   ```
6. Importa il catalogo dal tuo PC (serve la *service role key*, che **non va mai** su Netlify né nel browser):
   ```bash
   SUPABASE_SERVICE_ROLE_KEY=... NEXT_PUBLIC_SUPABASE_URL=... ORG_ID=<org_id> npm run catalog:import
   ```
7. Annota da *Project Settings* → *API*: `Project URL` e `anon public key`.

---

## Fase 4 — Gemini API (livello a pagamento)

1. [console.cloud.google.com](https://console.cloud.google.com) → nuovo progetto `segretario-digitale` → **attiva la fatturazione**.
2. *Billing* → *Budgets & alerts*: budget mensile di **10 €** con avvisi al 50 / 90 / 100 %.
3. Da [Google AI Studio](https://aistudio.google.com) → *Get API key* → crea la chiave **nel progetto con fatturazione**.
   Verifica che il progetto risulti sul livello a pagamento: per utenti nell'UE il livello gratuito non va usato, e solo i servizi a pagamento escludono l'uso dei dati per migliorare i prodotti Google.
4. Limita la chiave: *APIs & Services* → *Credentials* → chiave → *API restrictions* → solo *Generative Language API*.

---

## Fase 5 — Collegamento e verifica

Su Netlify → *Site configuration* → *Environment variables*:

| Variabile | Valore | Note |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL | pubblica |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public key | pubblica, protetta dalle regole RLS |
| `GEMINI_API_KEY` | chiave Gemini | **segreta**, solo lato server |
| `AI_DAILY_LIMIT_ORG` / `AI_DAILY_LIMIT_USER` | es. `300` / `150` | facoltative: dettature massime in 24 ore |
| `GEMINI_MODEL` | lascia vuoto (default `gemini-flash-latest`) | facoltativa |

*Deploys* → *Trigger deploy*. Poi:
1. `https://<sito>/api/config` deve rispondere `"mode":"completa","ai":true`.
2. Apri l'app: chiede l'accesso → email → link → dentro. Il badge in alto diventa **Collegato**.
3. Detta il preventivo di prova della fase 2 e controlla in Supabase → *Table editor* → `extraction_runs` che la riga sia stata salvata (trascrizione, versione prompt, latenza; **niente audio**).
4. Dopo il popup, `feedback` contiene voto e metriche, **senza dati del cliente**. La pagina `/admin` mostra la qualità.

**Se qualcosa non va**
| Sintomo | Causa probabile |
|---|---|
| Resta «Versione di prova» | variabili non salvate o deploy non rifatto |
| Login: il link non arriva | utente non invitato o iscrizioni disattivate senza invito |
| «non autenticato» dopo il login | `Site URL` di Supabase diverso dal link Netlify |
| Errore 502 su `/api/estrai` | chiave Gemini errata, fatturazione non attiva o budget esaurito |
| «Servizio momentaneamente non disponibile» (503) | migrazione `0002_pre_beta.sql` non applicata, oppure il registro non si scrive |
| «Limite giornaliero di dettature raggiunto» (429) | tetto `AI_DAILY_LIMIT_*` raggiunto: è voluto, si alza dalle variabili |
| «Registrazione troppo lunga» (413) | audio oltre 4 MB: il registratore si ferma da solo a 10 minuti |

---

## Promemoria di sicurezza
- Chiave Gemini e *service role key* solo nelle variabili d'ambiente del server, mai nel codice né in chat.
- Dati bancari dell'azienda: solo nelle impostazioni dell'azienda (fase 3 del piano), mai nel codice.
- L'endpoint AI risponde **solo a utenti autenticati**: nessuno può consumare credito dal link pubblico.
- Backup: Supabase free non ha backup giornalieri automatici scaricabili; prima della beta valuta il piano Pro o un export settimanale.
