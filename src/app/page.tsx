'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogItem, ClientType, CompanySettings, Discount, QuoteDraft, QuoteItem, QuoteStatus } from '@/lib/domain/types';
import { DEFAULT_COMPANY } from '@/lib/domain/types';
import { hardIssues, totalsWithDiscount } from '@/lib/domain/money';
import { fmtEuro, fmtNum, parseNumber } from '@/lib/domain/numbers';
import { breveOf } from '@/lib/domain/text';
import { catalogScope } from '@/lib/domain/catalog';
import { applyExtraction } from '@/lib/domain/merge';
import { localExtract } from '@/lib/domain/local-extract';
import { DEFAULT_VAT_RULE, vatFor, type VatRule } from '@/lib/domain/vat';
import { newRecord, setStatus, verifyRecord, duplicate, clientsFrom, findClient, type QuoteRecord, type ClientCard } from '@/lib/domain/archive';
import { applyCatalogEdits, type CatalogEdit } from '@/lib/domain/catalog-edit';
import { buildBackup, verifyBackup, feedbackReport, type FeedbackEntry } from '@/lib/domain/backup';
import { useRecorder, RECORDER } from '@/components/useRecorder';
import { useDictation } from '@/components/useDictation';
import { FeedbackDialog } from '@/components/FeedbackDialog';
import { QuoteSheet, quoteText } from '@/components/QuoteSheet';
import { InstallButton } from '@/components/InstallButton';
import { ItemCard } from '@/components/ItemCard';
import { ArchiveView, STATUS_LABEL } from '@/components/ArchiveView';
import { CatalogView } from '@/components/CatalogView';
import { SettingsView } from '@/components/SettingsView';
import { load, save, remove, nextLocalNumber } from '@/lib/client/store';

const EMPTY: QuoteDraft = { client: { nome: '', indirizzo: '', citta: '', telefono: '' }, clientType: null, subject: '', items: [], questions: [], discount: null, notes: '' };
type Cfg = { mode: 'demo' | 'completa'; ai: boolean; version: string };
type View = 'preventivo' | 'archivio' | 'listino' | 'impostazioni';
const hasContent = (d: QuoteDraft) => d.items.length > 0 || !!d.client.nome.trim() || !!d.subject.trim();
const download = (name: string, data: unknown) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const stamp = () => new Date().toISOString().slice(0, 10);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** Messaggi per gli errori senza corpo JSON (risposte della piattaforma, non della nostra API). */
function apiErrorMessage(status: number): string {
  if (status === 413) return 'Registrazione troppo lunga: dividi la dettatura in più parti.';
  if (status === 429) return 'Limite giornaliero di dettature raggiunto: riprova più tardi o scrivi le voci a mano.';
  if (status === 502 || status === 503 || status === 504) return 'Servizio momentaneamente non disponibile: riprova tra poco.';
  return `Errore ${status}: riprova.`;
}

/**
 * App a schede: Preventivo (detta → controlla → PDF), Archivio (preventivi e clienti), Listino, Impostazioni.
 * In prova tutto è salvato nel browser (src/lib/client/store); la logica è in src/lib/domain, pronta per Supabase.
 */
export default function Home() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [view, setView] = useState<View>('preventivo');
  const [catalogBase, setCatalogBase] = useState<CatalogItem[]>([]);
  const [edits, setEdits] = useState<Record<string, CatalogEdit>>({});
  const [extra, setExtra] = useState<CatalogItem[]>([]);
  const [vatRule, setVatRule] = useState<VatRule>(DEFAULT_VAT_RULE);
  const [company, setCompany] = useState<CompanySettings>(DEFAULT_COMPANY);
  const [records, setRecords] = useState<QuoteRecord[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [draft, setDraftRaw] = useState<QuoteDraft>(EMPTY);
  const [history, setHistory] = useState<QuoteDraft[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatusMsg] = useState('');
  const [preview, setPreview] = useState(false);
  const [fbOpen, setFbOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [integrity, setIntegrity] = useState<boolean | null>(null);
  const [loaded, setLoaded] = useState(false);
  const proposed = useRef(new Set<string>()), corrected = useRef(new Set<string>()), fields = useRef(new Set<string>());
  const rec = useRecorder();
  const dict = useDictation();
  const compileRef = useRef<(text: string, audio?: Blob | null) => Promise<void>>(async () => {});
  const demo = !cfg?.ai;

  const catalog = useMemo(() => applyCatalogEdits(catalogBase, edits, extra, true), [catalogBase, edits, extra]);
  const catalogAll = useMemo(() => applyCatalogEdits(catalogBase, edits, extra), [catalogBase, edits, extra]);
  const current = records.find((r) => r.id === currentId) ?? null;
  const readOnly = !!current && current.status !== 'bozza';
  const clients = useMemo(() => clientsFrom(records.filter((r) => r.id !== currentId)), [records, currentId]);   // rubrica senza il preventivo aperto

  // ---- avvio: modalità, catalogo, dati salvati (con migrazione dalla v0.2) ----
  useEffect(() => {
    (async () => {
      const c: Cfg = await fetch('/api/config').then((r) => r.json()).catch(() => ({ mode: 'demo', ai: false, version: '?' }));
      setCfg(c);
      const r = await fetch('/api/catalogo');
      if (r.status === 401) { location.href = '/login'; return; }
      const j = await r.json().catch(() => ({ items: [] }));
      setCatalogBase(j.items ?? []);
      if (j.settings?.iva) setVatRule({ ...DEFAULT_VAT_RULE, ...j.settings.iva });
    })();
    setEdits(load('listino-modifiche', {})); setExtra(load('listino-extra', []));
    setCompany({ ...DEFAULT_COMPANY, ...load<Partial<CompanySettings>>('impostazioni', {}) });
    setVatRule((v) => ({ ...v, ...load<Partial<VatRule>>('iva', {}) }));
    let rs = load<QuoteRecord[]>('archivio', []);
    const old = load<{ draft: QuoteDraft; number: string | null } | null>('bozza', null);
    if (old?.draft && hasContent(old.draft)) { rs = [newRecord(old.number ?? nextLocalNumber(), old.draft), ...rs]; save('corrente', rs[0]!.id); }
    remove('bozza');
    setRecords(rs);
    const cur = rs.find((x) => x.id === load<string | null>('corrente', null));
    if (cur) { setCurrentId(cur.id); setDraftRaw(cur.draft); }
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) save('archivio', records); }, [records, loaded]);
  useEffect(() => { if (loaded) save('corrente', currentId); }, [currentId, loaded]);
  useEffect(() => { let on = true; if (current?.hash) verifyRecord(current).then((ok) => on && setIntegrity(ok)); else setIntegrity(null); return () => { on = false; }; }, [current]);

  // ---- salvataggio automatico nell'archivio (solo le bozze cambiano) ----
  useEffect(() => {
    if (!loaded || !hasContent(draft)) return;
    if (currentId) { setRecords((rs) => rs.map((r) => (r.id === currentId && r.status === 'bozza' && r.draft !== draft ? { ...r, draft, updatedAt: new Date().toISOString() } : r))); return; }
    const r = newRecord(nextLocalNumber(), draft);
    setRecords((rs) => [r, ...rs]); setCurrentId(r.id);
  }, [draft, currentId, loaded]);

  /** Ogni modifica alle voci passa da qui: così "Annulla" funziona sempre. */
  const setDraft = useCallback((next: QuoteDraft | ((d: QuoteDraft) => QuoteDraft)) => {
    setDraftRaw((d) => { const n = typeof next === 'function' ? next(d) : next; if (n !== d) setHistory((h) => [...h.slice(-29), d]); return n; });
  }, []);
  const undo = useCallback(() => { setHistory((h) => { const p = h[h.length - 1]; if (p) setDraftRaw(p); return h.slice(0, -1); }); setStatusMsg('Ultima modifica annullata.'); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { const tag = (e.target as HTMLElement).tagName; if (e.ctrlKey && e.key === 'z' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) { e.preventDefault(); undo(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [undo]);

  /** Rubrica: se il nome corrisponde a un cliente già usato, completa solo i campi vuoti (mai sovrascrivere). */
  const fillFromRubrica = useCallback((d: QuoteDraft): QuoteDraft => {
    const c = findClient(clients, d.client.nome); if (!c) return d;
    const client = { ...d.client, indirizzo: d.client.indirizzo || c.indirizzo, citta: d.client.citta || c.citta, telefono: d.client.telefono || c.telefono };
    const clientType = d.clientType ?? c.clientType;
    const items = clientType && !d.clientType ? d.items.map((v) => ({ ...v, vatRate: vatFor(vatRule, clientType) })) : d.items;
    return { ...d, client, clientType, items };
  }, [clients, vatRule]);

  // ---- compilazione dalla dettatura ----
  async function compile(text: string, audio: Blob | null = null) {
    if ((!text.trim() && !audio) || readOnly) return;
    setBusy(true); setStatusMsg('Sto compilando i campi…');
    try {
      let r: { draft: QuoteDraft; added: number; changed: number; removed: number; notes: string[] }, heard = text;
      if (demo) r = applyExtraction(draft, localExtract(text, catalog, draft), catalog, vatRule);
      else {
        const fd = new FormData(); fd.set('draft', JSON.stringify(draft)); fd.set('text', text);
        if (audio) fd.set('audio', audio, 'dettatura');
        const res = await fetch('/api/estrai', { method: 'POST', body: fd });
        if (res.status === 401) { location.href = '/login'; return; }
        // Un rifiuto della piattaforma (es. 413 di Netlify) può non essere JSON: mai dare per scontato il formato.
        const j = await res.json().catch(() => null);
        if (!res.ok || !j) { setStatusMsg(j?.error ?? apiErrorMessage(res.status)); return; }
        r = j; heard = j.transcript || text;
      }
      r.draft.items.filter((v) => v.needsCheck).forEach((v) => proposed.current.add(v.id));
      setDraft(fillFromRubrica(r.draft));
      if (heard.trim()) setLog((l) => [...l, heard.trim()]);
      const parts = [r.added && `${r.added} voci proposte`, r.changed && `${r.changed} corrette`, r.removed && `${r.removed} tolte`].filter(Boolean);
      setStatusMsg(parts.length ? `Fatto: ${parts.join(', ')}.${r.notes.length ? ' ' + r.notes.join(', ') + '.' : ''}` : 'Non ho trovato lavorazioni nuove: prova a dire lavorazione e misura.');
    } catch { setStatusMsg('Connessione assente: riprova.'); } finally { setBusy(false); }
  }
  compileRef.current = compile;
  async function onMic() {
    if (demo) {
      if (!dict.supported) { setStatusMsg('Dettatura non disponibile in questo browser: usa Edge o Chrome, oppure scrivi qui sotto.'); return; }
      if (dict.listening) { const t = await dict.stop(); if (t) await compile(t); else setStatusMsg('Non ho sentito nulla.'); }
      else dict.start();
    } else {
      if (rec.recording) { const blob = await rec.stop(); if (blob) await compile(typed, blob); setTyped(''); }
      else {
        // Se la registrazione si ferma da sola (tempo o dimensione massimi) si compila subito: nessun audio perso.
        rec.onAutoStop((blob) => { if (blob) void compileRef.current('', blob); });
        await rec.start();
      }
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
  function setClientField(k: 'nome' | 'indirizzo' | 'citta' | 'telefono', val: string) {
    setDraftRaw((d) => { const n = { ...d, client: { ...d.client, [k]: val } }; return k === 'nome' ? fillFromRubrica(n) : n; });
  }
  const setDiscount = (dsc: Discount | null) => setDraft((d) => ({ ...d, discount: dsc }));

  /** "Salva nel listino": la prossima volta la stessa lavorazione esce con il suo prezzo. */
  async function addToCatalog(v: QuoteItem) {
    if (v.priceCents == null || !v.descr.trim()) return;
    let item: CatalogItem;
    if (demo) {
      const cat = [...(catalogScope(v.descr) ?? [])].find((c) => c !== 'noleggio' && c !== 'altro') ?? 'altro';
      item = { code: 'u' + Date.now().toString(36), category: cat, unit: v.unit, descrShort: breveOf(v.descr), descrLong: v.descr,
        priceCents: v.priceCents, minCents: v.priceCents, maxCents: v.priceCents, historyCount: 1 };
      const next = [...extra, item]; setExtra(next); save('listino-extra', next);
    } else {
      const r = await fetch('/api/catalogo', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ descr: v.descr, unit: v.unit, priceCents: v.priceCents }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setStatusMsg(j.error ?? 'Non sono riuscito a salvare nel listino.'); return; }
      item = j.item; setCatalogBase((c) => [...c, item]);
    }
    setDraft((d) => ({ ...d, items: d.items.map((x) => (x.id === v.id ? { ...x, catalogCode: item.code, priceSource: 'listino' } : x)) }));
    setStatusMsg(`«${item.descrShort}» aggiunta al listino a ${fmtEuro(item.priceCents)}/${item.unit}.`);
  }

  // ---- archivio ----
  function resetSession() { setHistory([]); setLog([]); setTyped(''); setStatusMsg(''); proposed.current.clear(); corrected.current.clear(); fields.current.clear(); }
  function newQuote(prefill?: Partial<QuoteDraft>) {
    resetSession(); setCurrentId(null); setDraftRaw({ ...EMPTY, ...prefill }); setView('preventivo');
  }
  function openRecord(id: string) {
    const r = records.find((x) => x.id === id); if (!r) return;
    resetSession(); setCurrentId(r.id); setDraftRaw(r.draft); setView('preventivo');
  }
  function duplicateRecord(id: string) {
    const r = records.find((x) => x.id === id); if (!r) return;
    const d = duplicate(r, nextLocalNumber());
    setRecords((rs) => [d, ...rs]); resetSession(); setCurrentId(d.id); setDraftRaw(d.draft); setView('preventivo');
    setStatusMsg(`Creata la bozza ${d.number} copiando ${r.number}.`);
  }
  function deleteRecord(id: string) {
    setRecords((rs) => rs.filter((r) => r.id !== id || r.status !== 'bozza'));
    if (id === currentId) { setCurrentId(null); setDraftRaw(EMPTY); }
  }
  async function changeStatus(s: QuoteStatus) {
    if (!current) return;
    const next = await setStatus({ ...current, draft }, s);
    setRecords((rs) => rs.map((r) => (r.id === next.id ? next : r)));
    if (s === 'inviato') { setStatusMsg(`${next.number} segnato come inviato: ora è bloccato in sola lettura, con un codice di controllo per verificarne il contenuto.`); setFbOpen(true); }
  }

  // ---- impostazioni, listino, dati ----
  const saveCompany = (c: CompanySettings) => { setCompany(c); save('impostazioni', c); };
  const saveVat = (v: VatRule) => { setVatRule(v); save('iva', v); };
  const editCatalog = (code: string, e: CatalogEdit) => setEdits((m) => { const n = { ...m, [code]: { ...(m[code] ?? {}), ...e } }; save('listino-modifiche', n); return n; });
  const resetCatalog = (code: string) => setEdits((m) => { const { [code]: _x, ...n } = m; save('listino-modifiche', n); return n; });
  const updateCustom = (code: string, e: Partial<CatalogItem>) => setExtra((x) => { const n = x.map((c) => (c.code === code ? { ...c, ...e } : c)); save('listino-extra', n); return n; });
  const deleteCustom = (code: string) => setExtra((x) => { const n = x.filter((c) => c.code !== code); save('listino-extra', n); return n; });
  function allData() {
    const out: Record<string, unknown> = {};
    try { for (const k of Object.keys(localStorage)) if (k.startsWith('segdig.')) out[k.slice(7)] = JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { /* storage non disponibile */ }
    return out;
  }
  async function backup() { download(`segretario-copia-${stamp()}.json`, await buildBackup(allData())); }
  async function restore(f: File): Promise<string> {
    let raw: unknown; try { raw = JSON.parse(await f.text()); } catch { return 'Il file non è leggibile.'; }
    const v = await verifyBackup(raw); if (!v.ok) return v.error;
    if (!confirm('Il ripristino sostituisce i dati attuali di questo computer con quelli della copia. Continuare?')) return 'Ripristino annullato.';
    for (const k of Object.keys(allData())) remove(k);
    for (const [k, val] of Object.entries(v.data)) save(k, val);
    setTimeout(() => location.reload(), 600); return 'Copia verificata e ripristinata: ricarico l\'app…';
  }
  function sendFeedback() {
    const rep = feedbackReport(load<FeedbackEntry[]>('feedback', []), cfg?.version ?? '?');
    download(`valutazioni-${stamp()}.json`, rep);
    const to = process.env.NEXT_PUBLIC_FEEDBACK_EMAIL ?? '';
    const body = `Valutazioni del Segretario Digitale (v${rep.appVersion})\n\nPreventivi valutati: ${rep.preventivi}\nOttimo ${rep.voti.ottimo} · Discreto ${rep.voti.discreto} · Pessimo ${rep.voti.pessimo}\nMotivi: ${Object.entries(rep.motivi).map(([k, n]) => `${k} ${n}`).join(', ') || '—'}\nVoci corrette: ${rep.vociCorrettePct ?? '—'}%\n\nIl file con il dettaglio è nei Download: allegalo a questa email.`;
    location.href = `mailto:${to}?subject=${encodeURIComponent('Valutazioni Segretario Digitale')}&body=${encodeURIComponent(body)}`;
  }
  function wipe() { for (const k of Object.keys(allData())) remove(k); location.reload(); }

  // ---- stato del preventivo ----
  const t = totalsWithDiscount(draft.items, draft.discount);
  const issues = useMemo(() => draft.items.flatMap((v, i) => [
    ...hardIssues(v).map((m) => ({ id: v.id, n: i + 1, msg: m, hard: true })),
    ...(v.mergeParts ? [{ id: v.id, n: i + 1, msg: 'due voci uguali unite: scegli', hard: true }] : []),
    ...(v.needsCheck && !hardIssues(v).length && !v.mergeParts ? [{ id: v.id, n: i + 1, msg: 'da confermare', hard: false }] : []),
  ]), [draft.items]);
  const ready = draft.items.length > 0 && issues.length === 0;
  const goTo = (id: string) => { const el = document.getElementById('voce-' + id); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.querySelector<HTMLElement>('input,button')?.focus(); };
  const docDate = current?.sentAt ? new Date(current.sentAt) : new Date();
  async function copyText() {
    try { await navigator.clipboard.writeText(quoteText(draft, current?.number ?? '', docDate, company)); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setStatusMsg('Copia non riuscita: seleziona il testo a mano.'); }
  }
  const companyIncomplete = !company.piva || !company.indirizzo;

  return (
    <>
      <div className="appbar no-print">
        <nav className="tabs" aria-label="Sezioni">
          {([['preventivo', 'Preventivo'], ['archivio', `Archivio (${records.length})`], ['listino', 'Listino'], ['impostazioni', 'Impostazioni']] as const).map(([k, l]) => (
            <button key={k} className={'tab' + (view === k ? ' on' : '')} aria-current={view === k ? 'page' : undefined} onClick={() => setView(k)}>{l}</button>
          ))}
        </nav>
        <span style={{ flex: 1 }} />
        <span className={'badge ' + (demo ? 'demo' : 'live')} title={demo ? 'Nessun servizio collegato: tutto resta su questo computer' : 'Collegato a database e AI'}>
          {cfg ? (demo ? 'Prova · dati su questo PC' : 'Collegato') : '…'}
        </span>
        <span className="muted small">v{cfg?.version ?? ''}</span>
        <InstallButton />
        <button className="btn" onClick={() => newQuote()}>+ Nuovo preventivo</button>
      </div>

      {view === 'archivio' && <ArchiveView records={records} currentId={currentId} onOpen={openRecord} onDuplicate={duplicateRecord} onDelete={deleteRecord}
        onNewFor={(c: ClientCard) => newQuote({ client: { nome: c.nome, indirizzo: c.indirizzo, citta: c.citta, telefono: c.telefono }, clientType: c.clientType })} />}
      {view === 'listino' && <CatalogView items={catalogAll} edits={edits} readOnly={!demo} onEdit={editCatalog} onReset={resetCatalog} onUpdateCustom={updateCustom} onDeleteCustom={deleteCustom} />}
      {view === 'impostazioni' && <SettingsView company={company} vat={vatRule} demo={demo} feedbackCount={load<unknown[]>('feedback', []).length}
        onCompany={saveCompany} onVat={saveVat} onBackup={backup} onRestore={restore} onFeedback={sendFeedback} onWipe={wipe} />}

      {view === 'preventivo' && (
      <main className="layout no-print">
        {/* ------------ colonna sinistra: detta + cliente ------------ */}
        <fieldset className="col plain" disabled={readOnly}>
          <section className="card center" aria-labelledby="h-detta">
            <h1 id="h-detta" className="h">Detta il preventivo</h1>
            <button className={'mic' + (listening ? ' rec' : '')} onClick={onMic} disabled={busy || !cfg} aria-pressed={listening}
              aria-label={listening ? 'Ferma e compila' : 'Premi e parla'}>{listening ? '■' : '🎙'}</button>
            <p className="muted" role="status" aria-live="polite">
              {dict.error ?? rec.error ?? (listening
                ? `Ti ascolto…${!demo ? ` ${mmss(rec.elapsed)} / ${mmss(RECORDER.maxSeconds)}` : ''} premi di nuovo per compilare.`
                : busy ? 'Sto compilando…' : ([rec.notice, status].filter(Boolean).join(' ') || 'Premi e parla: cliente, lavorazioni e misure.'))}
            </p>
            {dict.listening && dict.interim && <p className="interim">«{dict.interim}»</p>}
            <form className="typed" onSubmit={(e) => { e.preventDefault(); compile(typed).then(() => setTyped('')); }}>
              <label htmlFor="typed" className="sr">Oppure scrivi</label>
              <textarea id="typed" rows={3} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="…oppure scrivi qui, es.: Tinteggiatura alloggio 120 metri quadri"
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); compile(typed).then(() => setTyped('')); } }} />
              <button className="btn" disabled={busy || !typed.trim()}>Compila <span className="muted">(Ctrl+Invio)</span></button>
            </form>
          </section>

          {draft.questions.length > 0 && !readOnly && (
            <section className="card warn" aria-labelledby="h-q">
              <strong id="h-q">Mi mancano queste informazioni</strong>
              <ul>{draft.questions.map((q) => <li key={q}>{q}</li>)}</ul>
              <p className="muted">Rispondi col microfono (es. «ringhiere 40 metri quadri») oppure scrivi la misura nella voce.</p>
            </section>
          )}

          <section className="card" aria-labelledby="h-cli">
            <h2 id="h-cli" className="h">Cliente</h2>
            <datalist id="rubrica">{clients.map((c) => <option key={c.nome} value={c.nome}>{[c.citta, c.telefono].filter(Boolean).join(' · ')}</option>)}</datalist>
            <div className="grid2">
              {(['nome', 'indirizzo', 'citta', 'telefono'] as const).map((k) => (
                <label key={k}>{{ nome: 'Nome', indirizzo: 'Indirizzo', citta: 'Città', telefono: 'Telefono' }[k]}
                  <input value={draft.client[k]} inputMode={k === 'telefono' ? 'tel' : undefined} list={k === 'nome' ? 'rubrica' : undefined} autoComplete="off"
                    onChange={(e) => setClientField(k, e.target.value)} />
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
            <p className="muted small">{clients.length ? 'Scrivendo il nome compaiono i clienti già usati: indirizzo e telefono si completano da soli. ' : ''}L'IVA è una proposta: verifica sempre l'aliquota applicabile.</p>
          </section>

          {log.length > 0 && (
            <details className="card"><summary>Cosa hai detto ({log.length})</summary>
              <ol className="small">{log.map((l, i) => <li key={i}>{l}</li>)}</ol>
            </details>
          )}
        </fieldset>

        {/* ------------ colonna destra: documento, voci, totale ------------ */}
        <div className="col">
          {current && (
            <section className={'card docbar' + (readOnly ? ' locked' : '')}>
              <div className="row between">
                <div><b>Preventivo {current.number}</b> <span className={'st st-' + current.status}>{STATUS_LABEL[current.status]}</span>
                  {integrity === true && <span className="muted small" title="Il contenuto corrisponde al codice di controllo calcolato all'invio"> · 🔒 contenuto invariato dall'invio</span>}
                  {integrity === false && <span className="err small"> · ⚠ il contenuto non corrisponde a quello inviato: confronta con il PDF consegnato</span>}
                </div>
                <div className="row">
                  {current.status === 'inviato' && <><button className="btn sm0" onClick={() => changeStatus('accettato')}>✓ Accettato</button>
                    <button className="btn sm0" onClick={() => changeStatus('rifiutato')}>✗ Rifiutato</button></>}
                  {readOnly && <button className="btn sm0" onClick={() => duplicateRecord(current.id)}>Nuova versione</button>}
                </div>
              </div>
              {readOnly && <p className="muted small" style={{ margin: '6px 0 0' }}>Inviato il {new Date(current.sentAt ?? current.updatedAt).toLocaleDateString('it-IT')}: è in sola lettura. Per cambiarlo crea una nuova versione.</p>}
            </section>
          )}

          <fieldset className="plain" disabled={readOnly}>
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
          </fieldset>

          <section className="card total" aria-labelledby="h-tot">
            <h2 id="h-tot" className="sr">Totale</h2>
            <fieldset className="plain" disabled={readOnly}>
              <div className="row between"><span>Totale lavori</span><span>{fmtEuro(t.subCents)}</span></div>
              <div className="row between discount">
                <label className="inline">Sconto
                  <input aria-label="Valore sconto" inputMode="decimal" key={'d' + (draft.discount?.value ?? '')} defaultValue={draft.discount?.value ? fmtNum(draft.discount.value) : ''} placeholder="0" style={{ width: 80 }}
                    onBlur={(e) => { const n = parseNumber(e.target.value); setDiscount(n && n > 0 ? { kind: draft.discount?.kind ?? 'pct', value: n } : null); }} />
                  <select aria-label="Tipo sconto" value={draft.discount?.kind ?? 'pct'} style={{ width: 64 }}
                    onChange={(e) => setDiscount(draft.discount ? { ...draft.discount, kind: e.target.value as Discount['kind'] } : { kind: e.target.value as Discount['kind'], value: 0 })}>
                    <option value="pct">%</option><option value="eur">€</option></select>
                </label>
                <span>{t.discountCents ? '− ' + fmtEuro(t.discountCents) : '—'}</span>
              </div>
              <div className="row between"><span>IVA</span><span>{fmtEuro(t.vatCents)}</span></div>
              <div className="row between grand"><span>Totale</span><span>{fmtEuro(t.totalCents)}</span></div>
              <label className="block">Note nel preventivo
                <textarea rows={2} value={draft.notes ?? ''} placeholder="es. Esclusi ponteggi. Lavori eseguibili da marzo."
                  onChange={(e) => { const val = e.target.value; setDraftRaw((d) => ({ ...d, notes: val })); }} /></label>
            </fieldset>
            {issues.length > 0 && !readOnly && (
              <div className="issues"><strong>Prima di generare:</strong>
                <ul>{issues.map((x, k) => <li key={k}><button className={'link' + (x.hard ? ' hard' : '')} onClick={() => goTo(x.id)}>Voce {x.n}: {x.msg}</button></li>)}</ul>
              </div>
            )}
            <div className="row">
              <button className="btn primary big" disabled={!ready} onClick={() => setPreview(true)}>Anteprima e PDF</button>
              <button className="btn" disabled={!ready} onClick={copyText}>{copied ? 'Copiato ✓' : 'Copia testo'}</button>
            </div>
            {companyIncomplete && ready && <p className="muted small">Mancano P.IVA o indirizzo dell'impresa nel PDF: <button className="link" onClick={() => setView('impostazioni')}>completa le Impostazioni</button>.</p>}
          </section>
        </div>
      </main>
      )}

      {preview && (
        <div className="preview" role="dialog" aria-modal="true" aria-label="Anteprima preventivo">
          <div className="preview-bar no-print">
            <b>Anteprima {current?.number}</b><span style={{ flex: 1 }} />
            <button className="btn primary" onClick={() => window.print()}>Stampa / Salva PDF</button>
            <button className="btn" onClick={copyText}>{copied ? 'Copiato ✓' : 'Copia testo'}</button>
            {current?.status === 'bozza' && <button className="btn" onClick={async () => { await changeStatus('inviato'); setPreview(false); }}>Segna come inviato</button>}
            <button className="btn" onClick={() => setPreview(false)} aria-label="Chiudi anteprima">×</button>
          </div>
          <QuoteSheet draft={draft} number={current?.number ?? ''} date={docDate} company={company} hash={current?.hash} />
        </div>
      )}

      <FeedbackDialog open={fbOpen} onClose={() => setFbOpen(false)} quoteId={null} demo={demo}
        metrics={{ itemsProposed: proposed.current.size, itemsCorrected: corrected.current.size,
          fieldsCorrected: [...fields.current].filter((f): f is 'qty' | 'price' | 'descr' | 'unit' | 'vat' | 'removed' | 'added' => f !== 'none') }} />
    </>
  );
}
