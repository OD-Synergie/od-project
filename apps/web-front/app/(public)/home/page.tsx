import type { Metadata } from 'next';
import { Home } from '@pages/public/Home';

// Page publique sans valeur SEO pour l'instant (contenu d'accueil minimal) :
// noindex, comme les autres pages du groupe (public), et hors sitemap.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function HomePage() {
  return <Home />;
}
