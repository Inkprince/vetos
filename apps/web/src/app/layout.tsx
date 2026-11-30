import { SkipLink, themeScript } from '@vetos/ui';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { Demo } from '@/components/demo';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'VetOS', template: '%s, VetOS' },
  description: 'Appointments, patient records and billing for veterinary clinics.',
  robots: { index: false },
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
