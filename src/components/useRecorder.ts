'use client';
import { useEffect, useRef, useState } from 'react';

/** Limiti allineati al server (src/lib/server/request-guards.ts): l'audio non deve superare 4 MB. */
export const RECORDER = {
  maxSeconds: 600,                 // 10 minuti: oltre conviene comunque dividere la dettatura
  bitsPerSecond: 32_000,           // Opus mono a 32 kbps: voce chiara, ~240 KB al minuto
  stopAtBytes: 3.6 * 1024 * 1024,  // margine sotto i 4 MB, se il browser ignora il bitrate richiesto
} as const;

/**
 * Registra dal microfono con MediaRecorder (funziona anche su iPhone). L'audio va solo al server, non viene salvato.
 * Si ferma da solo al tempo massimo o vicino al limite di dimensione, e lo segnala in `notice`.
 */
export function useRecorder(maxSeconds: number = RECORDER.maxSeconds) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const bytes = useRef(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoStopped = useRef<Blob | null>(null);
  const waiting = useRef<((b: Blob | null) => void) | null>(null);

  useEffect(() => () => { if (tick.current) clearInterval(tick.current); rec.current?.stream.getTracks().forEach((t) => t.stop()); }, []);

  async function start(): Promise<void> {
    setError(null); setNotice(null); setElapsed(0); autoStopped.current = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
      const r = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: RECORDER.bitsPerSecond });
      chunks.current = []; bytes.current = 0;
      r.ondataavailable = (e) => {
        if (!e.data.size) return;
        chunks.current.push(e.data); bytes.current += e.data.size;
        if (bytes.current >= RECORDER.stopAtBytes && r.state === 'recording') {
          setNotice('Registrazione fermata: era al limite di lunghezza. Premi di nuovo per continuare la dettatura.');
          void finish(true);
        }
      };
      r.start(1000);                                   // un pezzo al secondo: dimensione controllata durante la registrazione
      rec.current = r; setRecording(true);
      const t0 = Date.now();
      tick.current = setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000); setElapsed(s);
        if (s >= maxSeconds) { setNotice(`Registrazione fermata dopo ${Math.round(maxSeconds / 60)} minuti. Premi di nuovo per continuare.`); void finish(true); }
      }, 500);
    } catch {
      setError('Microfono non disponibile: controlla i permessi del browser.');
    }
  }

  /** Chiude la registrazione e restituisce l'audio. Se si è fermata da sola, l'audio resta pronto per il prossimo stop(). */
  function finish(auto = false): Promise<Blob | null> {
    if (tick.current) { clearInterval(tick.current); tick.current = null; }
    const r = rec.current;
    if (!r || r.state === 'inactive') {
      setRecording(false);
      const b = autoStopped.current; autoStopped.current = null;
      return Promise.resolve(b);
    }
    return new Promise((resolve) => {
      r.onstop = () => {
        r.stream.getTracks().forEach((t) => t.stop());
        setRecording(false); rec.current = null;
        const blob = chunks.current.length ? new Blob(chunks.current, { type: (r.mimeType.split(';')[0] || 'audio/webm') }) : null;
        if (auto) {
          // con un ascoltatore (la pagina compila subito) l'audio passa a lui; altrimenti resta per il prossimo stop()
          if (waiting.current) { const cb = waiting.current; waiting.current = null; cb(blob); } else autoStopped.current = blob;
        }
        resolve(blob);
      };
      r.stop();
    });
  }

  const stop = () => finish(false);
  /** Per chi vuole reagire alla fermata automatica (es. compilare subito). */
  const onAutoStop = (cb: (b: Blob | null) => void) => { waiting.current = cb; };
  return { recording, error, notice, elapsed, start, stop, onAutoStop };
}
