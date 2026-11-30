import { SkipLink, themeScript } from '@vetos/ui';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { Demo } from '@/components/demo';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env['PORTAL_URL'] ?? 'http://localhost:3001'),
  title: { default: 'VetOS for pet owners', template: '%s, VetOS' },
  description: 'Book vet visits, read visit summaries and pay invoices online.',
  // A demonstration is not a real clinic, so it stays out of search results.
  ...(process.env['DEMO_MODE'] === 'true' ? { robots: { index: false } } : {}),
  icons: { icon: '/favicon.svg' },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const demoApi = process.env['DEMO_MODE'] === 'true' ? process.env['API_PUBLIC_URL'] : undefined;
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en-AU" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: themeScript }}
        />
      </head>
      <body>
        <SkipLink />
        {demoApi && <Demo apiUrl={demoApi} />}
        {children}
      </body>
    </html>
  );
}
