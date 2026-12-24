import pino from 'pino';
import pretty from 'pino-pretty';
import { SENSITIVE_FIELD_WORDS } from '@od-project/shared';

type LogMeta = Record<string, unknown> | Error | undefined;

export interface Logger {
  debug(message: string, meta?: LogMeta): void;
  info(message: string, meta?: LogMeta): void;
  warn(message: string, meta?: LogMeta): void;
  error(message: string, meta?: LogMeta): void;
}

/** Journaux lisibles en dev (pino-pretty). */
// Stryker disable next-line ObjectLiteral,BooleanLiteral: mise en forme des journaux en dev seulement
const PRETTY_OPTIONS = { colorize: true };

// pino-pretty en destination plutôt que par l'option `transport` : celle-ci
// résout la cible dans un thread séparé, à partir du chemin de l'appelant, qui
// n'est pas résolvable quand l'app est empaquetée (`nest build --webpack`).
const p = pino(
  { level: process.env.LOG_LEVEL || 'info' },
  process.env.NODE_ENV !== 'production' ? pretty(PRETTY_OPTIONS) : undefined,
);

// Aucun mot de passe, jeton ou en-tête d'authentification dans un journal : le
// traçage se fait par les id (userId…). Une clé sensible dans la méta est un
// bug, traité selon l'environnement :
// - hors production, une exception : le bug se voit au premier appel ;
// - en production, la valeur est remplacée par `[REDACTED]` et un journal
//   d'erreur nomme la clé. Lever ferait échouer l'action en cours (ou la ferait
//   passer pour un échec) à cause de son seul journal.
// Liste partagée avec global-exception.filter.ts (@od-project/shared).
const SENSITIVE_KEY_PATTERN = new RegExp(SENSITIVE_FIELD_WORDS.join('|'), 'i');
const REDACTED = '[REDACTED]';

/** Parcours en cours : objets déjà copiés (cycles) et clés sensibles trouvées. */
interface Redaction {
  copies: WeakMap<object, unknown>;
  sensitivePaths: string[];
}

function redact(value: unknown, path: string, state: Redaction): unknown {
  if (Array.isArray(value)) return redactArray(value, path, state);
  if (isTraversable(value)) return redactObject(value, path, state);
  return value;
}

/** Un objet qui sait se sérialiser (Date…) est laissé tel quel à pino. */
function isTraversable(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  return typeof (value as { toJSON?: unknown }).toJSON !== 'function';
}

function redactArray(value: unknown[], path: string, state: Redaction) {
  const known = state.copies.get(value);
  if (known) return known;
  const copy: unknown[] = [];
  state.copies.set(value, copy);
  value.forEach((item, i) => copy.push(redact(item, `${path}[${i}]`, state)));
  return copy;
}

function redactObject(
  value: Record<string, unknown>,
  path: string,
  state: Redaction,
) {
  const known = state.copies.get(value);
  if (known) return known;
  const copy: Record<string, unknown> = {};
  state.copies.set(value, copy);
  for (const [key, item] of Object.entries(value)) {
    copy[key] = redactEntry(key, item, `${path}.${key}`, state);
  }
  return copy;
}

function redactEntry(
  key: string,
  value: unknown,
  path: string,
  state: Redaction,
): unknown {
  if (!SENSITIVE_KEY_PATTERN.test(key)) return redact(value, path, state);
  state.sensitivePaths.push(path);
  return REDACTED;
}

function reportSensitiveKeys(paths: string[]): void {
  if (paths.length === 0) return;
  const message =
    `Clé sensible détectée dans la méta de log (${paths.join(', ')}). ` +
    "Tracer par l'id (userId…), ou renommer la clé si sa valeur est anodine.";
  if (process.env.NODE_ENV !== 'production') throw new Error(message);
  p.error(message);
}

const normalizeMeta = (meta?: LogMeta) => {
  // Stryker disable next-line ConditionalExpression: sans meta, la suite renvoie aussi undefined
  if (!meta) return undefined;
  const normalized =
    meta instanceof Error
      ? { err: { message: meta.message, stack: meta.stack } }
      : meta;
  const state: Redaction = { copies: new WeakMap(), sensitivePaths: [] };
  const safe = redactObject(normalized, 'meta', state);
  reportSensitiveKeys(state.sensitivePaths);
  return safe;
};

export const logger: Logger = {
  debug: (message, meta) => p.debug(normalizeMeta(meta), message),
  info: (message, meta) => p.info(normalizeMeta(meta), message),
  warn: (message, meta) => p.warn(normalizeMeta(meta), message),
  error: (message, meta) => p.error(normalizeMeta(meta), message),
};
