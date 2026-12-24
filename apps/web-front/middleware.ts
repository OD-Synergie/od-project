import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Content-Security-Policy — posée ici et non par Traefik
 * (docker-compose.prod.yml), car le SSR Next a besoin d'un nonce par requête
 * que Traefik ne peut pas générer.
 *
 * ## Pourquoi une CSP **par zone**
 *
 * Une CSP scripts vraiment stricte (`script-src 'self'`, sans 'unsafe-inline')
 * est incompatible avec le rendu **statique** d'une app App Router : les pages
 * SSG contiennent des <script> inline (`self.__next_f.push(...)`, payload RSC)
 * que `script-src 'self'` bloque → pas d'hydratation. Ni le nonce seul (injecté uniquement en rendu *dynamique*, donc 0 script nonçé en
 * SSG) ni `experimental.sri` (n'ajoute `integrity=` qu'aux scripts *externes* ;
 * les inline RSC restent bloqués) ne suffisent.
 *
 * Constat : seules `/` (et les futures `company/[slug]`) ont besoin du statique
 * pour le SEO ; home/login/signup/verify-email/forgot-password/reset-password/
 * error sont déjà `noindex`. On confine donc `'unsafe-inline'` aux pages publiques
 * **non sensibles** (statiques) et on met du **nonce strict** partout où vivent
 * credentials & session (dynamique).
 *
 * | Zone            | Routes                                                          | Rendu     | script-src                          |
 * |-----------------|------------------------------------------------------------------|-----------|-------------------------------------|
 * | Publique SEO    | `/`, futures `company/[slug]`                                    | statique  | `'self' 'unsafe-inline'`            |
 * | Tout le reste   | home/login/signup/verify-email/forgot-password/reset-password/error + (app) | dynamique | `'self' 'nonce-…' 'strict-dynamic'` |
 *
 * Le nonce strict n'est appliqué par Next que si la route est rendue en
 * **dynamique** : les pages noncées exportent donc `dynamic = 'force-dynamic'`
 * (cf. app/(public)/layout.tsx et app/(app)/layout.tsx). La landing (app/page.tsx)
 * reste statique → zone unsafe-inline.
 *
 * - **dev** : `Content-Security-Policy-Report-Only` permissif (n'empêche rien,
 *   log les violations). 'unsafe-inline'/'unsafe-eval' tolérés (outillage Next
 *   dev), ws:/wss: pour le HMR. Les e2e tournent en prod (cf. scripts/), donc la
 *   policy par zone n'est vraiment exercée qu'en prod.
 * - **prod** : CSP stricte **par zone** (cf. tableau).
 *
 * `style-src 'unsafe-inline'` est conservé partout (styles injectés par
 * Tailwind/Next — pas un vecteur d'exécution de script).
 */

// Chemins servis en **statique** (SSG/ISR) : pas de nonce possible → unsafe-inline.
// `/` exact uniquement ; `^/company/` à activer quand la feature pages entreprise
// arrivera (elle sera statique/ISR).
function isStaticZone(pathname: string): boolean {
  return pathname === '/';
  // return pathname === '/' || pathname.startsWith('/company/');
}

const COMMON_DIRECTIVES = [
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  'upgrade-insecure-requests',
];

const DEV_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

// Zone statique : pas de nonce (inapplicable en SSG), 'unsafe-inline' assumé.
function staticPolicy(): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    ...COMMON_DIRECTIVES,
  ].join('; ');
}

// Zone dynamique : nonce strict. 'self' reste comme repli pour les navigateurs
// sans 'strict-dynamic'.
function noncedPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    ...COMMON_DIRECTIVES,
  ].join('; ');
}

export function middleware(request: NextRequest): NextResponse {
  const isDev = process.env.NODE_ENV !== 'production';

  if (isDev) {
    const response = NextResponse.next();
    response.headers.set('Content-Security-Policy-Report-Only', DEV_POLICY);
    return response;
  }

  // Prod — zone statique : aucun nonce, aucun header CSP sur la requête (Next
  // doit pouvoir servir le HTML statique tel quel).
  if (isStaticZone(request.nextUrl.pathname)) {
    const response = NextResponse.next();
    response.headers.set('Content-Security-Policy', staticPolicy());
    return response;
  }

  // Prod — zone dynamique : on génère un nonce et on le pose sur le header CSP de
  // la **requête** → c'est ce que Next parse pour injecter le nonce dans les
  // <script> (inline RSC compris). On l'expose aussi en `x-nonce`.
  const nonce = btoa(crypto.randomUUID());
  const policy = noncedPolicy(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  matcher: [
    // Toutes les routes sauf l'API et les assets statiques (pas un document HTML
    // -> pas de CSP de page à poser). On exclut aussi les prefetch / server
    // actions (pas de nouveau document HTML).
    {
      source:
        '/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'next-action' },
      ],
    },
  ],
};
