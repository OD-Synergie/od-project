import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import {
  OneTimeCodeService,
  type OneTimeCodeTable,
  type PrismaLikeClient,
} from '@od-project/nest-common';
import { PASSWORD_RESET_PRISMA_CLIENT } from '../password-reset.types';

/** Codes de réinitialisation du mot de passe et d'invitation. Règles communes : `OneTimeCodeService`. */
@Injectable()
export class PasswordResetCodeService extends OneTimeCodeService {
  constructor(@Inject(PASSWORD_RESET_PRISMA_CLIENT) prisma: PrismaClient) {
    super(prisma);
  }

  protected table(client: PrismaLikeClient): OneTimeCodeTable {
    return client.passwordResetCode;
  }
}
