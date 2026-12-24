import { Injectable } from '@nestjs/common';
import {
  TotpEnrollmentRequiredException,
  TwoFactorService,
} from '@od-project/nest-two-factor';
import {
  Role,
  User,
  UserNotFoundException,
  UsersService,
} from '@od-project/nest-users';
import {
  AdminAccountProtectedException,
  CannotDeleteOtherAccountException,
} from '../exceptions/auth.exceptions';
import { PasswordConfirmationService } from './password-confirmation.service';

/**
 * Suppression d'un compte par son titulaire, ou d'un compte utilisateur par un
 * administrateur. Règle commune aux deux backs :
 * - chacun supprime son propre compte (sauf le dernier administrateur ou super
 *   administrateur, refusé par `UsersService.deleteUser`) ;
 * - un administrateur, application d'authentification activée, supprime le
 *   compte d'un utilisateur, jamais celui d'un autre administrateur.
 */
@Injectable()
export class AccountDeletionService {
  constructor(
    private readonly usersService: UsersService,
    private readonly passwordConfirmation: PasswordConfirmationService,
    private readonly twoFactor: TwoFactorService,
  ) {}

  /** `password` est celui de `actor`, même pour le compte d'un autre. */
  async delete(args: {
    actor: User;
    targetId: string;
    password: string;
  }): Promise<void> {
    const { actor, targetId, password } = args;
    const own = actor.id === targetId;
    if (!own) this.assertMayDeleteOthers(actor);
    await this.passwordConfirmation.assert(actor.id, password);
    if (!own) await this.assertIsPlainUser(targetId);
    await this.usersService.deleteUser(targetId);
  }

  private assertMayDeleteOthers(actor: User): void {
    if (actor.role !== Role.ADMIN) {
      throw new CannotDeleteOtherAccountException();
    }
    if (this.twoFactor.requiresTotpEnrollment(actor)) {
      throw new TotpEnrollmentRequiredException();
    }
  }

  private async assertIsPlainUser(userId: string): Promise<void> {
    const target = await this.usersService.findUserById(userId);
    if (!target) throw new UserNotFoundException(userId);
    if (target.role !== Role.USER) throw new AdminAccountProtectedException();
  }
}
