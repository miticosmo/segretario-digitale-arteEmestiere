'use client';
import type { CatalogItem, QuoteItem, Unit, VatRate } from '@/lib/domain/types';
import { UNITS, VAT_RATES } from '@/lib/domain/types';
import { hardIssues, lineCalc } from '@/lib/domain/money';
import { fmtEuro, fmtNum, parseNumber } from '@/lib/domain/numbers';
import { breveOf } from '@/lib/domain/text';
import { suggestCatalog, similarPrices } from '@/lib/domain/catalog';

/** Una voce del preventivo: controlli, conferma, doppioni, riferimenti di prezzo per le voci fuori listino. */
export function ItemCard({ v, i, catalog, edit, remove, addToCatalog }: { v: QuoteItem; i: number; catalog: CatalogItem[];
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
