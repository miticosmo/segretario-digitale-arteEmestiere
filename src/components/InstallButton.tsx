'use client';
import { useEffect, useState } from 'react';

/** Registra il service worker e mostra "Installa app" quando Edge/Chrome lo consentono. */
export function InstallButton() {
  const [evt, setEvt] = useState<any>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('/sw.js').catch(() => { /* l'app funziona anche senza */ });
    }
    setInstalled(window.matchMedia('(display-mode: standalone)').matches);
    const on = (e: Event) => { e.preventDefault(); setEvt(e); };
    const done = () => { setInstalled(true); setEvt(null); };
    window.addEventListener('beforeinstallprompt', on); window.addEventListener('appinstalled', done);
    return () => { window.removeEventListener('beforeinstallprompt', on); window.removeEventListener('appinstalled', done); };
  }, []);
  if (installed || !evt) return null;
  return <button className="btn" onClick={async () => { evt.prompt(); await evt.userChoice.catch(() => null); setEvt(null); }}>⬇ Installa app</button>;
}
