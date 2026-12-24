// Contrôle des overrides de pnpm-workspace.yaml : pour chacun, les paquets qui
// dépendent du paquet visé (« parents »), la plage qu'ils déclarent et la
// version qu'ils reçoivent. Un override est utile tant qu'un parent déclare une
// plage qui recoupe les versions visées ; il impose une version « hors plage »
// quand un parent reçoit une version que sa déclaration n'accepte pas.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import semver from 'semver';

/** Paquet et plage de versions visés par un override (`nom@plage`). */
export interface OverrideSelector {
  name: string;
  range: string;
}

/** Un paquet qui dépend du paquet visé. */
export interface Parent {
  /** `nom@version` du parent (nom seul pour un workspace). */
  id: string;
  /** Plage déclarée par le parent. */
  declared: string;
  /** Version reçue, `null` si elle n'est pas installée. */
  received: string | null;
}

export type OverrideStatus = 'useful' | 'removable' | 'unparsed';

export interface OverrideReport {
  key: string;
  target: string;
  status: OverrideStatus;
  /** Parents qui pourraient recevoir une version visée sans l'override. */
  exposed: Parent[];
  /** Parents qui reçoivent une version hors de leur plage déclarée. */
  outside: Parent[];
}

/**
 * `nom@plage` → nom et plage (`*` sans plage). `null` pour une autre forme
 * (`parent>enfant`…), que ce contrôle ne sait pas analyser.
 */
export function parseSelector(key: string): OverrideSelector | null {
  // Dans une plage, `>` précède `=`, un chiffre ou un espace ; devant un nom
  // de paquet, c'est la forme `parent>enfant`.
  if (/>[@a-zA-Z]/.test(key)) return null;
  const { name, range } = splitSelector(key);
  return PACKAGE_NAME.test(name) && semver.validRange(range) !== null
    ? { name, range }
    : null;
}

const PACKAGE_NAME = /^(@[^/\s]+\/)?[^@/\s>]+$/;

function splitSelector(key: string): OverrideSelector {
  const at = key.indexOf('@', 1);
  return at === -1
    ? { name: key, range: '*' }
    : { name: key.slice(0, at), range: key.slice(at + 1) };
}

/** Verdict d'un override à partir des parents du paquet visé. */
export function analyzeOverride(
  key: string,
  target: string,
  parents: readonly Parent[],
): OverrideReport {
  const selector = parseSelector(key);
  if (!selector) {
    return { key, target, status: 'unparsed', exposed: [], outside: [] };
  }
  const exposed = parents.filter((parent) =>
    mayReceive(parent.declared, selector.range),
  );
  const outside = parents.filter((parent) => receivesOutside(parent, target));
  const status = exposed.length > 0 ? 'useful' : 'removable';
  return { key, target, status, exposed, outside };
}

/**
 * La plage déclarée recoupe-t-elle les versions visées ? Une déclaration qui
 * n'est pas une plage semver (`npm:`, `git`…) compte comme exposée : dans le
 * doute, l'override reste utile.
 */
function mayReceive(declared: string, range: string): boolean {
  if (semver.validRange(declared) === null) return true;
  return semver.intersects(declared, range, { includePrerelease: true });
}

/** Version reçue, imposée par l'override, que la déclaration n'accepte pas. */
function receivesOutside(parent: Parent, target: string): boolean {
  if (parent.received === null) return false;
  if (semver.validRange(parent.declared) === null) return false;
  const options = { includePrerelease: true };
  return (
    semver.satisfies(parent.received, target, options) &&
    !semver.satisfies(parent.received, parent.declared, options)
  );
}

/** Lignes du rapport d'un override. */
export function formatReport(report: OverrideReport): string[] {
  const head = `${report.key} → ${report.target}`;
  const lines = [headLine(report, head)];
  for (const parent of report.outside) {
    lines.push(
      `   👀 ${parent.id} demande ${parent.declared}, reçoit ${parent.received} (hors de sa plage)`,
    );
  }
  return lines;
}

function headLine(report: OverrideReport, head: string): string {
  if (report.status === 'unparsed') {
    return `❔ ${head}   sélecteur non analysé`;
  }
  if (report.status === 'removable') {
    return `🗑️  ${head}   à retirer : aucun parent ne demande plus de version visée`;
  }
  const names = report.exposed.map((parent) => parent.id);
  const shown = names.slice(0, 3).join(', ');
  const more = names.length > 3 ? `, +${names.length - 3}` : '';
  return `✅ ${head}   utile (${shown}${more})`;
}

interface Manifest {
  name?: string;
  version?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** Un workspace du dépôt : son dossier et son `package.json`. */
export interface Workspace {
  dir: string;
  manifest: Manifest;
}

function readManifest(path: string): Manifest | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8')) as Manifest;
}

/** Version installée d'une dépendance, vue depuis un dossier `node_modules`. */
function installedVersion(nodeModules: string, name: string): string | null {
  return readManifest(join(nodeModules, name, 'package.json'))?.version ?? null;
}

/**
 * Nom du paquet d'une entrée de `node_modules/.pnpm` : ce qui précède le
 * premier `@` de version (`@a+b@1.0.0_c@2.0.0` → `@a/b`).
 */
export function packageNameOfEntry(entry: string): string | null {
  const at = entry.indexOf('@', 1);
  return at > 0 ? entry.slice(0, at).replace('+', '/') : null;
}

/**
 * Paquets du lockfile (`nom@version`, section `packages:`). `node_modules/.pnpm`
 * garde aussi d'anciennes versions qui n'y figurent plus : seul le lockfile fait
 * foi.
 */
export function lockedPackages(lockfile: string): Set<string> {
  const section = lockfile.split(/^packages:$/m)[1]?.split(/^\S/m)[0] ?? '';
  const keys = section.matchAll(/^ {2}'?(@?[^@\s']+@[^:'(\s]+)'?:/gm);
  return new Set([...keys].map((match) => match[1] ?? ''));
}

/** Sources des parents : paquets installés, lockfile, workspaces, catalogue. */
export interface ParentSources {
  /** Dossier `node_modules/.pnpm` du dépôt. */
  pnpmDir: string;
  /** Paquets visés par les overrides. */
  names: ReadonlySet<string>;
  workspaces: readonly Workspace[];
  /** Catalogue de pnpm-workspace.yaml, pour les dépendances `catalog:`. */
  catalog: Readonly<Record<string, string>>;
  /** Paquets du lockfile (`lockedPackages`). */
  locked: ReadonlySet<string>;
}

type Pair = [name: string, parent: Parent];

/**
 * Parents de chaque paquet visé : paquets installés (`node_modules/.pnpm`) qui
 * figurent au lockfile, et workspaces du dépôt (une dépendance `catalog:` est
 * lue dans le catalogue).
 */
export function collectParents(sources: ParentSources): Map<string, Parent[]> {
  const byName = new Map<string, Map<string, Parent>>();
  for (const [name, parent] of [
    ...installedParents(sources),
    ...workspaceParents(sources),
  ]) {
    const byId = byName.get(name) ?? new Map<string, Parent>();
    byId.set(`${parent.id} ${parent.declared}`, parent);
    byName.set(name, byId);
  }
  return new Map([...byName].map(([name, byId]) => [name, [...byId.values()]]));
}

function installedParents(sources: ParentSources): Pair[] {
  const { pnpmDir } = sources;
  const entries = existsSync(pnpmDir) ? readdirSync(pnpmDir) : [];
  return entries.flatMap((entry) => entryParents(sources, entry));
}

/** Paquet d'une entrée de `node_modules/.pnpm`, s'il figure au lockfile. */
function lockedEntry(
  { pnpmDir, locked }: ParentSources,
  entry: string,
): { id: string; nodeModules: string; manifest: Manifest } | null {
  const own = packageNameOfEntry(entry);
  if (!own) return null;
  const nodeModules = join(pnpmDir, entry, 'node_modules');
  const manifest = readManifest(join(nodeModules, own, 'package.json'));
  if (!manifest) return null;
  const id = `${own}@${manifest.version}`;
  return locked.has(id) ? { id, nodeModules, manifest } : null;
}

function entryParents(sources: ParentSources, entry: string): Pair[] {
  const found = lockedEntry(sources, entry);
  if (!found) return [];
  const { id, nodeModules, manifest } = found;
  const deps = { ...manifest.optionalDependencies, ...manifest.dependencies };
  return Object.entries(deps)
    .filter(([name]) => sources.names.has(name))
    .map(([name, declared]) => [
      name,
      { id, declared, received: installedVersion(nodeModules, name) },
    ]);
}

function workspaceParents(sources: ParentSources): Pair[] {
  return sources.workspaces.flatMap((workspace) =>
    workspacePairs(sources, workspace),
  );
}

function workspacePairs(
  { names, catalog }: ParentSources,
  { dir, manifest }: Workspace,
): Pair[] {
  const deps = { ...manifest.devDependencies, ...manifest.dependencies };
  return Object.entries(deps)
    .filter(([name]) => names.has(name))
    .map(([name, specifier]) => [
      name,
      {
        id: manifest.name ?? dir,
        declared: fromCatalog(name, specifier, catalog),
        received: installedVersion(join(dir, 'node_modules'), name),
      },
    ]);
}

/** Une dépendance `catalog:` prend la version du catalogue. */
function fromCatalog(
  name: string,
  specifier: string,
  catalog: Readonly<Record<string, string>>,
): string {
  return specifier.startsWith('catalog:')
    ? (catalog[name] ?? specifier)
    : specifier;
}
