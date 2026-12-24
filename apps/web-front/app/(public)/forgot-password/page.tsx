import type { Metadata } from 'next';
import { ForgotPassword } from '@pages/public/ForgotPassword';

// Page utilitaire (thin content) : pas de valeur SEO → noindex + hors sitemap.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return <ForgotPassword />;
}
