import { Module } from '@nestjs/common';
import { AuthModule } from '@features/auth/auth.module';
import { AdminController } from '@features/admin/admin.controller';
import { AdminService } from '@features/admin/admin.service';

/**
 * Module `admin` — feature de gestion des administrateurs.
 *
 * Importe `AuthModule` : garde d'authentification, mots de passe, second
 * facteur et invitations. `UsersService` et `PrismaService` sont globaux.
 *
 * Pas de port pour AdminService — Prisma direct pour les queries admin-spécifiques.
 */
@Module({
  imports: [AuthModule],
  controllers: [AdminController],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}
