import type { NextConfig } from 'next';
import { join } from 'node:path';

/**
 * Config Next.js — front web (App Router).
 *
 * - `output: 'standalone'` : serveur Node autonome (Dockerfile de prod),
 *   avec un node_modules réduit aux deps réellement tracées.
 * - `outputFileTracingRoot` : en monorepo pnpm, Next doit tracer les deps depuis
 *   la racine du workspace (sinon il s'arrête au dossier de l'app et rate les
 *   deps hissées). cwd au build = dossier de l'app (turbo/pnpm/Docker WORKDIR),
 *   donc deux niveaux au-dessus = racine du monorepo. Silence aussi le warning
 *   "multiple lockfiles".
 * - `transpilePackages` : `@od-project/shared` est un package workspace en TS non
 *   pré-buildé ; Next doit le transpiler comme du code applicatif.
 *
 * Note CSP : pas de `experimental.sri`. Il n'ajoute
 * `integrity=` qu'aux scripts *externes* — les <script> inline RSC restaient
 * bloqués par une CSP `script-src 'self'`, donc il ne résout pas le conflit
 * nonce↔SSG. La protection retenue est la **CSP par zone** (cf. middleware.ts) :
 * nonce strict sur les routes dynamiques, `unsafe-inline` confiné aux pages
 * statiques publiques non sensibles. Le nonce ne dépend pas de SRI.
 */
const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: join(process.cwd(), '..', '..'),
  transpilePackages: ['@od-project/shared'],
};

export default nextConfig;
