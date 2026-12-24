import { z } from 'zod';

/** Longueur maximale d'une adresse email (RFC 5321). */
export const EMAIL_MAX_LENGTH = 254;
/** Longueur maximale d'un prénom ou d'un nom. */
export const NAME_MAX_LENGTH = 100;
/** Longueur maximale d'un mot de passe saisi pour se connecter ou confirmer. */
export const CURRENT_PASSWORD_MAX_LENGTH = 256;

/** Adresse email, bornée. */
export const emailSchema = z
  .email("Format d'email invalide")
  .max(EMAIL_MAX_LENGTH, "L'email est trop long");

/** Prénom ou nom, requis et borné. */
export function nameSchema(label: 'Le prénom' | 'Le nom') {
  return z
    .string()
    .min(1, `${label} est requis`)
    .max(
      NAME_MAX_LENGTH,
      `${label} ne doit pas dépasser ${NAME_MAX_LENGTH} caractères`,
    );
}

/**
 * Mot de passe saisi pour se connecter ou confirmer une action : non vide et
 * borné, SANS la politique de complexité (elle ne vaut qu'au choix du mot de
 * passe ; à la connexion, elle refuserait un mot de passe correct antérieur à
 * la politique et afficherait la règle au lieu de « Identifiants invalides »).
 */
export const currentPasswordSchema = z
  .string()
  .min(1, 'Le mot de passe est requis')
  .max(CURRENT_PASSWORD_MAX_LENGTH, 'Mot de passe trop long');
