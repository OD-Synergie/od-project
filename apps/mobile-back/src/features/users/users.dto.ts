import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { deleteAccountSchema } from '@od-project/shared';

const updateRgpdConsentSchema = z
  .object({
    rgpdConsent: z.boolean(),
  })
  .strict();

export class UpdateRgpdConsentDto extends createZodDto(
  updateRgpdConsentSchema,
) {}

/**
 * DTO de suppression de compte : mot de passe de la personne qui supprime
 * (cf. @od-project/shared).
 */
export class DeleteAccountDto extends createZodDto(deleteAccountSchema) {}
