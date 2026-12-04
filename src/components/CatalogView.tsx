'use client';
import { useMemo, useState } from 'react';
import type { CatalogItem } from '@/lib/domain/types';
import type { CatalogEdit } from '@/lib/domain/catalog-edit';
import { fmtEuro, fmtNum, parseNumber } from '@/lib/domain/numbers';

const CAT_LABEL: Record<string, string> = { tinteggiatura_interni: 'Tinteggiatura interni', tinteggiatura_esterni: 'Tinteggiatura esterni',
  ferro_ringhiere: 'Ferro e ringhiere', ripristini: 'Ripristini', resina_pavimenti: 'Resine e pavimenti', segnaletica: 'Segnaletica',
  botole_cartongesso: 'Botole e cartongesso', noleggio: 'Noleggi', altro: 'Altro' };

/** Listino modificabile: prezzo, descrizioni, voce attiva/nascosta. Si salvano solo le differenze dal listino incluso. */
export function CatalogView({ items, edits, readOnly, onEdit, onReset, onUpdateCustom, onDeleteCustom }: {
  items: CatalogItem[]; edits: Record<string, CatalogEdit>; readOnly: boolean;
  onEdit: (code: string, e: CatalogEdit) => void; onReset: (code: string) => void;
  onUpdateCustom: (code: string, e: Partial<CatalogItem>) => void; onDeleteCustom: (code: string) => void;
}) {
  const [q, setQ] = useState(''); const [cat, setCat] = useState('tutte'); const [hidden, setHidden] = useState(false);
  const cats = useMemo(() => [...new Set(items.map((c) => c.category))].sort(), [items]);
  const list = items.filter((c) => (cat === 'tutte' || c.category === cat) && (hidden || c.active !== false)
    && (!q || (c.descrShort + ' ' + c.descrLong + ' ' + c.code).toLowerCase().includes(q.toLowerCase())));
  const change = (c: CatalogItem, e: Partial<CatalogItem>) => (c.custom ? onUpdateCustom(c.code, e) : onEdit(c.code, e as CatalogEdit));

  return (
    <main className="wide no-print">
      <section className="card">
        <div className="row between">
          <h1 className="h">Listino prezzi <span className="muted">({items.filter((c) => c.active !== false).length} voci attive)</span></h1>
          <span className="muted small">I prezzi del listino sono quelli che l'app usa nei preventivi.</span>
        </div>
        {readOnly && <p className="card warn small">Nella versione collegata il listino si modifica dal database (prossima versione).</p>}
        <div className="row" style={{ margin: '6px 0 12px' }}>
          <input type="search" placeholder="Cerca una lavorazione…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 200 }} aria-label="Cerca nel listino" />
          <select value={cat} onChange={(e) => setCat(e.target.value)} style={{ width: 'auto' }} aria-label="Categoria">
            <option value="tutte">Tutte le categorie</option>{cats.map((c) => <option key={c} value={c}>{CAT_LABEL[c] ?? c}</option>)}
          </select>
          <label className="inline"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> mostra nascoste</label>
        </div>
        <fieldset disabled={readOnly} className="plain">
          {list.map((c) => {
            const edited = !c.custom && !!edits[c.code];
            return (
              <div key={c.code} className={'lrow' + (c.active === false ? ' off' : '')}>
                <div className="lmain">
                  <input aria-label={`Nome voce ${c.code}`} key={'s' + c.descrShort} defaultValue={c.descrShort} onBlur={(e) => e.target.value.trim() && e.target.value !== c.descrShort && change(c, { descrShort: e.target.value.trim() })} />
                  <div className="muted small">{CAT_LABEL[c.category] ?? c.category} · {c.custom ? 'aggiunta da te' : `usata ${c.historyCount} volte`}
                    {c.minCents != null && c.maxCents != null && !c.custom && <> · storico {fmtEuro(c.minCents)}–{fmtEuro(c.maxCents)}</>}
                    {edited && <> · <b>modificata</b></>}</div>
                  <details className="small"><summary>Testo nel preventivo</summary>
                    <textarea rows={4} key={'l' + c.descrLong} defaultValue={c.descrLong} onBlur={(e) => e.target.value.trim() && e.target.value !== c.descrLong && change(c, { descrLong: e.target.value.trim() })} />
                  </details>
                </div>
                <label className="lprice">€/{c.unit}<input inputMode="decimal" key={'p' + c.priceCents} defaultValue={fmtNum(c.priceCents / 100)} aria-label={`Prezzo ${c.descrShort}`}
                  onBlur={(e) => { const n = parseNumber(e.target.value); if (n != null && n >= 0 && Math.round(n * 100) !== c.priceCents) change(c, { priceCents: Math.round(n * 100) }); }} /></label>
                <div className="lact">
                  <label className="inline small"><input type="checkbox" checked={c.active !== false} onChange={(e) => change(c, { active: e.target.checked })} /> attiva</label>
                  {edited && <button className="link small" onClick={() => onReset(c.code)}>ripristina</button>}
                  {c.custom && <button className="link small hard" onClick={() => { if (confirm(`Eliminare «${c.descrShort}» dal listino?`)) onDeleteCustom(c.code); }}>elimina</button>}
                </div>
              </div>
            );
          })}
          {list.length === 0 && <p className="muted">Nessuna voce trovata.</p>}
        </fieldset>
      </section>
    </main>
  );
}
