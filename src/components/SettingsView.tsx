'use client';
import { useRef, useState } from 'react';
import type { CompanySettings } from '@/lib/domain/types';
import type { VatRule } from '@/lib/domain/vat';

/** Dati dell'impresa per il PDF, regola IVA, copia di sicurezza e feedback. */
export function SettingsView({ company, vat, demo, feedbackCount, onCompany, onVat, onBackup, onRestore, onFeedback, onWipe }: {
  company: CompanySettings; vat: VatRule; demo: boolean; feedbackCount: number;
  onCompany: (c: CompanySettings) => void; onVat: (v: VatRule) => void; onBackup: () => void;
  onRestore: (f: File) => Promise<string>; onFeedback: () => void; onWipe: () => void;
}) {
  const [c, setC] = useState(company); const [saved, setSaved] = useState(false); const [msg, setMsg] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const F = (k: keyof CompanySettings, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label>{label}<input value={String(c[k] ?? '')} onChange={(e) => { setSaved(false); setC({ ...c, [k]: k === 'validitaGiorni' ? Number(e.target.value) || 0 : e.target.value }); }} {...props} /></label>
  );
  return (
    <main className="wide no-print">
      <section className="card">
        <h1 className="h">Dati dell'impresa</h1>
        <p className="muted small">Compaiono nell'intestazione e in fondo al preventivo. {demo ? 'Restano solo su questo computer.' : ''}</p>
        <form onSubmit={(e) => { e.preventDefault(); onCompany(c); setSaved(true); }}>
          <div className="grid2">
            {F('ragioneSociale', 'Ragione sociale')}{F('piva', 'Partita IVA', { inputMode: 'numeric' })}
            {F('indirizzo', 'Indirizzo e città')}{F('telefono', 'Telefono', { inputMode: 'tel' })}
            {F('email', 'Email', { type: 'email' })}{F('validitaGiorni', 'Validità offerta (giorni)', { inputMode: 'numeric' })}
          </div>
          <label className="block">IBAN (per il pagamento)<input value={c.iban} placeholder="IT00 X000 0000 0000 0000 0000 000" autoComplete="off" spellCheck={false}
            onChange={(e) => { setSaved(false); setC({ ...c, iban: e.target.value.toUpperCase() }); }} /></label>
          <label className="block">Condizioni stampate nel preventivo (pagamento, tempi, esclusioni)<textarea rows={3} placeholder="es. Pagamento: acconto alla conferma, saldo a fine lavori." value={c.condizioni} onChange={(e) => { setSaved(false); setC({ ...c, condizioni: e.target.value }); }} /></label>
          <button className="btn primary">{saved ? 'Salvato ✓' : 'Salva dati'}</button>
        </form>
      </section>

      <section className="card">
        <h2 className="h">IVA proposta per tipo di cliente</h2>
        <p className="muted small">È una proposta modificabile voce per voce: l'aliquota corretta va confermata con il commercialista.</p>
        <div className="row">
          {(['privato', 'azienda', 'condominio'] as const).map((k) => (
            <label key={k} style={{ width: 150 }}>{k[0]!.toUpperCase() + k.slice(1)}
              <select value={vat[k]} onChange={(e) => onVat({ ...vat, [k]: Number(e.target.value) as VatRule[typeof k] })}>
                {[22, 10, 4, 0].map((r) => <option key={r} value={r}>{r}%</option>)}
              </select></label>
          ))}
        </div>
      </section>

      <section className="card">
        <h2 className="h">Dati e sicurezza</h2>
        {demo && <p className="muted small">In questa versione di prova preventivi, listino e impostazioni sono salvati nel browser di questo computer. Fai una copia di sicurezza ogni settimana: svuotando la cache del browser si perdono.</p>}
        <div className="row">
          <button className="btn primary" onClick={onBackup}>⬇ Salva copia di sicurezza</button>
          <button className="btn" onClick={() => file.current?.click()}>⬆ Ripristina da copia</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setMsg(await onRestore(f)); e.target.value = ''; }} />
        </div>
        <p className="muted small">La copia contiene un codice di controllo SHA-256: al ripristino un file danneggiato o modificato per errore viene rifiutato. Conservala in un posto sicuro (chiavetta o cloud personale): il codice non protegge da chi la altera di proposito.</p>
        {msg && <p role="status" className="small"><b>{msg}</b></p>}
        <hr />
        <div className="row between">
          <div><b>Valutazioni dei preventivi</b><div className="muted small">{feedbackCount} raccolte · solo voti e correzioni, nessun dato dei tuoi clienti</div></div>
          <button className="btn" disabled={!feedbackCount} onClick={onFeedback}>✉ Invia valutazioni a MitiCosmo</button>
        </div>
        <hr />
        <button className="link hard small" onClick={() => { if (confirm('Cancellare TUTTI i dati salvati su questo computer (preventivi, listino, impostazioni)? Fai prima una copia di sicurezza.')) onWipe(); }}>Cancella tutti i dati da questo computer</button>
      </section>
    </main>
  );
}
