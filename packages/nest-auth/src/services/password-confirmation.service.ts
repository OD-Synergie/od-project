import { Inject, Injectable } from '@nestjs/common';
import { UsersService } from '@od-project/nest-users';
import { InvalidCurrentPasswordException } from '../exceptions/auth.exceptions';
import type { PasswordService } from '../ports/password-service.port';

/**
 * Confirmation par mot de passe d'un utilisateur déjà connecté, avant une
 * action sensible : une session volée ne suffit pas. Le mot de passe est
 * toujours celui de la personne qui agit, y compris quand l'action vise un
 * autre compte. Les routes qui l'appellent sont limitées comme la connexion.
 */
@Injectable()
export class PasswordConfirmationService {
  constructor(
    private readonly usersService: UsersService,
    @Inject('PasswordService')
    private readonly passwordService: PasswordService,
  ) {}

  /** Lève `INVALID_PASSWORD` si le mot de passe est absent ou faux. */
  async assert(actorId: string, password: string | undefined): Promise<void> {
    const hash = await this.usersService.findPasswordHashById(actorId);
    const valid =
      hash !== null &&
      password !== undefined &&
      (await this.passwordService.verify(hash, password));
    if (!valid) throw new InvalidCurrentPasswordException();
  }
}
