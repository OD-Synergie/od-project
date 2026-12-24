// Audit mensuel des dépendances, à lancer le premier lundi du mois : failles
// connues (`pnpm audit`), paquets obsolètes ou abandonnés (`pnpm outdated`),
// overrides encore utiles ou à retirer, nombre de dépendances, puis les gestes
// de correction. Ne modifie rien.
//
// Usage : node tools/monthly-audit.ts

import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { styleText } from 'node:util';

import { runMain } from './lib/cli.ts';
import { exec } from './lib/exec.ts';
import {
  dependencyTotals,
  outdatedPackages,
  parseJsonOutput,
  severityCounts,
  type OutdatedPackage,
} from './lib/audit.ts';
import {
  analyzeOverride,
  collectParents,
  formatReport,
  lockedPackages,
  parseSelector,
  type Workspace,
} from './lib/overrides.ts';
import { REPO_ROOT } from './lib/paths.ts';

const LINE = '━'.repeat(46);
const GENERATED = /(^|\/)(node_modules|dist|generated)(\/|$)/;
const ICONS = {
  critical: '🔴',
  high: '🟠',
  moderate: '🟡',
  low: '🟢',
} as const;

const pnpm = (args: string[]) => exec.capture('pnpm', args, { cwd: REPO_ROOT });
const section = (title: string) =>
  console.log(styleText('blue', `\n━━━ ${title} ━━━\n`));

/** Rend vrai si des failles ont été trouvées. */
async function auditSection(): Promise<boolean> {
  section(
    '1. Failles connues (pnpm audit, un seul lockfile pour tout le dépôt)',
  );
  const report = await pnpm(['audit', '--audit-level', 'moderate']);
  if (report.code === 0) {
    console.log(
      styleText('green', '✅ Aucune vulnérabilité moderate, high ou critical'),
    );
  } else {
    console.log(styleText('yellow', '⚠️  Vulnérabilités détectées :'));
    console.log(report.stdout);
  }
  // `pnpm audit --json` sort en erreur dès qu'il trouve quelque chose : le
  // code de sortie n'indique pas un échec de la commande.
  const counts = severityCounts(
    parseJsonOutput((await pnpm(['audit', '--json'])).stdout, {}),
  );
  console.log('📊 Par gravité :');
  for (const [severity, count] of Object.entries(counts)) {
    console.log(
      `  ${ICONS[severity as keyof typeof ICONS]} ${severity.padEnd(8)} : ${count}`,
    );
  }
  return report.code !== 0;
}

function printOutdated(packages: readonly OutdatedPackage[]): void {
  for (const pkg of packages) {
    const mark = pkg.deprecated ? styleText('red', ' (DEPRECATED)') : '';
    console.log(
      `  ${pkg.name} ${pkg.current} → ${pkg.latest}${mark}  [${pkg.dependents.join(', ')}]`,
    );
  }
  if (packages.some((pkg) => pkg.deprecated)) {
    console.log(
      styleText(
        'red',
        '\n⚠️  Paquets abandonnés (DEPRECATED) : à remplacer ou supprimer',
      ),
    );
  }
  console.log(
    '\n💡 Avant une mise à jour : CHANGELOG (breaking changes), compatibilité Node.js 24,\n' +
      '   impact sur les E2E (pnpm test:e2e:web) ; analyser le CHANGELOG pour une majeure.',
  );
}

/** Rend vrai si des paquets sont obsolètes. */
async function outdatedSection(): Promise<boolean> {
  section('2. Paquets obsolètes');
  const packages = outdatedPackages(
    parseJsonOutput(
      (await pnpm(['outdated', '-r', '--format', 'json'])).stdout,
      {},
    ),
  );
  if (packages.length === 0) {
    console.log(styleText('green', '✅ Tous les paquets sont à jour'));
    return false;
  }
  console.log(
    styleText(
      'yellow',
      `⚠️  ${packages.length} mise(s) à jour disponible(s) :`,
    ),
  );
  printOutdated(packages);
  return true;
}

/**
 * Manifestes des workspaces : pas ceux des dépendances ni ceux que les builds
 * écrivent (dist/cjs, dist/esm, client Prisma généré).
 */
function workspaces(): Workspace[] {
  return globSync('**/package.json', {
    cwd: REPO_ROOT,
    exclude: (path) => GENERATED.test(path),
  }).map((file) => ({
    dir: join(REPO_ROOT, dirname(file)),
    manifest: JSON.parse(
      readFileSync(join(REPO_ROOT, file), 'utf8'),
    ) as Workspace['manifest'],
  }));
}

/** Réglage de pnpm-workspace.yaml, lu par pnpm lui-même. */
async function pnpmConfig(key: string): Promise<Record<string, string>> {
  const output = await pnpm(['config', 'get', key, '--json']);
  return parseJsonOutput(output.stdout, {}) as Record<string, string>;
}

/** Rend vrai si un override est à retirer, non analysé ou hors plage. */
async function overridesSection(): Promise<boolean> {
  section('3. Overrides (pnpm-workspace.yaml)');
  const overrides = Object.entries(await pnpmConfig('overrides'));
  if (overrides.length === 0) {
    console.log(styleText('green', '✅ Aucun override'));
    return false;
  }
  const names = new Set(
    overrides.flatMap(([key]) => parseSelector(key)?.name ?? []),
  );
  const parents = collectParents({
    pnpmDir: join(REPO_ROOT, 'node_modules', '.pnpm'),
    names,
    workspaces: workspaces(),
    catalog: await pnpmConfig('catalog'),
    locked: lockedPackages(
      readFileSync(join(REPO_ROOT, 'pnpm-lock.yaml'), 'utf8'),
    ),
  });
  const reports = overrides.map(([key, target]) => {
    const name = parseSelector(key)?.name;
    return analyzeOverride(key, target, (name && parents.get(name)) || []);
  });
  for (const report of reports) {
    for (const line of formatReport(report)) console.log(line);
  }
  return reports.some(
    (report) => report.status !== 'useful' || report.outside.length > 0,
  );
}

function statisticsSection(): void {
  section('4. Statistiques');
  const manifests = workspaces().map((workspace) => workspace.manifest);
  const totals = dependencyTotals(manifests);
  console.log(`📊 Dépendances déclarées (${manifests.length} package.json) :`);
  console.log(`  • dependencies    : ${totals.dependencies}`);
  console.log(`  • devDependencies : ${totals.devDependencies}`);
}

const SECURITY_ADVICE = `${styleText('yellow', '🔒 Sécurité :')}
   pnpm audit --audit-level high   # seulement high et critical
   pnpm why <paquet>               # qui dépend du paquet vulnérable
   Corriger en montant la dépendance directe (catalogue de pnpm-workspace.yaml ou
   package.json), ou, pour une dépendance transitive sans correctif amont, par un
   « overrides » borné à la version majeure en cours (cf. pnpm-workspace.yaml).
   pnpm audit --fix écrit ces overrides sans borne haute (>=) : à relire, il peut
   sauter une majeure.
`;

const OVERRIDES_ADVICE = `${styleText('yellow', '🧹 Overrides :')}
   🗑️  à retirer : supprimer la ligne de pnpm-workspace.yaml, pnpm install, puis les tests
   👀 hors plage : version imposée au-delà de ce que le parent déclare ; relancer ses
      tests (prebuild, E2E) à chaque mise à jour, retirer l'override dès qu'il suit
   ❔ non analysé : sélecteur parent>enfant, à vérifier à la main (pnpm why <paquet>)
`;

const UPDATE_ADVICE = `${styleText('blue', '📦 Mises à jour :')}
   pnpm update -r              # mineures et correctifs
   pnpm outdated -r            # détail
   pnpm add <paquet>@^X.0.0    # majeure (lire le CHANGELOG)
`;

function adviceSection(
  vulnerable: boolean,
  outdated: boolean,
  overridesToReview: boolean,
): void {
  section('5. Recommandations');
  if (vulnerable) console.log(SECURITY_ADVICE);
  if (overridesToReview) console.log(OVERRIDES_ADVICE);
  if (outdated) console.log(UPDATE_ADVICE);
  console.log(`${styleText('green', '✅ Après une mise à jour :')}
   pnpm lint ; pnpm check ; pnpm test ; pnpm test:e2e:web`);
  section('6. À noter pour le suivi');
  console.log(`   Date de l'audit : ${new Date().toLocaleDateString('fr-FR')}
   Vulnérabilités trouvées et actions prises, paquets mis à jour, résultats des tests`);
}

await runMain(async () => {
  const month = new Intl.DateTimeFormat('fr-FR', {
    month: 'long',
    year: 'numeric',
  });
  console.log(
    `${LINE}\n📦 Audit mensuel des dépendances — ${month.format(new Date())}\n${LINE}`,
  );
  const vulnerable = await auditSection();
  const outdated = await outdatedSection();
  const overridesToReview = await overridesSection();
  statisticsSection();
  adviceSection(vulnerable, outdated, overridesToReview);
  console.log(`\n${LINE}\n${styleText('green', '✅ Audit terminé')}\n${LINE}`);
});
