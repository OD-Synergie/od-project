import type { Metadata } from 'next';
import { VerifyEmail } from '@pages/public/VerifyEmail';

// Page utilitaire (thin content) : pas de valeur SEO → noindex + hors sitemap.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// L'email arrive dans le fragment (`#email=`), lu côté navigateur par VerifyEmail.
export default function VerifyEmailPage() {
  return <VerifyEmail />;
}
