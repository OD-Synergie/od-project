/**
 * Date de naissance : parsing et calcul d'âge EXACT. Les calculs (âge, mois de
 * naissance, affichage) travaillent sur des composantes (année, mois, jour)
 * comparées entre elles, jamais sur un `new Date('1990-05-14')` : celui-ci est
 * interprété en UTC et peut afficher la veille selon le fuseau.
 *
 * Seule exception, volontairement limitée : `isRealCalendarDate` s'appuie sur
 * `Date.UTC` pour savoir si un jour existe (30 février, 29 février d'une année
 * non bissextile…). Voir la note sur les années 0 à 99 à cet endroit.
 */

/** Âge minimum pour s'inscrire (consentement numérique en France). */
export const MIN_SIGNUP_AGE = 15;
/** Au-delà, la date est considérée comme invalide. */
export const MAX_AGE = 120;

export interface DateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Le jour existe-t-il au calendrier ? Construit la date en UTC (pas de fuseau)
 * et vérifie qu'elle ne « déborde » pas (le 30 février devient le 2 mars).
 *
 * Particularité de JavaScript : `Date.UTC` lit les années 0 à 99 comme 1900 à 1999.
 * L'année relue diffère alors de celle fournie, donc ces années sont REFUSÉES (ce
 * qui est voulu pour une date de naissance, et couvert par un test). À partir de
 * l'an 100, le comportement est normal. Si ce contrôle est un jour réécrit (par
 * exemple en arithmétique pure), ce comportement doit être conservé : `MAX_AGE`
 * rejetterait de toute façon ces dates comme trop anciennes.
 */
function isRealCalendarDate({ year, month, day }: DateParts): boolean {
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    // Stryker disable next-line ConditionalExpression: redondant avec le contrôle du jour : un débordement de date change aussi le jour
    check.getUTCMonth() === month - 1 &&
    // Stryker disable next-line ConditionalExpression: redondant avec le contrôle du mois : un débordement de date change aussi le mois
    check.getUTCDate() === day
  );
}

/** Composantes d'une date `AAAA-MM-JJ` réelle (29 février compris), sinon `null`. */
export function parseIsoDate(value: string): DateParts | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const parts = { year: +match[1], month: +match[2], day: +match[3] };
  return isRealCalendarDate(parts) ? parts : null;
}

/**
 * Aujourd'hui, en composantes **UTC** : le résultat est identique sur toutes les machines
 * (navigateur, téléphone, serveur), quel que soit leur fuseau horaire.
 *
 * La date UTC retarde de 1 à 2 h sur la France : pour un âge MINIMUM c'est sans risque
 * (l'âge calculé peut être trop faible de quelques heures le jour d'un anniversaire,
 * jamais trop élevé, donc aucun mineur ne passe).
 */
export function todayParts(now: Date = new Date()): DateParts {
  return {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate(),
  };
}

/** Âge en années révolues à la date `today`. Négatif si la naissance est dans le futur. */
export function ageOn(birth: DateParts, today: DateParts): number {
  const age = today.year - birth.year;
  const birthdayPassed =
    today.month > birth.month ||
    (today.month === birth.month && today.day >= birth.day);
  return birthdayPassed ? age : age - 1;
}

/** Âge exact d'une date `AAAA-MM-JJ`, ou `null` si la date est invalide. */
export function ageFromBirthdate(
  birthdate: string,
  now: Date = new Date(),
): number | null {
  const parts = parseIsoDate(birthdate);
  return parts ? ageOn(parts, todayParts(now)) : null;
}

/**
 * Date `AAAA-MM-JJ` → `JJ/MM/AAAA` pour l'affichage (fr). Travaille sur les
 * composantes : un `new Date('1990-05-14').toLocaleDateString()` peut afficher le
 * 13 selon le fuseau.
 */
export function formatBirthdate(birthdate: string): string {
  const parts = parseIsoDate(birthdate);
  if (!parts) return birthdate;
  const { year, month, day } = parts;
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

/**
 * Mois de naissance, toujours le 1er du mois : `1990-05-14` → `1990-05-01`.
 * C'est la valeur stockée EN CLAIR pour les statistiques SQL ; le jour réel
 * n'y figure pas (il reste dans la date complète chiffrée).
 */
export function birthMonthOf(birthdate: string): string {
  const parts = parseIsoDate(birthdate);
  if (!parts) throw new Error(`Invalid birthdate: ${birthdate}`);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-01`;
}
