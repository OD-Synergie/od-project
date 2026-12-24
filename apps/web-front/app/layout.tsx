import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { App } from '@app/App';
import './globals.css';

// Note : Next.js impose un export *default* pour les fichiers spéciaux de l'App
// Router (layout/page/route/sitemap/middleware...). C'est une contrainte du
// framework qui prime sur la convention "pas de default export" du monorepo ;
// elle reste cantonnée à ces fichiers spéciaux, le reste du code garde des
// exports nommés.
// Base des URLs absolues (OG, canonical, sitemap). Surchargeable par env ; défaut
// = domaine principal, servi par le front Next.
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || 'https://mondomain.localhost';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'OD Project',
    template: '%s · OD Project',
  },
  description: '',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <App>{children}</App>
      </body>
    </html>
  );
}
