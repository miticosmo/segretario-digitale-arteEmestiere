import { redirect } from 'next/navigation';
import { currentMember } from '@/lib/supabase/server';
import { appMode } from '@/lib/config';

/** Pagina riservata (owner/admin): qualità dell'AI dal lavoro reale. RLS: feedback leggibili solo dagli admin. */
export default async function Admin() {
  if (appMode().mode === 'demo') redirect('/');            // in prova i feedback restano nel browser
  const me = await currentMember();
  if (!me || !['owner', 'admin'].includes(me.role)) redirect('/');
  const { data: sum } = await me.sb.from('quality_summary').select('*').eq('org_id', me.orgId).maybeSingle();
  const { data: low } = await me.sb.from('feedback').select('created_at, rating, issues, items_proposed, items_corrected, quote_id')
    .eq('org_id', me.orgId).neq('rating', 'ottimo').order('created_at', { ascending: false }).limit(20);
  return (
    <main>
      <section className="card">
        <h1 style={{ fontSize: '1.2rem', marginTop: 0 }}>Qualità del Segretario Digitale</h1>
        {sum ? (
          <p>Feedback: {sum.feedback_count} · Ottimo {sum.ottimo} · Discreto {sum.discreto} · Pessimo {sum.pessimo}<br />
            Precisione voci (non corrette a mano): <strong>{sum.accuracy_pct ?? '—'}%</strong></p>
        ) : <p className="muted">Ancora nessun feedback.</p>}
      </section>
      <section className="card">
        <h2 style={{ fontSize: '1.05rem', marginTop: 0 }}>Ultimi preventivi da migliorare</h2>
        <ul>{(low ?? []).map((f, i) => (
          <li key={i}>{new Date(f.created_at).toLocaleDateString('it-IT')} · {f.rating} · {(f.issues as string[]).join(', ') || 'nessun dettaglio'} · corrette {f.items_corrected}/{f.items_proposed}</li>
        ))}</ul>
      </section>
    </main>
  );
}
