/**
 * Données de seed : déterministes (aucun aléa), sans dépendance de type Faker.
 * Deux exécutions produisent exactement les mêmes comptes, ce qui rend le seed
 * idempotent (un compte est retrouvé par son email).
 */

/** Mot de passe de TOUS les comptes de seed. Conforme à la politique (12+ caractères, complexité). */
export const SEED_PASSWORD = 'Admin-Password1!';

/** Domaine réservé (RFC 2606) : aucun mail ne peut partir vers une vraie boîte. */
export const SEED_EMAIL_DOMAIN = 'seed.test';

export const DEFAULT_COUNT = 10;

export type Gender = 'MALE' | 'FEMALE';
export type AccountPrefix = 'user' | 'admin';

export interface SeedAccount {
  index: number;
  email: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  /** Date de naissance complète `AAAA-MM-JJ` (toujours majeure, jour ≤ 28). */
  birthdate: string;
}

const MALE_FIRST_NAMES = [
  'Lucas',
  'Hugo',
  'Louis',
  'Gabriel',
  'Arthur',
  'Jules',
  'Adam',
  'Léo',
  'Nathan',
  'Paul',
] as const;

const FEMALE_FIRST_NAMES = [
  'Emma',
  'Léa',
  'Chloé',
  'Camille',
  'Inès',
  'Manon',
  'Jade',
  'Louise',
  'Alice',
  'Zoé',
] as const;

const LAST_NAMES = [
  'Martin',
  'Bernard',
  'Dubois',
  'Thomas',
  'Robert',
  'Richard',
  'Petit',
  'Durand',
  'Leroy',
  'Moreau',
] as const;

const FIRST_BIRTH_YEAR = 1960;
const BIRTH_YEAR_SPAN = 45; // 1960 → 2004, toujours ≥ 15 ans et ≤ 120 ans
const BIRTH_MONTHS = 12;
const BIRTH_DAYS = 28; // ≤ 28 : valide dans tous les mois, jamais de 29 février

const pad = (n: number) => String(n).padStart(2, '0');

/** Date de naissance déterministe n°`index` : année, mois et jour qui varient. */
export function buildBirthdate(index: number): string {
  const year = FIRST_BIRTH_YEAR + ((index * 7) % BIRTH_YEAR_SPAN);
  const month = 1 + ((index * 5) % BIRTH_MONTHS);
  const day = 1 + ((index * 11) % BIRTH_DAYS);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function seedEmail(prefix: AccountPrefix, index: number): string {
  return `${prefix}${index}@${SEED_EMAIL_DOMAIN}`;
}

/** Compte n°`index` (à partir de 1) : alterne homme/femme, noms et années variés. */
export function buildAccount(
  prefix: AccountPrefix,
  index: number,
): SeedAccount {
  const gender: Gender = index % 2 === 0 ? 'FEMALE' : 'MALE';
  const firstNames =
    gender === 'FEMALE' ? FEMALE_FIRST_NAMES : MALE_FIRST_NAMES;
  const offset = prefix === 'admin' ? 3 : 0; // décale pour ne pas répéter les mêmes noms
  return {
    index,
    email: seedEmail(prefix, index),
    firstName: firstNames[(index + offset) % firstNames.length],
    lastName: LAST_NAMES[(index * 3 + offset) % LAST_NAMES.length],
    gender,
    birthdate: buildBirthdate(index),
  };
}

export function buildAccounts(
  prefix: AccountPrefix,
  count: number,
): SeedAccount[] {
  return Array.from({ length: count }, (_, i) => buildAccount(prefix, i + 1));
}

/** Entier strictement positif, sinon `fallback` (variable absente) ou une erreur claire. */
export function parseCount(
  raw: string | undefined,
  fallback: number,
  name: string,
): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer (got "${raw}")`);
  }
  return value;
}
