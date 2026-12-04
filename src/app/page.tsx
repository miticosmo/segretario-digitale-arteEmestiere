'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogItem, ClientType, QuoteDraft, QuoteItem, Unit, VatRate } from '@/lib/domain/types';
import { UNITS, VAT_RATES } from '@/lib/domain/types';
import { totals, hardIssues, lineCalc } from '@/lib/domain/money';
import { fmtEuro, fmtNum, parseNumber } from '@/lib/domain/numbers';
import { breveOf } from '@/lib/domain/text';
import { suggestCatalog, similarPrices, catalogScope } from '@/lib/domain/catalog';
import { applyExtraction } from '@/lib/domain/merge';
import { localExtract } from '@/lib/domain/local-extract';
import { DEFAULT_VAT_RULE, vatFor, type VatRule } from '@/lib/domain/vat';
import { useRecorder } from '@/components/useRecorder';
import { useDictation } from '@/components/useDictation';
import { FeedbackDialog } from '@/components/FeedbackDialog';
import { QuoteSheet, quoteText } from '@/components/QuoteSheet';
import { InstallButton } from '@/components/InstallButton';
import { load, save, remove, nextLocalNumber } from '@/lib/client/store';

const EMPTY: QuoteDraft = { client: { nome: '', indirizzo: '', citta: '', telefono: '' }, clientType: null, subject: '', items: [], questions: [] };
type Cfg = { mode: 'demo' | 'completa'; ai: boolean; version: string };
type Saved = { draft: QuoteDraft; number: string | null; log: string[] };
const today = () => new Date().toLocaleDateString('it-IT');

/**
 * Schermata unica, pensata per Windows (Edge/Chrome installata come app) e utilizzabile anche da telefono.
 * Sinistra: detta o scrivi → dati cliente. Destra: voci da controllare → totale → anteprima/PDF.
 * Modalità demo: tutto nel browser, estrazione locale. Modalità completa: Gemini via /api/estrai (con login).
 */
export default function Home() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [vatRule, setVatRule] = useState<VatRule>(DEFAULT_VAT_RULE);
  const [draft, setDraftRaw] = useState<QuoteDraft>(EMPTY);
  const [history, setHistory] = useState<QuoteDraft[]>([]);
  const [number, setNumber] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [preview, setPreview] = useState(false);
  const [fbOpen, setFbOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const proposed = useRef(new Set<string>()), corrected = useRef(new Set<string>()), fields = useRef(new Set<string>());
  const rec = useRecorder();
  const dict = useDictation();
  const demo = !cfg?.ai;

  // ---- avvio: modalità, catalogo, bozza salvata ----
  useEffect(() => {
    (async () => {
      const c: Cfg = await fetch('/api/config').then((r) => r.json()).catch(() => ({ mode: 'demo', ai: false, version: '?' }));
      setCfg(c);
      const r = await fetch('/api/catalogo');
      if (r.status === 401) { location.href = '/login'; return; }
      const j = await r.json().catch(() => ({ items: [] }));
      // In prova le voci aggiunte dall'utente restano nel browser e si sommano al listino incluso
      const extra = c.mode === 'demo' ? load<CatalogItem[]>('listino-extra', []) : [];
      setCatalog([...(j.items ?? []), ...extra]);
      if (j.settings?.iva) setVatRule({ ...DEFAULT_VAT_RULE, ...j.settings.iva });
    })();
    const s = load<Saved | null>('bozza', null);
    if (s?.draft) { setDraftRaw(s.draft); setNumber(s.number); setLog(s.log ?? []); }
  }, []);
  useEffect(() => { if (draft.items.length || draft.client.nome || log.length) save('bozza', { draft, number, log } satisfies Saved); }, [draft, number, log]);

  /** Ogni modifica passa da qui: così "Annulla" funziona sempre. */
  const setDraft = useCallback((next: QuoteDraft | ((d: QuoteDraft) => QuoteDraft)) => {
    setDraftRaw((d) => { const n = typeof next === 'function' ? next(d) : next; if (n !== d) setHistory((h) => [...h.slice(-29), d]); return n; });
  }, []);
  const undo = useCallback(() => { setHistory((h) => { const p = h[h.length - 1]; if (p) setDraftRaw(p); return h.slice(0, -1); }); setStatus('Ultima modifica annullata.'); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { const tag = (e.target as HTMLElement).tagName; if (e.ctrlKey && e.key === 'z' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) { e.preventDefault(); undo(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [undo]);

  // ---- compilazione dalla dettatura ----
  async function compile(text: string, audio: Blob | null = null) {
    if (!text.trim() && !audio) return;
    setBusy(true); setStatus('Sto compilando i campi…');
    try {
      let r: { draft: QuoteDraft; added: number; changed: number; removed: number; notes: string[] }, heard = text;
      if (demo) r = applyExtraction(draft, localExtract(text, catalog, draft), catalog, vatRule);
      else {
        const fd = new FormData(); fd.set('draft', JSON.stringify(draft)); fd.set('text', text);
        if (audio) fd.set('audio', audio, 'dettatura');
        const res = await fetch('/api/estrai', { method: 'POST', body: fd });
        if (res.status === 401) { location.href = '/login'; return; }
        const j = await res.json();
        if (!res.ok) { setStatus(j.error ?? 'Errore, riprova.'); return; }
        r = j; heard = j.transcript || text;
      }
      r.draft.items.filter((v) => v.needsCheck).forEach((v) => proposed.current.add(v.id));
      setDraft(r.draft);
      if (heard.trim()) setLog((l) => [...l, heard.trim()]);
      const parts = [r.added && `${r.added} voci proposte`, r.changed && `${r.changed} corrette`, r.removed && `${r.removed} tolte`].filter(Boolean);
      setStatus(parts.length ? `Fatto: ${parts.join(', ')}.${r.notes.length ? ' ' + r.notes.join(', ') + '.' : ''}` : 'Non ho trovato lavorazioni nuove: prova a dire lavorazione e misura.');
    } catch { setStatus('Connessione assente: riprova.'); } finally { setBusy(false); }
  }

  async function onMic() {
    if (demo) {
      if (!dict.supported) { setStatus('Dettatura non disponibile in questo browser: usa Edge o Chrome, oppure scrivi qui sotto.'); return; }
      if (dict.listening) { const t = await dict.stop(); if (t) await compile(t); else setStatus('Non ho sentito nulla.'); }
      else dict.start();
    } else {
      if (rec.recording) { const blob = await rec.stop(); if (blob) await compile(typed, blob); setTyped(''); }
      else await rec.start();
    }
  }
  const listening = demo ? dict.listening : rec.recording;

  // ---- modifiche manuali ----
  function edit(id: string, patch: Partial<QuoteItem>, field: string) {
    if (proposed.current.has(id) && field !== 'none') { corrected.current.add(id); fields.current.add(field); }
    setDraft((d) => ({ ...d, items: d.items.map((v) => (v.id === id ? { ...v, ...patch, needsCheck: false } : v)) }));
  }
  const confirmAll = () => setDraft((d) => ({ ...d, items: d.items.map((v) => (v.needsCheck && !hardIssues(v).length && !v.mergeParts ? { ...v, needsCheck: false } : v)) }));
  const removeItem = (id: string) => { if (proposed.current.has(id)) fields.current.add('removed'); setDraft((d) => ({ ...d, items: d.items.filter((v) => v.id !== id) })); };
  const addEmpty = () => { fields.current.add('added'); setDraft((d) => ({ ...d, items: [...d.items, { id: crypto.randomUUID(), catalogCode: null, descr: '', unit: 'Mq', qty: null, priceCents: null,
    vatRate: vatFor(vatRule, d.clientType), priceSource: 'manuale', evidence: '', needsCheck: false, uncertainNumber: false }] })); };
  function setClientType(t: ClientType | null) {
    fields.current.add('vat');
    setDraft((d) => ({ ...d, clientType: t, items: d.items.map((v) => ({ ...v, vatRate: vatFor(vatRule, t) })) }));
  }
  /** "Salva nel listino": la prossima volta la stessa lavorazione esce con il suo prezzo. */
  async function addToCatalog(v: QuoteItem) {
    if (v.priceCents == null || !v.descr.trim()) return;
    let item: CatalogItem;
    if (demo) {
      const cat = [...(catalogScope(v.descr) ?? [])].find((c) => c !== 'noleggio' && c !== 'altro') ?? 'altro';
      item = { code: 'u' + Date.now().toString(36), category: cat, unit: v.unit, descrShort: breveOf(v.descr), descrLong: v.descr,
        priceCents: v.priceCents, minCents: v.priceCents, maxCents: v.priceCents, historyCount: 1 };
      save('listino-extra', [...load<CatalogItem[]>('listino-extra', []), item]);
    } else {
      const r = await fetch('/api/catalogo', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ descr: v.descr, unit: v.unit, priceCents: v.priceCents }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setStatus(j.error ?? 'Non sono riuscito a salvare nel listino.'); return; }
      item = j.item;
    }
    setCatalog((c) => [...c, item]);
    setDraft((d) => ({ ...d, items: d.items.map((x) => (x.id === v.id ? { ...x, catalogCode: item.code, priceSource: 'listino' } : x)) }));
    setStatus(`«${item.descrShort}» aggiunta al listino a ${fmtEuro(item.priceCents)}/${item.unit}.`);
  }

  function newQuote() {
    if (draft.items.length && !confirm('Iniziare un nuovo preventivo? Quello attuale verrà chiuso.')) return;
    setDraftRaw(EMPTY); setHistory([]); setNumber(null); setLog([]); setTyped(''); setStatus(''); remove('bozza');
    proposed.current.clear(); corrected.current.clear(); fields.current.clear();
  }

  // ---- stato del preventivo ----
  const t = totals(draft.items);
  const issues = useMemo(() => draft.items.flatMap((v, i) => [
    ...hardIssues(v).map((m) => ({ id: v.id, n: i + 1, msg: m, hard: true })),
    ...(v.mergeParts ? [{ id: v.id, n: i + 1, msg: 'due voci uguali unite: scegli', hard: true }] : []),
    ...(v.needsCheck && !hardIssues(v).length && !v.mergeParts ? [{ id: v.id, n: i + 1, msg: 'da confermare', hard: false }] : []),
  ]), [draft.items]);
  const ready = draft.items.length > 0 && issues.length === 0;
  const goTo = (id: string) => { const el = document.getElementById('voce-' + id); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.querySelector<HTMLElement>('input,button')?.focus(); };
  function openPreview() { if (!number) setNumber(nextLocalNumber()); setPreview(true); }
  async function copyText() {
    const n = number ?? nextLocalNumber(); if (!number) setNumber(n);
    try { await navigator.clipboard.writeText(quoteText(draft, n, today())); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setStatus('Copia non riuscita: seleziona il testo a mano.'); }
  }
  function printPdf() {
    const after = () => { window.removeEventListener('afterprint', after); setPreview(false); setFbOpen(true); };
    window.addEventListener('afterprint', after); window.print();
  }

  return (
    <>
      <div className="appbar no-print">
        <span className={'badge ' + (demo ? 'demo' : 'live')} title={demo ? 'Nessun servizio collegato: tutto resta su questo computer' : 'Collegato a database e AI'}>
          {cfg ? (demo ? 'Versione di prova · dati solo su questo PC' : 'Collegato') : '…'}
        </span>
        <span className="muted">v{cfg?.version ?? ''}</span>
        <span style={{ flex: 1 }} />
        <InstallButton />
        <button className="btn" onClick={newQuote}>+ Nuovo preventivo</button>
      </div>

      <main className="layout no-print">
        {/* ------------ colonna sinistra: detta + cliente ------------ */}
        <div className="col">
          <section className="card center" aria-labelledby="h-detta">
            <h1 id="h-detta" className="h">Detta il preventivo</h1>
            <button className={'mic' + (listening ? ' rec' : '')} onClick={onMic} disabled={busy || !cfg} aria-pressed={listening}
              aria-label={listening ? 'Ferma e compila' : 'Premi e parla'}>{listening ? '■' : '🎙'}</button>
            <p className="muted" role="status" aria-live="polite">
              {dict.error ?? rec.error ?? (listening ? 'Ti ascolto… premi di nuovo per compilare.' : busy ? 'Sto compilando…' : status || 'Premi e parla: cliente, lavorazioni e misure.')}
            </p>
            {dict.listening && dict.interim && <p className="interim">«{dict.interim}»</p>}
            <form className="typed" onSubmit={(e) => { e.preventDefault(); compile(typed).then(() => setTyped('')); }}>
              <label htmlFor="typed" className="sr">Oppure scrivi</label>
              <textarea id="typed" rows={3} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="…oppure scrivi qui, es.: Tinteggiatura alloggio 120 metri quadri"
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); compile(typed).then(() => setTyped('')); } }} />
              <button className="btn" disabled={busy || !typed.trim()}>Compila <span className="muted">(Ctrl+Invio)</span></button>
            </form>
          </section>

          {draft.questions.length > 0 && (
            <section className="card warn" aria-labelledby="h-q">
              <strong id="h-q">Mi mancano queste informazioni</strong>
              <ul>{draft.questions.map((q) => <li key={q}>{q}</li>)}</ul>
              <p className="muted">Rispondi col microfono (es. «ringhiere 40 metri quadri») oppure scrivi la misura nella voce.</p>
            </section>
          )}

          <section className="card" aria-labelledby="h-cli">
            <h2 id="h-cli" className="h">Cliente</h2>
            <div className="grid2">
              {(['nome', 'indirizzo', 'citta', 'telefono'] as const).map((k) => (
                <label key={k}>{{ nome: 'Nome', indirizzo: 'Indirizzo', citta: 'Città', telefono: 'Telefono' }[k]}
                  <input value={draft.client[k]} inputMode={k === 'telefono' ? 'tel' : undefined}
                    onChange={(e) => { const val = e.target.value; setDraftRaw((d) => ({ ...d, client: { ...d.client, [k]: val } })); }} />
                </label>
              ))}
              <label>Tipo cliente
                <select value={draft.clientType ?? ''} onChange={(e) => setClientType((e.target.value || null) as ClientType | null)}>
                  <option value="">—</option><option value="privato">Privato (IVA {vatRule.privato}%)</option>
                  <option value="azienda">Azienda (IVA {vatRule.azienda}%)</option><option value="condominio">Condominio (IVA {vatRule.condominio}%)</option>
                </select>
              </label>
              <label>Oggetto<input value={draft.subject} onChange={(e) => { const val = e.target.value; setDraftRaw((d) => ({ ...d, subject: val })); }} placeholder="es. Tinteggiatura alloggio" /></label>
            </div>
            <p className="muted small">L'IVA è una proposta: verifica sempre l'aliquota applicabile al lavoro.</p>
          </section>

          {log.length > 0 && (
            <details className="card"><summary>Cosa hai detto ({log.length})</summary>
              <ol className="small">{log.map((l, i) => <li key={i}>{l}</li>)}</ol>
            </details>
          )}
        </div>

        {/* ------------ colonna destra: voci + totale ------------ */}
        <div className="col">
          <section className="card" aria-labelledby="h-voci">
            <div className="row between">
              <h2 id="h-voci" className="h">Voci {draft.items.length > 0 && <span className="muted">({draft.items.length})</span>}</h2>
              <div className="row">
                <button className="btn" onClick={undo} disabled={!history.length} title="Ctrl+Z">↶ Annulla</button>
                {draft.items.some((v) => v.needsCheck) && <button className="btn" onClick={confirmAll}>✓ Conferma tutte</button>}
              </div>
            </div>
            {draft.items.length === 0 && <p className="muted empty">Le voci compaiono qui mentre detti. Esempio: «Signora Bianchi, via Roma 12, Alba. Tinteggiatura alloggio 180 metri quadri. Verniciatura ringhiere 25 metri quadri a 35 euro.»</p>}
            {draft.items.map((v, i) => <ItemCard key={v.id} v={v} i={i} catalog={catalog} edit={edit} remove={removeItem} addToCatalog={addToCatalog} />)}
            <button className="btn ghost" onClick={addEmpty}>+ Aggiungi voce a mano</button>
          </section>

          <section className="card total" aria-labelledby="h-tot">
            <h2 id="h-tot" className="sr">Totale</h2>
            <div className="row between"><span>Imponibile</span><span>{fmtEuro(t.subCents)}</span></div>
            <div className="row between"><span>IVA</span><span>{fmtEuro(t.vatCents)}</span></div>
            <div className="row between grand"><span>Totale</span><span>{fmtEuro(t.totalCents)}</span></div>
            {issues.length > 0 && (
              <div className="issues"><strong>Prima di generare:</strong>
                <ul>{issues.map((x, k) => <li key={k}><button className={'link' + (x.hard ? ' hard' : '')} onClick={() => goTo(x.id)}>Voce {x.n}: {x.msg}</button></li>)}</ul>
              </div>
            )}
            <div className="row">
              <button className="btn primary big" disabled={!ready} onClick={openPreview}>Anteprima e PDF</button>
              <button className="btn" disabled={!ready} onClick={copyText}>{copied ? 'Copiato ✓' : 'Copia testo'}</button>
            </div>
          </section>
        </div>
      </main>

      {preview && (
        <div className="preview" role="dialog" aria-modal="true" aria-label="Anteprima preventivo">
          <div className="preview-bar no-print">
            <b>Anteprima {number}</b><span style={{ flex: 1 }} />
            <button className="btn primary" onClick={printPdf}>Stampa / Salva PDF</button>
            <button className="btn" onClick={copyText}>{copied ? 'Copiato ✓' : 'Copia testo'}</button>
            <button className="btn" onClick={() => { setPreview(false); setFbOpen(true); }}>Fatto</button>
            <button className="btn" onClick={() => setPreview(false)} aria-label="Chiudi anteprima">×</button>
          </div>
          <QuoteSheet draft={draft} number={number ?? ''} date={today()} />
        </div>
      )}

      <FeedbackDialog open={fbOpen} onClose={() => setFbOpen(false)} quoteId={null} demo={demo}
        metrics={{ itemsProposed: proposed.current.size, itemsCorrected: corrected.current.size,
          fieldsCorrected: [...fields.current].filter((f): f is 'qty' | 'price' | 'descr' | 'unit' | 'vat' | 'removed' | 'added' => f !== 'none') }} />
    </>
  );
}

function ItemCard({ v, i, catalog, edit, remove, addToCatalog }: { v: QuoteItem; i: number; catalog: CatalogItem[];
  edit: (id: string, p: Partial<QuoteItem>, f: string) => void; remove: (id: string) => void; addToCatalog: (v: QuoteItem) => void }) {
  const c = lineCalc(v);
  const hard = hardIssues(v);
  const sug = !v.catalogCode && v.descr.trim().length > 3 ? suggestCatalog(v.descr, catalog) : null;
  const cat = v.catalogCode ? catalog.find((x) => x.code === v.catalogCode) : undefined;
  const ref = !v.catalogCode && !sug && v.priceCents == null && v.descr.trim().length > 3 ? similarPrices(v.descr, v.unit, catalog) : null;
  const outOfRange = cat && v.priceCents != null && cat.maxCents && (v.priceCents > cat.maxCents * 1.3 || v.priceCents < (cat.minCents ?? 0) * 0.7);
  return (
    <div id={'voce-' + v.id} className={'voce' + (v.needsCheck ? ' check' : '') + (hard.length || v.mergeParts ? ' bad' : '')}>
      <div className="row between">
        <strong>{i + 1}. {v.descr ? breveOf(v.descr) : 'Nuova voce'}</strong>
        <div className="row">
          {v.needsCheck && <span className="chip">Da confermare</span>}
          {v.uncertainNumber && <span className="chip">Numero da verificare</span>}
          {v.priceSource === 'dettato' && <span className="chip info">Prezzo detto a voce</span>}
          {!v.catalogCode && <span className="chip info">Fuori listino</span>}
          <button className="btn x" onClick={() => remove(v.id)} aria-label={`Elimina voce ${i + 1}`}>×</button>
        </div>
      </div>
      {v.evidence && <p className="muted small">Dal dettato: «{v.evidence}»</p>}
      {(!v.catalogCode || !v.descr) ? (
        <label className="block">Descrizione<textarea rows={2} defaultValue={v.descr} onBlur={(e) => e.target.value !== v.descr && edit(v.id, { descr: e.target.value }, 'descr')} /></label>
      ) : (
        <details className="small"><summary>Testo completo nel preventivo</summary><p>{v.descr}</p></details>
      )}
      {v.mergeParts && (
        <div className="merge" role="group" aria-label="Voci uguali">
          <p className="small">{v.mergeNote}</p>
          <div className="row">
            <button className="btn" onClick={() => edit(v.id, { qty: v.mergeParts![0], mergeParts: undefined, mergeNote: undefined }, 'qty')}>Tieni {fmtNum(v.mergeParts[0])}</button>
            <button className="btn" onClick={() => edit(v.id, { qty: v.mergeParts![1], mergeParts: undefined, mergeNote: undefined }, 'qty')}>Tieni {fmtNum(v.mergeParts[1])}</button>
            <button className="btn primary" onClick={() => edit(v.id, { mergeParts: undefined, mergeNote: undefined }, 'none')}>Somma: {fmtNum(v.qty)}</button>
          </div>
        </div>
      )}
      {sug && (
        <p className="small sug">Somiglia a una voce di listino: <b>{sug.descrShort}</b> ({fmtEuro(sug.priceCents)}/{sug.unit}){' '}
          <button className="link" onClick={() => edit(v.id, { catalogCode: sug.code, descr: sug.descrLong, unit: sug.unit,
            priceCents: v.priceSource === 'dettato' && v.priceCents != null ? v.priceCents : sug.priceCents, priceSource: v.priceSource === 'dettato' ? 'dettato' : 'listino' }, 'descr')}>Usa questa</button>
        </p>
      )}
      {!v.catalogCode && !sug && v.priceCents == null && (
        <div className="small ref">
          <b>Questa lavorazione non è nel listino</b>, quindi il prezzo lo decidi tu.
          {ref ? (<>
            <div>Per riferimento, voci simili al {v.unit}: da {fmtEuro(ref.minCents)} a {fmtEuro(ref.maxCents)}.</div>
            <div className="row" style={{ marginTop: 6 }}>
              {ref.examples.map((c) => (
                <button key={c.code} className="btn sm0" title={c.descrLong} onClick={() => edit(v.id, { priceCents: c.priceCents, priceSource: 'manuale' }, 'price')}>
                  {breveOf(c.descrShort)} · {fmtEuro(c.priceCents)}
                </button>
              ))}
            </div>
          </>) : <div>Non ci sono voci simili al {v.unit}: scrivi il prezzo qui sotto.</div>}
        </div>
      )}
      {!v.catalogCode && v.priceCents != null && v.descr.trim().length > 3 && (
        <p className="small"><button className="link" onClick={() => addToCatalog(v)}>+ Salva nel listino a {fmtEuro(v.priceCents)}/{v.unit}</button>
          <span className="muted"> — la prossima volta esce già con questo prezzo</span></p>
      )}
      <div className="row fields">
        <label>Quantità<input key={'q' + v.qty} inputMode="decimal" defaultValue={fmtNum(v.qty)} className={v.qty == null ? 'missing' : ''}
          onBlur={(e) => { const n = parseNumber(e.target.value); if (n !== v.qty) edit(v.id, { qty: n, uncertainNumber: false }, 'qty'); }} /></label>
        <label>U.M.<select value={v.unit} onChange={(e) => edit(v.id, { unit: e.target.value as Unit }, 'unit')}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
        <label>Prezzo €<input key={'p' + v.priceCents} inputMode="decimal" defaultValue={v.priceCents == null ? '' : fmtNum(v.priceCents / 100)} className={v.priceCents == null ? 'missing' : ''}
          onBlur={(e) => { const n = parseNumber(e.target.value); const cents = n == null ? null : Math.round(n * 100); if (cents !== v.priceCents) edit(v.id, { priceCents: cents, priceSource: 'manuale' }, 'price'); }} /></label>
        <label>IVA<select value={v.vatRate} onChange={(e) => edit(v.id, { vatRate: Number(e.target.value) as VatRate }, 'vat')}>{VAT_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></label>
        <span className="amount">{c.ok ? fmtEuro(c.subCents) : '—'}</span>
      </div>
      {outOfRange && <p className="small warn-t">Prezzo insolito: nei preventivi passati andava da {fmtEuro(cat!.minCents ?? 0)} a {fmtEuro(cat!.maxCents!)}.</p>}
      {hard.length > 0 && <p className="small err">{hard.join(', ')}</p>}
      {v.needsCheck && !hard.length && !v.mergeParts && <button className="btn primary sm" onClick={() => edit(v.id, {}, 'none')}>✓ Conferma</button>}
    </div>
  );
}
