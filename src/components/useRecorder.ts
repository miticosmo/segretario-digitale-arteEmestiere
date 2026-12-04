'use client';
import { useRef, useState } from 'react';

/** Registra dal microfono con MediaRecorder (funziona anche su iPhone). L'audio va solo al server, non viene salvato. */
export function useRecorder(maxSeconds = 180) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function start(): Promise<void> {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.start(); rec.current = r; setRecording(true);
      timer.current = setTimeout(() => { void stop(); }, maxSeconds * 1000);
    } catch {
      setError('Microfono non disponibile: controlla i permessi del browser.');
    }
  }

  function stop(): Promise<Blob | null> {
    return new Promise((resolve) => {
      const r = rec.current; if (timer.current) clearTimeout(timer.current);
      if (!r || r.state === 'inactive') { setRecording(false); return resolve(null); }
      r.onstop = () => {
        r.stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        resolve(chunks.current.length ? new Blob(chunks.current, { type: r.mimeType.split(';')[0] }) : null);
      };
      r.stop();
    });
  }
  return { recording, error, start, stop };
}
