import { Module } from '@nestjs/common';
import { UsersModule as NestUsersModule } from '@od-project/nest-users';
import { PrismaService } from '@db-prisma/prisma.service';
import { AuthModule } from '@features/auth/auth.module';
import { UsersController } from '@features/users/users.controller';

/**
 * Module `users` : enregistre le module global `@od-project/nest-users`
 * (`UsersService` injectable partout) et le contrôleur HTTP de l'app.
 */
@Module({
  imports: [
    AuthModule,
    NestUsersModule.forRoot({ prismaProvider: PrismaService }),
  ],
  controllers: [UsersController],
})
export class UsersModule {}
