import { createZodDto } from 'nestjs-zod';
import {
  adminActionSchema,
  createAdminRequestSchema,
} from '@od-project/shared';

/**
 * DTOs admin — générés depuis les schémas Zod partagés (`@od-project/shared`).
 * `password` est toujours celui de l'administrateur qui agit.
 */
export class CreateAdminDto extends createZodDto(createAdminRequestSchema) {}

export class AdminActionDto extends createZodDto(adminActionSchema) {}
