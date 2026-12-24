import type { Metadata } from 'next';
import { AdminInvitation } from '@pages/public/AdminInvitation';

// Page utilitaire : pas de valeur SEO → noindex + hors sitemap.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// L'email arrive dans le fragment (`#email=`), lu côté navigateur par AdminInvitation.
export default function AdminInvitationPage() {
  return <AdminInvitation />;
}
