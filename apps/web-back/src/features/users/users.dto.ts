import { createZodDto } from 'nestjs-zod';
import {
  deleteAccountSchema,
  listUsersQuerySchema,
  searchUserSchema,
  updateRgpdConsentSchema,
} from '@od-project/shared';

export class UpdateRgpdConsentDto extends createZodDto(
  updateRgpdConsentSchema,
) {}
export class DeleteAccountDto extends createZodDto(deleteAccountSchema) {}
export class ListUsersQueryDto extends createZodDto(listUsersQuerySchema) {}
export class SearchUserDto extends createZodDto(searchUserSchema) {}
