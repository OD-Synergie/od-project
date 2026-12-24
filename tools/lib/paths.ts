import { resolve } from 'node:path';

/** Racine du dépôt (tools/lib/ → ../..), quel que soit le dossier courant. */
export const REPO_ROOT = resolve(import.meta.dirname, '..', '..');
