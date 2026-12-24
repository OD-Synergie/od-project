import { describe, expect, it } from 'vitest';

import {
  dependencyTotals,
  outdatedPackages,
  parseJsonOutput,
  severityCounts,
} from './audit.ts';

describe('severityCounts', () => {
  it('lit les nombres par gravité de pnpm audit --json', () => {
    const audit = {
      advisories: {},
      metadata: {
        vulnerabilities: {
          info: 0,
          low: 3,
          moderate: 25,
          high: 6,
          critical: 1,
        },
      },
    };
    expect(severityCounts(audit)).toEqual({
      critical: 1,
      high: 6,
      moderate: 25,
      low: 3,
    });
  });

  it('compte 0 pour une gravité absente ou un rapport vide', () => {
    expect(
      severityCounts({ metadata: { vulnerabilities: { high: 2 } } }),
    ).toEqual({
      critical: 0,
      high: 2,
      moderate: 0,
      low: 0,
    });
    expect(severityCounts({})).toEqual({
      critical: 0,
      high: 0,
      moderate: 0,
      low: 0,
    });
  });
});

describe('outdatedPackages', () => {
  it('lit les paquets de pnpm outdated -r --format json, triés par nom', () => {
    const outdated = {
      zod: {
        current: '4.1.0',
        latest: '4.2.0',
        isDeprecated: false,
        dependentPackages: [{ name: '@od-project/shared', location: '/x' }],
      },
      'ancien-paquet': {
        current: '1.0.0',
        latest: '1.0.0',
        isDeprecated: true,
      },
    };
    expect(outdatedPackages(outdated)).toEqual([
      {
        name: 'ancien-paquet',
        current: '1.0.0',
        latest: '1.0.0',
        deprecated: true,
        dependents: [],
      },
      {
        name: 'zod',
        current: '4.1.0',
        latest: '4.2.0',
        deprecated: false,
        dependents: ['@od-project/shared'],
      },
    ]);
  });

  it('rend une liste vide quand tout est à jour', () => {
    expect(outdatedPackages({})).toEqual([]);
    expect(outdatedPackages(null)).toEqual([]);
  });
});

describe('dependencyTotals', () => {
  it('additionne les dépendances déclarées', () => {
    const manifests = [
      { dependencies: { a: '1', b: '1' }, devDependencies: { c: '1' } },
      { devDependencies: { d: '1', e: '1' } },
      { name: 'sans dépendances' },
    ];
    expect(dependencyTotals(manifests)).toEqual({
      dependencies: 2,
      devDependencies: 3,
    });
  });
});

describe('parseJsonOutput', () => {
  it('lit le JSON d’une sortie de commande', () => {
    expect(parseJsonOutput('{"a":1}\n', {})).toEqual({ a: 1 });
  });

  it('rend la valeur de repli pour une sortie vide ou illisible', () => {
    expect(parseJsonOutput('', { vide: true })).toEqual({ vide: true });
    expect(parseJsonOutput('ERR_PNPM_AUDIT_BAD_RESPONSE', null)).toBeNull();
  });
});
