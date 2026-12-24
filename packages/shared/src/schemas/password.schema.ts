import { z } from 'zod';

/**
 * Politique de mot de passe, appliquée quand un mot de passe est CHOISI
 * (inscription, réinitialisation, activation d'un admin), jamais à la
 * connexion (cf. `loginSchema`) :
 * - 12 caractères minimum, 128 au plus (Argon2 sur une chaîne énorme coûte cher)
 * - au moins une majuscule
 * - au moins une minuscule
 * - au moins un chiffre
 * - au moins un caractère spécial, pris dans `PASSWORD_SPECIAL_CHARS`
 *
 * Cette politique est partagée back + front via @od-project/shared.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Caractères qui comptent comme « spéciaux » : les 32 signes de ponctuation ASCII
 * (liste OWASP, hors espace). Une liste explicite plutôt qu'une exclusion
 * (« tout sauf A-Za-z0-9 ») : sinon un accent (é, ç…), un emoji ou un symbole
 * de clavier validerait la règle.
 *
 * Cela ne limite PAS les caractères acceptés dans un mot de passe : un `é` ou un
 * espace restent permis, ils ne valident simplement pas cette règle.
 */
export const PASSWORD_SPECIAL_CHARS = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';

// Échappe les seuls caractères qui ont un sens dans une classe `[...]` : `\`, `]`, `^`, `-`.
const PASSWORD_SPECIAL_CHAR_REGEX = new RegExp(
  `[${PASSWORD_SPECIAL_CHARS.replace(/[\\\]^-]/g, '\\$&')}]`,
);

export const PASSWORD_POLICY_MESSAGE =
  'Le mot de passe doit contenir au moins 12 caractères, dont une majuscule, une minuscule, un chiffre et un caractère spécial.';

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, PASSWORD_POLICY_MESSAGE)
  .max(
    PASSWORD_MAX_LENGTH,
    `Le mot de passe ne doit pas dépasser ${PASSWORD_MAX_LENGTH} caractères.`,
  )
  .regex(/[A-Z]/, PASSWORD_POLICY_MESSAGE)
  .regex(/[a-z]/, PASSWORD_POLICY_MESSAGE)
  .regex(/[0-9]/, PASSWORD_POLICY_MESSAGE)
  .regex(PASSWORD_SPECIAL_CHAR_REGEX, PASSWORD_POLICY_MESSAGE);
