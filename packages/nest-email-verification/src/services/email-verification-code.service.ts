import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import {
  OneTimeCodeService,
  type OneTimeCodeTable,
  type PrismaLikeClient,
} from '@od-project/nest-common';
import { EMAIL_VERIFICATION_PRISMA_CLIENT } from '../email-verification.types';

/** Codes de vérification d'email. Règles communes : `OneTimeCodeService`. */
@Injectable()
export class EmailVerificationCodeService extends OneTimeCodeService {
  constructor(@Inject(EMAIL_VERIFICATION_PRISMA_CLIENT) prisma: PrismaClient) {
    super(prisma);
  }

  protected table(client: PrismaLikeClient): OneTimeCodeTable {
    return client.emailVerificationCode;
  }
}
