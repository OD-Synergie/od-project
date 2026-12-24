import { Injectable } from '@nestjs/common';
import { SecurityNotifier, SecurityNoticeKind } from '@od-project/nest-audit';
import { PasswordConfirmationService } from '@od-project/nest-auth';
import {
  TotpService,
  TrustedDeviceService,
  type TotpEnrollment,
} from '@od-project/nest-two-factor';
import {
  UserNotFoundException,
  UsersService,
  type User,
} from '@od-project/nest-users';

/**
 * Application d'authentification (TOTP) d'un administrateur connecté :
 * activation et remplacement, en deux étapes chacun (nouveau secret, puis
 * premier code de la nouvelle application).
 */
@Injectable()
export class TotpEnrollmentService {
  constructor(
    private readonly usersService: UsersService,
    private readonly passwordConfirmation: PasswordConfirmationService,
    private readonly totp: TotpService,
    private readonly trustedDevices: TrustedDeviceService,
    private readonly notifier: SecurityNotifier,
  ) {}

  /** Mot de passe confirmé, puis nouveau secret, rendu une seule fois. */
  async startEnrollment(
    userId: string,
    password: string,
  ): Promise<TotpEnrollment> {
    const user = await this.findUser(userId);
    await this.passwordConfirmation.assert(userId, password);
    return this.totp.startEnrollment(user);
  }

  async confirmEnrollment(userId: string, otp: string): Promise<void> {
    await this.totp.confirmEnrollment(userId, otp);
    await this.afterChange(userId, SecurityNoticeKind.TOTP_ENABLED);
  }

  /** Changement de téléphone : mot de passe, puis code de l'application ACTUELLE. */
  async startReplacement(
    userId: string,
    password: string,
    otp: string,
  ): Promise<TotpEnrollment> {
    const user = await this.findUser(userId);
    await this.passwordConfirmation.assert(userId, password);
    return this.totp.startReplacement(user, otp);
  }

  /** `otp` est un code de la NOUVELLE application. */
  async confirmReplacement(userId: string, otp: string): Promise<void> {
    await this.totp.confirmReplacement(userId, otp);
    await this.afterChange(userId, SecurityNoticeKind.TOTP_REPLACED);
  }

  /**
   * Les appareils dispensés jusque-là devront passer par l'application (l'ancien
   * téléphone a pu être perdu), et le titulaire est prévenu.
   */
  private async afterChange(
    userId: string,
    kind: 'TOTP_ENABLED' | 'TOTP_REPLACED',
  ): Promise<void> {
    await this.trustedDevices.revokeAll(userId);
    const user = await this.usersService.findUserById(userId);
    if (user) await this.notifier.notify(user, kind);
  }

  private async findUser(userId: string): Promise<User> {
    const user = await this.usersService.findUserById(userId);
    if (!user) throw new UserNotFoundException(userId);
    return user;
  }
}
