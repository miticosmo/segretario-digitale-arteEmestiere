'use client';
import { useRef, useState } from 'react';
import type { QuoteDraft, QuoteItem } from '@/lib/domain/types';
import { totals, hardIssues, lineCalc } from '@/lib/domain/money';
import { fmtEuro, fmtNum, parseNumber } from '@/lib/domain/numbers';
import { breveOf } from '@/lib/domain/text';
import { useRecorder } from '@/components/useRecorder';
import { FeedbackDialog } from '@/components/FeedbackDialog';

const EMPTY: QuoteDraft = { client: { nome: '', indirizzo: '', citta: '', telefono: '' }, clientType: null, subject: '', items: [], questions: [] };

/**
 * Schermata unica: Detta → Controlla → Genera.
 * Scheletro funzionante: dettatura, estrazione, conferma voci, totale, feedback.
 * Da portare dal prototipo (settimana 2): suggerimento di catalogo, scelta doppioni, annulla, avvisi cliccabili.
 */
export default function Home() {
  const [draft, setDraft] = useState<QuoteDraft>(EMPTY);
  const [transcript, setTranscript] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [fbOpen, setFbOpen] = useState(false);
  const proposed = useRef(new Set<string>());
  const corrected = useRef(new Set<string>());
  const fields = useRef(new Set<string>());
  const rec = useRecorder();

  async function send(audio: Blob | null) {
    setBusy(true); setStatus('Sto compilando i campi…');
    const fd = new FormData();
    fd.set('draft', JSON.stringify(draft)); fd.set('text', transcript);
    if (audio) fd.set('audio', audio, 'dettatura');
    try {
      const r = await fetch('/api/estrai', { method: 'POST', body: fd });
      const j = await r.json();
      if (!r.ok) { setStatus(j.error ?? 'Errore, riprova.'); return; }
      (j.draft.items as QuoteItem[]).filter((v) => v.needsCheck).forEach((v) => proposed.current.add(v.id));
      setDraft(j.draft);
      if (j.transcript) setTranscript((t) => (t ? t + ' ' : '') + j.transcript);
      setStatus(`Fatto: ${j.added} nuove, ${j.changed} corrette, ${j.removed} tolte.${j.notes.length ? ' ' + j.notes.join(', ') : ''}`);
    } catch { setStatus('Connessione assente: riprova.'); } finally { setBusy(false); }
  }

  async function onMic() {
    if (rec.recording) { const blob = await rec.stop(); if (blob) await send(blob); }
    else await rec.start();
  }

  function edit(id: string, patch: Partial<QuoteItem>, field: string) {
    if (proposed.current.has(id)) { corrected.current.add(id); fields.current.add(field); }
    setDraft((d) => ({ ...d, items: d.items.map((v) => (v.id === id ? { ...v, ...patch, needsCheck: false } : v)) }));
  }

  const t = totals(draft.items);
  const blocking = draft.items.some((v) => hardIssues(v).length);
  const toCheck = draft.items.some((v) => v.needsCheck);

  return (
    <main>
      <section className="card center" aria-labelledby="h-detta">
        <h1 id="h-detta" style={{ fontSize: '1.2rem', margin: 0 }}>Detta il preventivo</h1>
        <button className={'mic' + (rec.recording ? ' rec' : '')} onClick={onMic} disabled={busy} aria-pressed={rec.recording}
          aria-label={rec.recording ? 'Ferma e compila' : 'Tocca e parla'}>{rec.recording ? '■' : '🎙'}</button>
        <p className="muted" role="status">{rec.error ?? (rec.recording ? 'Ti ascolto: tocca per fermare.' : status || 'Tocca e parla: cliente, lavorazioni e misure.')}</p>
      </section>

      {draft.questions.length > 0 && (
        <section className="card" style={{ background: 'var(--warnbg)' }}>
          <strong>Mi mancano queste informazioni:</strong>
          <ul>{draft.questions.map((q) => <li key={q}>{q}</li>)}</ul>
          <p className="muted">Rispondi col microfono: si aggiunge a quanto già detto.</p>
        </section>
      )}

      {draft.items.length > 0 && (
        <section className="card" aria-labelledby="h-voci">
          <h2 id="h-voci" style={{ fontSize: '1.05rem', marginTop: 0 }}>Controlla {draft.client.nome && `· ${draft.client.nome}`}</h2>
          {draft.items.map((v, i) => {
            const c = lineCalc(v);
            return (
              <div key={v.id} className={'voce' + (v.needsCheck ? ' check' : '')}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong>{i + 1}. {breveOf(v.descr)}</strong>
                  {v.needsCheck && <span className="chip">Da verificare</span>}
                </div>
                {v.evidence && <p className="muted" style={{ margin: '4px 0' }}>Dal dettato: «{v.evidence}»</p>}
                <div className="row">
                  <label>Quantità <input inputMode="decimal" defaultValue={fmtNum(v.qty)} size={6}
                    onBlur={(e) => edit(v.id, { qty: parseNumber(e.target.value) }, 'qty')} /></label> {v.unit}
                  <label>€ <input inputMode="decimal" defaultValue={v.priceCents == null ? '' : fmtNum(v.priceCents / 100)} size={6}
                    onBlur={(e) => { const n = parseNumber(e.target.value); edit(v.id, { priceCents: n == null ? null : Math.round(n * 100), priceSource: 'manuale' }, 'price'); }} /></label>
                  <span style={{ marginLeft: 'auto', fontWeight: 700 }}>{c.ok ? fmtEuro(c.subCents) : '—'}</span>
                  {v.needsCheck && <button className="btn" onClick={() => edit(v.id, {}, 'none')}>Conferma</button>}
                </div>
                {hardIssues(v).length > 0 && <p style={{ color: 'var(--red)', margin: '4px 0 0' }}>{hardIssues(v).join(', ')}</p>}
              </div>
            );
          })}
          <p style={{ fontSize: '1.15rem', fontWeight: 700 }}>Totale {fmtEuro(t.totalCents)} <span className="muted">IVA inclusa</span></p>
          <div className="row">
            <button className="btn primary" disabled={blocking || toCheck}
              onClick={() => { /* settimana 3: POST /api/preventivi/[id]/pdf + navigator.share */ setFbOpen(true); }}>
              Genera e invia
            </button>
            <button className="btn" onClick={() => { setDraft(EMPTY); setTranscript(''); setStatus(''); proposed.current.clear(); corrected.current.clear(); fields.current.clear(); }}>Nuovo</button>
          </div>
        </section>
      )}

      <FeedbackDialog open={fbOpen} onClose={() => setFbOpen(false)} quoteId={null}
        metrics={{ itemsProposed: proposed.current.size, itemsCorrected: corrected.current.size, fieldsCorrected: [...fields.current].filter((f) => f !== 'none') }} />
    </main>
  );
}
