import type { QuoteDraft } from '@/lib/domain/types';
import { lineCalc, totals } from '@/lib/domain/money';
import { fmtEuro, fmtNum } from '@/lib/domain/numbers';

/** Foglio del preventivo: stessa struttura dei modelli Excel (descrizione, U.M., quantità, prezzo, importo, IVA).
 *  Si stampa con "Salva come PDF" del browser; in modalità completa arriverà il PDF generato dal server. */
export function QuoteSheet({ draft, number, date }: { draft: QuoteDraft; number: string; date: string }) {
  const t = totals(draft.items);
  const byVat = new Map<number, { sub: number; vat: number }>();
  for (const v of draft.items) { const c = lineCalc(v); const g = byVat.get(v.vatRate) ?? { sub: 0, vat: 0 }; g.sub += c.subCents; g.vat += c.vatCents; byVat.set(v.vatRate, g); }
  const c = draft.client;
  return (
    <article className="sheet" aria-label={`Preventivo ${number}`}>
      <header className="sheet-head">
        <img src="/icons/logo-full.svg" alt="Arte e Mestiere" />
        <div className="sheet-meta">
          <h2>PREVENTIVO</h2>
          <div>N. <b>{number}</b></div><div>Data {date}</div>
        </div>
      </header>
      <section className="sheet-client">
        <div className="lbl">Spett.le</div>
        <div><b>{c.nome || '—'}</b></div>
        {(c.indirizzo || c.citta) && <div>{[c.indirizzo, c.citta].filter(Boolean).join(' — ')}</div>}
        {c.telefono && <div>Tel. {c.telefono}</div>}
      </section>
      {draft.subject && <p><b>Oggetto:</b> {draft.subject}</p>}
      <table className="sheet-table">
        <thead><tr><th>#</th><th>Descrizione lavori</th><th>U.M.</th><th className="r">Q.tà</th><th className="r">Prezzo</th><th className="r">Importo</th><th className="r">IVA</th></tr></thead>
        <tbody>
          {draft.items.map((v, i) => { const l = lineCalc(v); return (
            <tr key={v.id}><td>{i + 1}</td><td className="descr">{v.descr}</td><td>{v.unit}</td><td className="r">{fmtNum(v.qty)}</td>
              <td className="r">{v.priceCents == null ? '' : fmtEuro(v.priceCents)}</td><td className="r">{l.ok ? fmtEuro(l.subCents) : ''}</td><td className="r">{v.vatRate}%</td></tr>); })}
        </tbody>
      </table>
      <table className="sheet-tot">
        <tbody>
          <tr><td>Imponibile</td><td className="r">{fmtEuro(t.subCents)}</td></tr>
          {[...byVat.entries()].map(([r, g]) => <tr key={r}><td>IVA {r}% su {fmtEuro(g.sub)}</td><td className="r">{fmtEuro(g.vat)}</td></tr>)}
          <tr className="grand"><td>TOTALE</td><td className="r">{fmtEuro(t.totalCents)}</td></tr>
        </tbody>
      </table>
      <footer className="sheet-foot">
        Prezzi validi 30 giorni dalla data del preventivo. Eventuali lavorazioni non indicate saranno quotate a parte.
        <div className="sign"><span>Per accettazione</span><span>Arte e Mestiere</span></div>
      </footer>
    </article>
  );
}

/** Testo semplice da incollare in WhatsApp o email. */
export function quoteText(draft: QuoteDraft, number: string, date: string): string {
  const t = totals(draft.items);
  const rows = draft.items.map((v, i) => { const l = lineCalc(v); return `${i + 1}. ${v.descr.split(/[.;]/)[0]} — ${fmtNum(v.qty)} ${v.unit} × ${v.priceCents == null ? '?' : fmtEuro(v.priceCents)} = ${l.ok ? fmtEuro(l.subCents) : '?'}`; });
  return [`Preventivo ${number} del ${date} — Arte e Mestiere`, draft.client.nome && `Cliente: ${draft.client.nome}`, '', ...rows, '',
    `Imponibile ${fmtEuro(t.subCents)} · IVA ${fmtEuro(t.vatCents)} · Totale ${fmtEuro(t.totalCents)}`].filter((x) => x !== '' || true).join('\n').replace(/\n{3,}/g, '\n\n');
}
