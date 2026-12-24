export const SEVERITIES = ['critical', 'high', 'moderate', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** Nombre de vulnérabilités par gravité, depuis `pnpm audit --json`. */
export function severityCounts(audit: unknown): Record<Severity, number> {
  const found =
    (
      audit as {
        metadata?: { vulnerabilities?: Partial<Record<Severity, number>> };
      } | null
    )?.metadata?.vulnerabilities ?? {};
  return Object.fromEntries(
    SEVERITIES.map((severity) => [severity, found[severity] ?? 0]),
  ) as Record<Severity, number>;
}

export interface OutdatedPackage {
  name: string;
  current: string;
  latest: string;
  deprecated: boolean;
  /** Workspaces qui en dépendent. */
  dependents: string[];
}

interface OutdatedEntry {
  current?: string;
  latest?: string;
  isDeprecated?: boolean;
  dependentPackages?: { name: string }[];
}

/** Paquets obsolètes, triés par nom, depuis `pnpm outdated -r --format json`. */
export function outdatedPackages(outdated: unknown): OutdatedPackage[] {
  const entries = Object.entries(
    (outdated ?? {}) as Record<string, OutdatedEntry>,
  );
  return entries
    .map(toOutdatedPackage)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function toOutdatedPackage([name, entry]: [
  string,
  OutdatedEntry,
]): OutdatedPackage {
  const dependents = entry.dependentPackages ?? [];
  return {
    name,
    current: entry.current ?? '?',
    latest: entry.latest ?? '?',
    deprecated: entry.isDeprecated === true,
    dependents: dependents.map((dependent) => dependent.name),
  };
}

interface Manifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const sizeOf = (deps: Record<string, string> | undefined) =>
  Object.keys(deps ?? {}).length;

/** Total des dépendances déclarées dans les `package.json` du dépôt. */
export function dependencyTotals(manifests: readonly unknown[]): {
  dependencies: number;
  devDependencies: number;
} {
  return (manifests as Manifest[]).reduce(
    (totals, manifest) => ({
      dependencies: totals.dependencies + sizeOf(manifest.dependencies),
      devDependencies:
        totals.devDependencies + sizeOf(manifest.devDependencies),
    }),
    { dependencies: 0, devDependencies: 0 },
  );
}

/** JSON d'une sortie de commande ; `fallback` si elle est vide ou illisible. */
export function parseJsonOutput(output: string, fallback: unknown): unknown {
  try {
    return output.trim() ? JSON.parse(output) : fallback;
  } catch {
    return fallback;
  }
}
