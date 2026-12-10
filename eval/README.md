# Banco di prova delle dettature

Misura, per ogni versione di prompt e modello, quanto il Segretario Digitale è affidabile:
errori sulle voci, misure inventate, misure mancanti intercettate, errore in euro sul totale.
Si valuta la **bozza finale** (dopo `applyExtraction` e prezzi di listino), cioè ciò che vede il titolare.

## Comandi

```bash
npm run eval                                   # estrattore locale, set dev+test, 3 ripetizioni
npm run eval -- --split dev --check-baseline   # come in CI: esce con errore se una metrica bloccante peggiora
npm run eval -- --write-baseline               # approva i numeri attuali come nuova baseline
npm run eval:manifest                          # aggiorna le impronte dopo aver modificato dev.jsonl
npm run eval:manifest -- --freeze              # congela test.jsonl (UNA volta, prima di guardare i risultati)
npm run eval:from-sheet -- Dettature.csv "Voci attese.csv" > nuovi.jsonl   # dal foglio al JSONL

# Gemini (a pagamento): chiave, modello fissato e tetto di chiamate dichiarato prima
GEMINI_API_KEY=… GEMINI_MODEL=<versione precisa> EVAL_MAX_CALLS=60 npm run eval -- --runner gemini --split dev
```

I rapporti (HTML + JSON) finiscono in `eval/reports/` (esclusa da git).

## Regole del set di riferimento
- **dev** serve a migliorare prompt e regole. **test** è il set di verifica: si congela con `--freeze` e
  non si usa mai per migliorare il prompt. Se cambia dopo il congelamento, la valutazione non parte.
- Lo split dei casi importati dal foglio è deterministico (impronta dell'ID): non lo sceglie chi annota.
- `codici_ammessi`: tutte le voci di listino corrette (lista); `null` = lavorazione non a listino;
  `[]` = codici ancora da annotare (si confronta solo il testo).
- `qta: null` = misura non detta: l'app deve lasciarla vuota e chiederla.
- Solo i casi `test` con fonte `ridettatura-preventivo` o `produzione` contano per le soglie della beta.
  Esempi e casi sintetici servono a verificare il banco di prova, non il sistema.
- Audio: mai nel repository (`eval/audio/` è esclusa). Ogni audio ha la sua impronta nel caso e nel MANIFEST.

## Soglie della beta (proposte, da confermare)

| Metrica | Soglia |
|---|---|
| Voci o quantità inventate | 0 nel set di verifica (bloccante) |
| Quantità + unità esatte (misura detta) | ≥ 95%, limite inferiore IC95% ≥ 90% |
| Misure mancanti intercettate | ≥ 90% |
| Errore sul totale | mediana ≤ 2%, nessun caso > 10% |
| Dati minimi per un verdetto | ≥ 50 voci attese reali nel set di verifica |

## Cosa serve da Arte e Mestiere per i dati veri
1. **15-20 preventivi già fatti** (dalle 4 cartelle), di categorie diverse, con gli appunti o le misure del sopralluogo se esistono.
2. Per ognuno, il titolare **ridetta il sopralluogo dal telefono**, come farebbe con l'app (in cantiere o con rumore simile).
   File originali dalla registrazione vocale del telefono, **non inoltrati su WhatsApp** (che comprime l'audio).
3. **Consenso scritto** alla registrazione e all'uso per la prova; nomi dei clienti sostituiti con nomi di fantasia nella trascrizione.
4. Per il 20% dei casi, **un secondo annotatore** (titolare o collaboratore) scrive le voci attese senza vedere quelle del primo:
   la concordanza (kappa di Cohen) dice quanto è affidabile il riferimento.
5. Il **preventivo inviato** di ciascun lavoro: è il riferimento indipendente per l'errore in euro.
