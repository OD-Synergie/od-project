import { Module } from '@nestjs/common';
import { AuthCoreModule } from '@od-project/nest-auth';
import { PrismaService } from '@db-prisma/prisma.service';
import { AuthController } from '@features/auth/auth.controller';
import { AuthService } from '@features/auth/auth.service';
import { AdminInvitationService } from '@features/auth/services/admin-invitation.service';
import { TotpEnrollmentService } from '@features/auth/services/totp-enrollment.service';

/**
 * Module `auth` de l'app : contrôleur et ce que l'app ajoute aux parcours
 * communs (`AuthCoreModule`, `@od-project/nest-auth`), réexporté pour les gardes
 * et les autres features.
 */
@Module({
  imports: [AuthCoreModule.forRoot({ prismaProvider: PrismaService })],
  controllers: [AuthController],
  providers: [AuthService, TotpEnrollmentService, AdminInvitationService],
  exports: [AuthCoreModule],
})
export class AuthModule {}
