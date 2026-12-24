import { z } from 'zod';
import { emailSchema, nameSchema } from './fields.schema.js';

/**
 * Schéma de création d'admin (formulaire du panel). Sans mot de passe pour le
 * nouvel admin : il le définit lui-même après avoir saisi le code reçu par
 * mail.
 */
export const createAdminSchema = z
  .object({
    firstName: nameSchema('Le prénom'),
    lastName: nameSchema('Le nom'),
    email: emailSchema,
  })
  .strict();

export type CreateAdminInput = z.infer<typeof createAdminSchema>;

/** Mot de passe de l'administrateur qui agit (vérifié contre son propre hash). */
const actorPasswordSchema = z
  .string()
  .min(1, 'Le mot de passe est requis')
  .max(256);

/**
 * Action sensible du panel (réinitialisation du TOTP, révocation d'un admin) :
 * confirmée par le mot de passe de l'administrateur qui agit, pour qu'une
 * session volée ne suffise pas.
 */
export const adminActionSchema = z
  .object({
    password: actorPasswordSchema,
  })
  .strict();

export type AdminActionInput = z.infer<typeof adminActionSchema>;

/**
 * Corps de POST /api/admin/users : le nouvel admin, plus le mot de passe de
 * l'administrateur qui le crée (`password`, jamais celui du nouvel admin).
 */
export const createAdminRequestSchema = createAdminSchema
  .extend({ password: actorPasswordSchema })
  .strict();

export type CreateAdminRequest = z.infer<typeof createAdminRequestSchema>;
