import type { Metadata } from 'next';
import { LandingPage } from '@pages/public/LandingPage';

// La page (route) est un Server Component → on peut y exporter `metadata` (SEO).
// Le contenu interactif (boutons → router.push) vit dans LandingPage ('use client').
export const metadata: Metadata = {
  title: 'Connexion ou inscription',
  description: 'Connectez-vous ou créez un compte pour accéder à OD Project.',
  alternates: { canonical: '/' },
  openGraph: {
    title: 'OD Project',
    description: 'Connectez-vous ou créez un compte pour accéder à OD Project.',
    url: '/',
    siteName: 'OD Project',
    type: 'website',
    locale: 'fr_FR',
  },
  twitter: {
    card: 'summary',
    title: 'OD Project',
    description: 'Connectez-vous ou créez un compte pour accéder à OD Project.',
  },
};

export default function Page() {
  return <LandingPage />;
}
