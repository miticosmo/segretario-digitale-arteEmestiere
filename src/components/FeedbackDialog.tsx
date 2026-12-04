'use client';
import { useEffect, useRef, useState } from 'react';
import { load, save } from '@/lib/client/store';

const ISSUES = [
  ['misure', 'Misure capite male'], ['lavorazione', 'Lavorazione sbagliata'], ['voce_mancante', 'Mancava una voce'],
  ['prezzi', 'Prezzi da sistemare'], ['lento', 'Troppo lento'], ['altro', 'Altro'],
] as const;
type Issue = (typeof ISSUES)[number][0];

/** Popup a fine preventivo: 1 tocco se va bene, 2-3 tocchi se no. Sempre saltabile. */
export function FeedbackDialog(props: {
  open: boolean; onClose: () => void; quoteId: string | null; demo?: boolean;
  metrics: { itemsProposed: number; itemsCorrected: number; fieldsCorrected: string[] };
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<'rate' | 'why'>('rate');
  const [rating, setRating] = useState<'discreto' | 'pessimo' | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);

  useEffect(() => { const d = ref.current; if (!d) return; if (props.open && !d.open) d.showModal(); if (!props.open && d.open) d.close(); }, [props.open]);

  async function send(r: 'ottimo' | 'discreto' | 'pessimo', list: Issue[] = []) {
    // Best effort: un errore qui non deve mai bloccare il lavoro. In demo resta nel browser (esportabile dal menu).
    const body = { quoteId: props.quoteId, rating: r, issues: list, ...props.metrics };
    if (props.demo) save('feedback', [...load<unknown[]>('feedback', []), { ...body, at: new Date().toISOString() }].slice(-500));
    else await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quoteId: props.quoteId, rating: r, issues: list, ...props.metrics }) }).catch(() => {});
    setStep('rate'); setRating(null); setIssues([]); props.onClose();
  }

  return (
    <dialog ref={ref} onClose={props.onClose} aria-labelledby="fb-title">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 id="fb-title" style={{ margin: 0, fontSize: '1.1rem' }}>{step === 'rate' ? 'Com\'è andata con questo preventivo?' : 'Cosa non è andato?'}</h2>
        <button className="btn" aria-label="Chiudi" onClick={props.onClose}>×</button>
      </div>
      {step === 'rate' ? (
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn big" onClick={() => send('ottimo')}>Ottimo</button>
          <button className="btn big" onClick={() => { setRating('discreto'); setStep('why'); }}>Discreto</button>
          <button className="btn big" onClick={() => { setRating('pessimo'); setStep('why'); }}>Pessimo</button>
        </div>
      ) : (
        <>
          <div className="row" style={{ marginTop: 16 }}>
            {ISSUES.map(([k, label]) => (
              <button key={k} className={'btn' + (issues.includes(k) ? ' primary' : '')} aria-pressed={issues.includes(k)}
                onClick={() => setIssues((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))}>{label}</button>
            ))}
          </div>
          <button className="btn primary" style={{ marginTop: 16, width: '100%' }} onClick={() => send(rating!, issues)}>Invia</button>
        </>
      )}
    </dialog>
  );
}
