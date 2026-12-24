import type { ReactNode } from 'react';

// Force le rendu dynamique des pages publiques utilitaires (home/login/signup/
// verify-email/error). C'est la condition pour que le middleware applique le
// nonce strict de la CSP par zone : Next n'injecte le nonce dans les <script>
// que sur un rendu dynamique (en statique, 0 script nonçé). Ces pages sont déjà
// `noindex` → aucun coût SEO, et non-cacheables → aucun coût cache.
//
// ⚠️ Ne PAS déplacer ce force-dynamic vers la landing (app/page.tsx) : elle doit
// rester statique (zone SEO `unsafe-inline`).
export const dynamic = 'force-dynamic';

export default function PublicGroupLayout({
  children,
}: {
  children: ReactNode;
}) {
  return <>{children}</>;
}
