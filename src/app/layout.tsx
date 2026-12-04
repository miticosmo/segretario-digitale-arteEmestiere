import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Segretario Digitale — Arte e Mestiere',
  manifest: '/manifest.webmanifest',
  icons: { icon: [{ url: '/favicon.ico' }, { url: '/icons/icon-192.png', type: 'image/png' }], apple: '/icons/icon-192.png' },
  applicationName: 'Preventivi Arte e Mestiere',
};
export const viewport: Viewport = { themeColor: '#0f2a7d', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it">
      <body>
        <header className="top no-print">
          <img src="/icons/logo.svg" alt="Arte e Mestiere" />
          <b>Arte e Mestiere</b><span className="sub">Segretario digitale</span>
        </header>
        {children}
      </body>
    </html>
  );
}
