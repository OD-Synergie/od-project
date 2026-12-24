import type { Metadata } from 'next';
import { ErrorPage } from '@pages/public/ErrorPage';

// Page utilitaire (thin content) : pas de valeur SEO → noindex + hors sitemap.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function ErrorRoute() {
  return <ErrorPage />;
}
