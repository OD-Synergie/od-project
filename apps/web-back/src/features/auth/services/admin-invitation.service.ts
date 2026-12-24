import { Injectable } from '@nestjs/common';
import {
  InvalidPasswordResetCodeException,
  PasswordResetRequestRateLimiter,
  PasswordResetService,
} from '@od-project/nest-password-reset';
import { Role, UsersService, type User } from '@od-project/nest-users';
import { PrismaService } from '@db-prisma/prisma.service';

/** Activation de son compte par un administrateur invité. */
@Injectable()
export class AdminInvitationService {
  constructor(
    private readonly usersService: UsersService,
    private readonly passwordReset: PasswordResetService,
    private readonly rateLimiter: PasswordResetRequestRateLimiter,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Échange le code reçu par mail contre le jeton qui permet de définir le mot
   * de passe. Email inconnu ou compte sans invitation en attente : même erreur
   * qu'un code faux (anti-énumération).
   */
  async verifyCode(
    email: string,
    code: string,
  ): Promise<{ resetToken: string }> {
    const user = await this.findPendingAdmin(email);
    if (!user) throw new InvalidPasswordResetCodeException();

    const { token } = await this.passwordReset.exchangeCodeForToken({
      userId: user.id,
      code,
    });
    return { resetToken: token };
  }

  /** Renvoie un code d'activation. No-op silencieux si rien n'est en attente. */
  async resendCode(email: string): Promise<void> {
    if (!this.rateLimiter.tryAcquire(email)) return;

    const user = await this.findPendingAdmin(email);
    if (!user) return;

    await this.passwordReset.sendInvitationCode({
      userId: user.id,
      email,
      firstName: user.firstName,
    });
  }

  /** Un admin dont l'email n'est pas encore vérifié n'a pas activé son compte. */
  private async findPendingAdmin(email: string): Promise<User | null> {
    const user = await this.usersService.findUserByEmail(email);
    if (user?.role !== Role.ADMIN) return null;

    const pending = await this.prisma.user.count({
      where: { id: user.id, emailVerifiedAt: null },
    });
    return pending === 1 ? user : null;
  }
}
