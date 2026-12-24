import type { Metadata } from 'next';
import { Signup } from '@pages/public/Signup';

// Page utilitaire (thin content) : pas de valeur SEO → noindex + hors sitemap.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function SignupPage() {
  return <Signup />;
}
