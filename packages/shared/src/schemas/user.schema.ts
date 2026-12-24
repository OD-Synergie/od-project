import { z } from 'zod';
import { currentPasswordSchema, emailSchema } from './fields.schema.js';

/**
 * Schéma de mise à jour du consentement RGPD (PATCH /api/users/me/rgpd-consent).
 */
export const updateRgpdConsentSchema = z
  .object({
    rgpdConsent: z.boolean(),
  })
  .strict();

export type UpdateRgpdConsentInput = z.infer<typeof updateRgpdConsentSchema>;

/**
 * Schéma de suppression de compte (DELETE /api/users/:id).
 * Le mot de passe est celui de la personne qui supprime (ré-authentification) :
 * une session volée ne suffit pas à détruire un compte de façon irréversible.
 */
export const deleteAccountSchema = z
  .object({
    password: currentPasswordSchema,
  })
  .strict();

export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

/** Liste paginée des utilisateurs (GET /api/users, administrateurs). */
export const listUsersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).default(1),
  })
  .strict();

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

/**
 * Recherche d'un compte par adresse exacte (POST /api/users/search) : les emails
 * sont chiffrés en base, une recherche partielle est impossible. Dans le corps
 * et non dans l'URL, que le reverse proxy journalise.
 */
export const searchUserSchema = z.object({ email: emailSchema }).strict();

export type SearchUserInput = z.infer<typeof searchUserSchema>;
