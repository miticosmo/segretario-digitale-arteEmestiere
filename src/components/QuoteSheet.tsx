import type { CompanySettings, QuoteDraft } from '@/lib/domain/types';
import { lineCalc, totalsWithDiscount } from '@/lib/domain/money';
import { fmtEuro, fmtNum } from '@/lib/domain/numbers';

const plusDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x.toLocaleDateString('it-IT'); };
const discountLabel = (d: QuoteDraft['discount']) => (d && d.value > 0 ? (d.kind === 'pct' ? `Sconto ${fmtNum(d.value)}%` : 'Sconto') : '');

/** Foglio del preventivo (A4): intestazione impresa, cliente, voci, sconto, IVA per aliquota, note, condizioni, codice di controllo.
 *  Si stampa con "Salva come PDF" del browser. */
export function QuoteSheet({ draft, number, date, company, hash }: { draft: QuoteDraft; number: string; date: Date; company: CompanySettings; hash?: string }) {
  const t = totalsWithDiscount(draft.items, draft.discount);
  const c = draft.client;
  return (
    <article className="sheet" aria-label={`Preventivo ${number}`}>
      <header className="sheet-head">
        <div className="sheet-co">
          <img src="/icons/logo-full.svg" alt="" />
          <div className="small">
            <b>{company.ragioneSociale}</b>
            {company.indirizzo && <div>{company.indirizzo}</div>}
            {(company.telefono || company.email) && <div>{[company.telefono && `Tel. ${company.telefono}`, company.email].filter(Boolean).join(' · ')}</div>}
            {company.piva && <div>P.IVA {company.piva}</div>}
          </div>
        </div>
        <div className="sheet-meta">
          <h2>PREVENTIVO</h2>
          <div>N. <b>{number}</b></div><div>Data {date.toLocaleDateString('it-IT')}</div>
          {company.validitaGiorni > 0 && <div className="small">Valido fino al {plusDays(date, company.validitaGiorni)}</div>}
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
          <tr><td>Totale lavori</td><td className="r">{fmtEuro(t.subCents)}</td></tr>
          {t.discountCents > 0 && <><tr><td>{discountLabel(draft.discount)}</td><td className="r">− {fmtEuro(t.discountCents)}</td></tr>
            <tr><td>Imponibile</td><td className="r">{fmtEuro(t.baseCents)}</td></tr></>}
          {t.byVat.map((g) => <tr key={g.rate}><td>IVA {g.rate}% su {fmtEuro(g.baseCents)}</td><td className="r">{fmtEuro(g.vatCents)}</td></tr>)}
          <tr className="grand"><td>TOTALE</td><td className="r">{fmtEuro(t.totalCents)}</td></tr>
        </tbody>
      </table>
      {draft.notes?.trim() && <section className="sheet-notes"><b>Note</b><div>{draft.notes}</div></section>}
      <footer className="sheet-foot">
        {company.condizioni && <div>{company.condizioni}</div>}
        {company.iban && <div>Pagamento con bonifico — IBAN <b>{company.iban}</b>{company.ragioneSociale ? ` intestato a ${company.ragioneSociale}` : ''}</div>}
        <div className="sign"><span>Per accettazione (data e firma)</span><span>{company.ragioneSociale}</span></div>
        {hash && <div className="hash">Codice di controllo SHA-256: {hash.slice(0, 16)}…{hash.slice(-8)} · serve a verificare che il documento corrisponda alla copia archiviata dall'impresa</div>}
      </footer>
    </article>
  );
}

/** Testo semplice da incollare in WhatsApp o email. */
export function quoteText(draft: QuoteDraft, number: string, date: Date, company: CompanySettings): string {
  const t = totalsWithDiscount(draft.items, draft.discount);
  const rows = draft.items.map((v, i) => { const l = lineCalc(v); return `${i + 1}. ${v.descr.split(/[.;]/)[0]} — ${fmtNum(v.qty)} ${v.unit} × ${v.priceCents == null ? '?' : fmtEuro(v.priceCents)} = ${l.ok ? fmtEuro(l.subCents) : '?'}`; });
  return [
    `Preventivo ${number} del ${date.toLocaleDateString('it-IT')} — ${company.ragioneSociale}`,
    draft.client.nome ? `Cliente: ${draft.client.nome}` : '', draft.subject ? `Oggetto: ${draft.subject}` : '', '',
    ...rows, '',
    t.discountCents ? `Totale lavori ${fmtEuro(t.subCents)} · ${discountLabel(draft.discount)} −${fmtEuro(t.discountCents)}` : '',
    `Imponibile ${fmtEuro(t.baseCents)} · IVA ${fmtEuro(t.vatCents)} · Totale ${fmtEuro(t.totalCents)}`,
    draft.notes?.trim() ? `\nNote: ${draft.notes.trim()}` : '',
  ].filter((x, i, a) => x !== '' || (a[i - 1] ?? '') !== '').join('\n').trim();
}
