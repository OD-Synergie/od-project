import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  analyzeOverride,
  collectParents,
  formatReport,
  lockedPackages,
  packageNameOfEntry,
  parseSelector,
  type Parent,
} from './overrides.ts';

const parent = (
  id: string,
  declared: string,
  received: string | null,
): Parent => ({ id, declared, received });

describe('parseSelector', () => {
  it('sépare le nom et la plage, paquet à portée compris', () => {
    expect(parseSelector('ws@>=8.0.0 <8.23.0')).toEqual({
      name: 'ws',
      range: '>=8.0.0 <8.23.0',
    });
    expect(parseSelector('@xmldom/xmldom@>=0.9.0 <0.9.12')).toEqual({
      name: '@xmldom/xmldom',
      range: '>=0.9.0 <0.9.12',
    });
  });

  it('vise toutes les versions sans plage', () => {
    expect(parseSelector('qs')).toEqual({ name: 'qs', range: '*' });
    expect(parseSelector('@scope/pkg')).toEqual({
      name: '@scope/pkg',
      range: '*',
    });
  });

  it.each(['express>qs', 'express@4>qs@<6.0.0', '@a/b>c', 'qs@not-a-range'])(
    'refuse une forme qu’il ne sait pas analyser : %s',
    (key) => {
      expect(parseSelector(key)).toBeNull();
    },
  );
});

describe('analyzeOverride', () => {
  it('est utile tant qu’un parent déclare une plage qui recoupe les versions visées', () => {
    const report = analyzeOverride('ws@>=8.0.0 <8.23.0', '^8.23.0', [
      parent('a@1.0.0', '^8.0.0', '8.23.2'),
      parent('b@1.0.0', '^8.23.0', '8.23.2'),
    ]);
    expect(report.status).toBe('useful');
    expect(report.exposed.map((p) => p.id)).toEqual(['a@1.0.0']);
    expect(report.outside).toEqual([]);
  });

  it('est à retirer quand plus aucun parent ne demande de version visée', () => {
    const report = analyzeOverride('ws@>=8.0.0 <8.23.0', '^8.23.0', [
      parent('b@1.0.0', '^8.23.0', '8.23.2'),
      parent('c@1.0.0', '^7.5.10', '7.5.15'),
    ]);
    expect(report.status).toBe('removable');
    expect(report.exposed).toEqual([]);
  });

  it('est à retirer quand le paquet n’est plus installé', () => {
    expect(analyzeOverride('qs@<6.16.1', '^6.16.1', []).status).toBe(
      'removable',
    );
  });

  it('signale un parent qui reçoit une version hors de sa plage (version exacte, majeure sautée)', () => {
    const exact = parent('body-parser@2.0.0', '6.15.1', '6.16.1');
    const major = parent('simple-plist@1.3.1', '^3.0.5', '5.2.2');
    expect(analyzeOverride('qs@<6.16.1', '^6.16.1', [exact]).outside).toEqual([
      exact,
    ]);
    const plist = analyzeOverride('plist@<5.0.1', '^5.2.2', [major]);
    expect(plist.status).toBe('useful');
    expect(plist.outside).toEqual([major]);
  });

  it('n’impute pas à l’override une version qui ne vient pas de lui', () => {
    const report = analyzeOverride('ws@>=8.0.0 <8.23.0', '^8.23.0', [
      parent('d@1.0.0', '^6.0.0', '7.5.15'),
      parent('e@1.0.0', '^8.0.0', null),
    ]);
    expect(report.outside).toEqual([]);
  });

  it('garde l’override dans le doute (déclaration qui n’est pas une plage)', () => {
    const report = analyzeOverride('qs@<6.16.1', '^6.16.1', [
      parent('f@1.0.0', 'npm:qs@6.0.0', '6.16.1'),
    ]);
    expect(report.status).toBe('useful');
    expect(report.outside).toEqual([]);
  });

  it('ne juge pas un sélecteur qu’il ne sait pas analyser', () => {
    expect(analyzeOverride('express>qs', '^6.16.1', [])).toEqual({
      key: 'express>qs',
      target: '^6.16.1',
      status: 'unparsed',
      exposed: [],
      outside: [],
    });
  });
});

describe('formatReport', () => {
  it('écrit le verdict, puis chaque parent hors de sa plage', () => {
    const report = analyzeOverride('plist@<5.0.1', '^5.2.2', [
      parent('simple-plist@1.3.1', '^3.0.5', '5.2.2'),
    ]);
    expect(formatReport(report)).toEqual([
      '✅ plist@<5.0.1 → ^5.2.2   utile (simple-plist@1.3.1)',
      '   👀 simple-plist@1.3.1 demande ^3.0.5, reçoit 5.2.2 (hors de sa plage)',
    ]);
  });

  it('abrège une longue liste de parents', () => {
    const parents = ['a', 'b', 'c', 'd', 'e'].map((name) =>
      parent(`${name}@1.0.0`, '^8.0.0', '8.23.2'),
    );
    expect(
      formatReport(analyzeOverride('ws@>=8.0.0 <8.23.0', '^8.23.0', parents)),
    ).toEqual([
      '✅ ws@>=8.0.0 <8.23.0 → ^8.23.0   utile (a@1.0.0, b@1.0.0, c@1.0.0, +2)',
    ]);
  });

  it('écrit les verdicts « à retirer » et « non analysé »', () => {
    expect(formatReport(analyzeOverride('qs@<6.16.1', '^6.16.1', []))).toEqual([
      '🗑️  qs@<6.16.1 → ^6.16.1   à retirer : aucun parent ne demande plus de version visée',
    ]);
    expect(formatReport(analyzeOverride('express>qs', '^6.16.1', []))).toEqual([
      '❔ express>qs → ^6.16.1   sélecteur non analysé',
    ]);
  });
});

describe('packageNameOfEntry', () => {
  it.each([
    ['ws@8.23.2', 'ws'],
    ['@xmldom+xmldom@0.9.12', '@xmldom/xmldom'],
    ['@babel+core@7.29.19(supports-color@8.1.1)', '@babel/core'],
    ['prisma@7.10.1_@types+node@24.19.2_53137e7eb82f', 'prisma'],
    [
      '@nestjs+platform-express@11.2.8_@nestjs+common@11.2.8_59246324f089',
      '@nestjs/platform-express',
    ],
    ['lock.yaml', null],
  ])('%s → %s', (entry, name) => {
    expect(packageNameOfEntry(entry)).toBe(name);
  });
});

describe('lockedPackages', () => {
  it('lit les clés de la section packages, paquets à portée compris', () => {
    const lockfile = [
      "lockfileVersion: '9.0'",
      'importers:',
      '  .:',
      '    dependencies:',
      'packages:',
      '  ws@8.23.2:',
      '    resolution: {integrity: sha512-x}',
      "  '@xmldom/xmldom@0.9.12':",
      '    resolution: {integrity: sha512-y}',
      'snapshots:',
      '  qs@6.16.1:',
    ].join('\n');
    expect(lockedPackages(lockfile)).toEqual(
      new Set(['ws@8.23.2', '@xmldom/xmldom@0.9.12']),
    );
  });
});

describe('collectParents', () => {
  let root: string;

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Écrit un paquet installé dans un faux node_modules/.pnpm. */
  function install(
    pnpmDir: string,
    entry: string,
    manifest: Record<string, unknown>,
    links: Record<string, string> = {},
  ) {
    const nodeModules = join(pnpmDir, entry, 'node_modules');
    const own = join(nodeModules, String(manifest.name));
    mkdirSync(own, { recursive: true });
    writeFileSync(join(own, 'package.json'), JSON.stringify(manifest));
    for (const [name, target] of Object.entries(links)) {
      const link = join(nodeModules, name);
      mkdirSync(join(link, '..'), { recursive: true });
      symlinkSync(join(pnpmDir, target, 'node_modules', name), link);
    }
  }

  it('relève la plage déclarée et la version reçue par chaque parent', () => {
    root = mkdtempSync(join(tmpdir(), 'overrides-'));
    const pnpmDir = join(root, 'node_modules', '.pnpm');
    install(pnpmDir, 'qs@6.16.1', { name: 'qs', version: '6.16.1' });
    install(
      pnpmDir,
      'body-parser@2.0.0',
      { name: 'body-parser', version: '2.0.0', dependencies: { qs: '6.15.1' } },
      { qs: 'qs@6.16.1' },
    );
    // Ancienne version restée dans node_modules/.pnpm, absente du lockfile.
    install(
      pnpmDir,
      'body-parser@1.0.0',
      { name: 'body-parser', version: '1.0.0', dependencies: { qs: '6.0.0' } },
      { qs: 'qs@6.16.1' },
    );
    install(pnpmDir, 'other@1.0.0', {
      name: 'other',
      version: '1.0.0',
      dependencies: { lodash: '^4.0.0' },
    });
    const app = join(root, 'apps', 'web');
    mkdirSync(app, { recursive: true });

    const parents = collectParents({
      pnpmDir,
      names: new Set(['qs']),
      workspaces: [
        {
          dir: app,
          manifest: { name: 'web', dependencies: { qs: 'catalog:' } },
        },
      ],
      catalog: { qs: '6.16.1' },
      locked: new Set(['qs@6.16.1', 'body-parser@2.0.0', 'other@1.0.0']),
    });

    expect(parents.get('qs')).toEqual([
      { id: 'body-parser@2.0.0', declared: '6.15.1', received: '6.16.1' },
      { id: 'web', declared: '6.16.1', received: null },
    ]);
    expect(parents.has('lodash')).toBe(false);
  });

  it('rend une table vide sans node_modules', () => {
    root = mkdtempSync(join(tmpdir(), 'overrides-'));
    expect(
      collectParents({
        pnpmDir: join(root, 'absent'),
        names: new Set(['qs']),
        workspaces: [],
        catalog: {},
        locked: new Set(),
      }).size,
    ).toBe(0);
  });
});
