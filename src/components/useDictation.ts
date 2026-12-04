'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/* Web Speech API (Edge e Chrome su Windows): trascrive mentre si parla, gratis, senza chiavi.
   Attenzione privacy: il browser invia l'audio al proprio servizio di riconoscimento (Microsoft per Edge,
   Google per Chrome). In modalità completa si usa invece il registratore + Gemini (tariffa a pagamento, UE). */
type Rec = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: any) => void) | null; onerror: ((e: any) => void) | null; onend: (() => void) | null };

export function useDictation() {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Rec | null>(null);
  const finalText = useRef('');
  const wanted = useRef(false);

  useEffect(() => {
    const C = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    setSupported(!!C);
    if (!C) return;
    const r: Rec = new C();
    r.lang = 'it-IT'; r.continuous = true; r.interimResults = true;
    r.onresult = (e: any) => {
      let tmp = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText.current += (finalText.current ? ' ' : '') + t.trim(); else tmp += t;
      }
      setInterim(tmp);
    };
    r.onerror = (e: any) => {
      const m: Record<string, string> = { 'not-allowed': 'Microfono bloccato: consenti l\'accesso dal lucchetto nella barra degli indirizzi.',
        'no-speech': 'Non ho sentito nulla: riprova avvicinandoti al microfono.', network: 'Riconoscimento vocale non raggiungibile: controlla la connessione o scrivi a mano.',
        'audio-capture': 'Nessun microfono trovato.' };
      setError(m[e.error] ?? 'Dettatura interrotta: riprova.');
      if (e.error !== 'no-speech') wanted.current = false;
    };
    r.onend = () => { if (wanted.current) { try { r.start(); return; } catch { /* già avviato */ } } setListening(false); setInterim(''); };
    rec.current = r;
    return () => { wanted.current = false; r.abort(); };
  }, []);

  const start = useCallback(() => {
    if (!rec.current) return; setError(null); finalText.current = ''; setInterim(''); wanted.current = true;
    try { rec.current.start(); setListening(true); } catch { /* doppio clic */ }
  }, []);
  /** Ferma e restituisce il testo detto in questa sessione. */
  const stop = useCallback(async (): Promise<string> => {
    wanted.current = false;
    if (!rec.current) return '';
    await new Promise<void>((res) => { const r = rec.current!; const prev = r.onend; r.onend = () => { prev?.(); res(); }; try { r.stop(); } catch { res(); } setTimeout(res, 1500); });
    const t = finalText.current.trim(); finalText.current = ''; setListening(false); setInterim('');
    return t;
  }, []);
  return { supported, listening, interim, error, start, stop };
}
