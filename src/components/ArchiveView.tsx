'use client';
import { useMemo, useState } from 'react';
import type { QuoteStatus } from '@/lib/domain/types';
import { QUOTE_STATUSES } from '@/lib/domain/types';
import { search, summary, clientsFrom, type QuoteRecord, type ClientCard } from '@/lib/domain/archive';
import { fmtEuro } from '@/lib/domain/numbers';

export const STATUS_LABEL: Record<QuoteStatus, string> = { bozza: 'Bozza', inviato: 'Inviato', accettato: 'Accettato', rifiutato: 'Rifiutato' };
const day = (iso: string) => new Date(iso).toLocaleDateString('it-IT');

/** Archivio preventivi + rubrica clienti (ricavata dai preventivi). */
export function ArchiveView({ records, currentId, onOpen, onDuplicate, onDelete, onNewFor }: {
  records: QuoteRecord[]; currentId: string | null; onOpen: (id: string) => void; onDuplicate: (id: string) => void;
  onDelete: (id: string) => void; onNewFor: (c: ClientCard) => void;
}) {
  const [q, setQ] = useState('');
  const [st, setSt] = useState<QuoteStatus | 'tutti'>('tutti');
  const list = useMemo(() => search(records, q, st), [records, q, st]);
  const clients = useMemo(() => clientsFrom(records), [records]);
  const count = (s: QuoteStatus) => records.filter((r) => r.status === s).length;
  const accepted = records.filter((r) => r.status === 'accettato').reduce((a, r) => a + summary(r).totaleCents, 0);

  return (
    <main className="wide no-print">
      <section className="card">
        <div className="row between">
          <h1 className="h">Archivio preventivi <span className="muted">({records.length})</span></h1>
          <span className="muted">Accettati: <b>{fmtEuro(accepted)}</b></span>
        </div>
        <div className="row" style={{ margin: '6px 0 12px' }}>
          <input type="search" placeholder="Cerca per cliente, città, numero…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 220 }} aria-label="Cerca" />
          {(['tutti', ...QUOTE_STATUSES] as const).map((s) => (
            <button key={s} className={'btn chipbtn' + (st === s ? ' primary' : '')} aria-pressed={st === s} onClick={() => setSt(s)}>
              {s === 'tutti' ? `Tutti ${records.length}` : `${STATUS_LABEL[s]} ${count(s)}`}
            </button>
          ))}
        </div>
        {list.length === 0 ? <p className="muted empty">{records.length ? 'Nessun preventivo trovato.' : 'Ancora nessun preventivo: si salvano qui da soli mentre li detti.'}</p> : (
          <div className="tablewrap">
            <table className="list">
              <thead><tr><th>Numero</th><th>Cliente</th><th>Oggetto</th><th>Modificato</th><th>Stato</th><th className="r">Totale</th><th /></tr></thead>
              <tbody>
                {list.map((r) => { const s = summary(r); return (
                  <tr key={r.id} className={r.id === currentId ? 'current' : ''}>
                    <td><button className="link" onClick={() => onOpen(r.id)}>{r.number}</button></td>
                    <td>{s.cliente}<div className="muted small">{r.draft.client.citta}</div></td>
                    <td className="small">{r.draft.subject || `${s.voci} ${s.voci === 1 ? 'voce' : 'voci'}`}</td>
                    <td className="small">{day(r.updatedAt)}</td>
                    <td><span className={'st st-' + r.status}>{STATUS_LABEL[r.status]}</span>{r.hash && <span title="Inviato: in sola lettura, con codice di controllo" className="muted small"> 🔒</span>}</td>
                    <td className="r">{fmtEuro(s.totaleCents)}</td>
                    <td className="r nowrap">
                      <button className="btn sm0" onClick={() => onOpen(r.id)}>Apri</button>{' '}
                      <button className="btn sm0" onClick={() => onDuplicate(r.id)} title="Copia come nuova bozza">Duplica</button>{' '}
                      {r.status === 'bozza' && <button className="btn sm0" aria-label={`Elimina ${r.number}`} onClick={() => { if (confirm(`Eliminare la bozza ${r.number}?`)) onDelete(r.id); }}>×</button>}
                    </td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="h">Clienti <span className="muted">({clients.length})</span></h2>
        {clients.length === 0 ? <p className="muted">La rubrica si riempie da sola con i clienti dei preventivi.</p> : (
          <div className="tablewrap">
            <table className="list">
              <thead><tr><th>Cliente</th><th>Indirizzo</th><th>Telefono</th><th className="r">Preventivi</th><th /></tr></thead>
              <tbody>{clients.map((c) => (
                <tr key={c.nome}><td>{c.nome}</td><td className="small">{[c.indirizzo, c.citta].filter(Boolean).join(' — ')}</td><td className="small">{c.telefono}</td>
                  <td className="r">{c.quotes}</td><td className="r"><button className="btn sm0" onClick={() => onNewFor(c)}>+ Preventivo</button></td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
