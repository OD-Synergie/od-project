import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import {
  OneTimeCodeService,
  type OneTimeCodeTable,
  type PrismaLikeClient,
} from '@od-project/nest-common';
import { LOGIN_RECOVERY_PRISMA_CLIENT } from '../login-recovery.types';

/** Codes de récupération de connexion. Règles communes : `OneTimeCodeService`. */
@Injectable()
export class LoginRecoveryCodeService extends OneTimeCodeService {
  constructor(@Inject(LOGIN_RECOVERY_PRISMA_CLIENT) prisma: PrismaClient) {
    super(prisma);
  }

  protected table(client: PrismaLikeClient): OneTimeCodeTable {
    return client.loginRecoveryCode;
  }
}
