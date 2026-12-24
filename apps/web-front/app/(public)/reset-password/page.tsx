import type { Metadata } from 'next';
import { ResetPassword } from '@pages/public/ResetPassword';

// Page utilitaire (thin content) : pas de valeur SEO → noindex + hors sitemap.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// Le jeton arrive dans le fragment (`#token=`), lu côté navigateur par ResetPassword.
export default function ResetPasswordPage() {
  return <ResetPassword />;
}
