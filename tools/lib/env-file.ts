import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ToolError } from './cli.ts';

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;
const QUOTED = /^(["'])(.*)\1$/;
// Sans guillemets, ` #…` est un commentaire (comme pour Docker Compose).
const TRAILING_COMMENT = /\s#.*$/;

function unquote(raw: string): string {
  const value = raw.trim();
  const quoted = QUOTED.exec(value);
  return quoted
    ? (quoted[2] ?? '')
    : value.replace(TRAILING_COMMENT, '').trim();
}

function assignment(line: string): [string, string] | undefined {
  const match = ASSIGNMENT.exec(line);
  return match ? [match[1] ?? '', unquote(match[2] ?? '')] : undefined;
}

/**
 * Lit un fichier `.env` ligne par ligne : `CLÉ=valeur`, guillemets simples ou
 * doubles retirés, lignes vides et commentaires ignorés, la dernière
 * affectation l'emporte. Pas de valeur sur plusieurs lignes ni d'interpolation.
 * (`util.parseEnv` de Node n'est pas utilisé : une valeur faite d'espaces lui
 * fait prendre la ligne suivante comme valeur.)
 */
export function parseEnvFile(content: string): Map<string, string> {
  const entries = content
    .split(/\r?\n/)
    .map(assignment)
    .filter((entry) => entry !== undefined);
  return new Map(entries);
}

export interface RequiredEnvFile {
  root: string;
  /** Chemin relatif à `root`, pour un message lisible. */
  file: string;
  /** `.env` d'où recopier les clés, cité dans la consigne. */
  source: string;
  keys: readonly string[];
}

function assertKeysFilled(
  values: Map<string, string>,
  spec: RequiredEnvFile,
): void {
  const missing = spec.keys.find((key) => !values.get(key));
  if (missing) {
    throw new ToolError(
      `${missing} absent ou vide dans ${spec.file}.`,
      `Le recopier depuis ${spec.source}`,
    );
  }
}

/**
 * Arrête l'outil avec une consigne si le fichier est absent, contient encore
 * un `__REPLACE_…__` de son `.example`, ou laisse vide l'une des clés. À
 * appeler avant tout démarrage (conteneurs, Metro), pour échouer avant
 * d'avoir modifié l'environnement. Rend les valeurs lues.
 */
export function requireEnvFile(spec: RequiredEnvFile): Map<string, string> {
  const path = join(spec.root, spec.file);
  const keys = spec.keys.join(' ');
  if (!existsSync(path)) {
    throw new ToolError(
      `${spec.file} manquant.`,
      `cp ${spec.file}.example ${spec.file}, puis y recopier ${keys} depuis ${spec.source}`,
    );
  }
  const content = readFileSync(path, 'utf8');
  if (content.includes('__REPLACE_')) {
    throw new ToolError(
      `${spec.file} contient encore des valeurs __REPLACE_…__ à remplir.`,
      `Y recopier ${keys} depuis ${spec.source}`,
    );
  }
  const values = parseEnvFile(content);
  assertKeysFilled(values, spec);
  return values;
}
