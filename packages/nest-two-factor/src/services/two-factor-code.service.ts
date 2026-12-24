import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import {
  OneTimeCodeService,
  type OneTimeCodeTable,
  type PrismaLikeClient,
} from '@od-project/nest-common';
import { TWO_FACTOR_PRISMA_CLIENT } from '../two-factor.types';

/** Codes du second facteur (méthode EMAIL). Règles communes : `OneTimeCodeService`. */
@Injectable()
export class TwoFactorCodeService extends OneTimeCodeService {
  constructor(@Inject(TWO_FACTOR_PRISMA_CLIENT) prisma: PrismaClient) {
    super(prisma);
  }

  protected table(client: PrismaLikeClient): OneTimeCodeTable {
    return client.twoFactorCode;
  }
}
