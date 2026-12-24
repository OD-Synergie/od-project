import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolError } from './cli.ts';
import { parseEnvFile, requireEnvFile } from './env-file.ts';

describe('parseEnvFile', () => {
  it('lit les affectations et ignore commentaires et lignes vides', () => {
    const values = parseEnvFile('# commentaire\n\nA=1\nB=deux mots\n');
    expect(Object.fromEntries(values)).toEqual({ A: '1', B: 'deux mots' });
  });

  it('retire les guillemets simples ou doubles, sans toucher au contenu', () => {
    const values = parseEnvFile(`A="x # pas un commentaire"\nB='y'\nC="a=b"`);
    expect(Object.fromEntries(values)).toEqual({
      A: 'x # pas un commentaire',
      B: 'y',
      C: 'a=b',
    });
  });

  it('coupe un commentaire en fin de valeur sans guillemets', () => {
    expect(parseEnvFile('A=valeur # commentaire').get('A')).toBe('valeur');
  });

  it('garde vide une valeur faite d’espaces, sans lire la ligne suivante', () => {
    const values = parseEnvFile('A=   \nB=2');
    expect(values.get('A')).toBe('');
    expect(values.get('B')).toBe('2');
  });

  it('retient la dernière affectation d’une clé', () => {
    expect(parseEnvFile('A=1\nA=2').get('A')).toBe('2');
  });

  it('accepte les fins de ligne Windows', () => {
    expect(parseEnvFile('A=1\r\nB=2\r\n').get('A')).toBe('1');
  });

  it('ignore une ligne indentée ou mal formée', () => {
    const values = parseEnvFile('  A=1\n1A=2\nexport B=3\nC');
    expect(values.size).toBe(0);
  });
});

describe('requireEnvFile', () => {
  let root: string;
  const spec = (keys: string[]) => ({
    root,
    file: '.env.db',
    source: 'apps/web-back/.env',
    keys,
  });
  const write = (content: string) =>
    writeFileSync(join(root, '.env.db'), content);
  const failure = (keys: string[]) => {
    try {
      requireEnvFile(spec(keys));
    } catch (error) {
      return error as ToolError;
    }
    throw new Error('requireEnvFile aurait dû refuser');
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tools-env-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('rend les valeurs quand le fichier est complet', () => {
    write('POSTGRES_USER=user\nPOSTGRES_DB=mydb\n');
    const values = requireEnvFile(spec(['POSTGRES_USER', 'POSTGRES_DB']));
    expect(values.get('POSTGRES_DB')).toBe('mydb');
  });

  it('refuse un fichier absent, avec la commande pour le créer', () => {
    const error = failure(['POSTGRES_USER']);
    expect(error).toBeInstanceOf(ToolError);
    expect(error.message).toBe('.env.db manquant.');
    expect(error.hint).toBe(
      'cp .env.db.example .env.db, puis y recopier POSTGRES_USER depuis apps/web-back/.env',
    );
  });

  it('refuse un fichier qui contient encore un __REPLACE_…__', () => {
    write('ENCRYPTION_KEY=__REPLACE_WITH_SAME_KEY_AS_WEB_BACK_ENV__\n');
    expect(failure(['ENCRYPTION_KEY']).message).toContain('__REPLACE_');
  });

  it('refuse une clé absente', () => {
    write('POSTGRES_USER=user\n');
    expect(failure(['POSTGRES_USER', 'POSTGRES_DB']).message).toBe(
      'POSTGRES_DB absent ou vide dans .env.db.',
    );
  });

  it('refuse une clé vide ou faite d’espaces', () => {
    write('POSTGRES_USER=""\nPOSTGRES_DB=  \n');
    expect(failure(['POSTGRES_USER']).message).toContain('POSTGRES_USER');
    expect(failure(['POSTGRES_DB']).message).toContain('POSTGRES_DB');
  });
});
