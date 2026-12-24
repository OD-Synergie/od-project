import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Login } from '@pages/public/Login';

// Page utilitaire (thin content) : pas de valeur SEO → noindex + hors sitemap.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// Suspense requis : Login lit useSearchParams (signupSuccess/emailToVerify).
export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}
