import { NextResponse } from 'next/server';
import { currentMember } from '@/lib/supabase/server';

/**
 * Settimana 3 — genera il PDF del preventivo con il layout di Arte e Mestiere.
 * Piano:
 *  1. carica quote + quote_items (RLS garantisce che sia della propria azienda);
 *  2. assegna il numero con rpc('next_quote_number') se manca (atomico, niente doppioni);
 *  3. render con @react-pdf/renderer (componente src/components/pdf/QuotePdf.tsx da creare);
 *  4. salva nel bucket privato "preventivi/<org>/<numero>.pdf" e restituisce un URL firmato a breve scadenza;
 *  5. il client usa navigator.share({ files: [pdf] }) per WhatsApp/email.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentMember();
  if (!me) return NextResponse.json({ error: 'non autenticato' }, { status: 401 });
  const { id } = await params;
  return NextResponse.json({ error: `PDF non ancora implementato (preventivo ${id})` }, { status: 501 });
}
