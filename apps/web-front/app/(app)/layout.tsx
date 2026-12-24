import type { ReactNode } from 'react';
import { AuthGuard } from '@guard/AuthGuard';

// Force le rendu dynamique de toute la zone authentifiée (admin/user-infos).
// Condition pour que le middleware applique le nonce strict de la CSP par zone :
// Next n'injecte le nonce dans les <script> que sur un rendu dynamique. La zone
// authentifiée est non-cacheable par nature → aucun coût.
export const dynamic = 'force-dynamic';

// Layout du groupe authentifié : applique l'AuthGuard (validation client via /me)
// à toutes les pages protégées. L'anti-flash côté serveur est géré par le
// middleware (présence du cookie de session).
export default function AppGroupLayout({ children }: { children: ReactNode }) {
  return <AuthGuard>{children}</AuthGuard>;
}
