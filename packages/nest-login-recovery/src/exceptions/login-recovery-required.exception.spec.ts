import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { LoginRecoveryRequiredException } from './login-recovery-required.exception';

describe('LoginRecoveryRequiredException', () => {
  it('maps to HTTP 403 with a technical message, a user message and an error code', () => {
    const ex = new LoginRecoveryRequiredException();

    expect(ex.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(ex.userMessage).toBe(
      "Compte temporairement bloqué suite à plusieurs échecs de connexion. Un code vous a été envoyé par email pour vous reconnecter (ou, si trop de codes ont été demandés aujourd'hui, un lien pour choisir un nouveau mot de passe, qui débloque aussi le compte).",
    );
    expect(ex.errorCode).toBe('LOGIN_RECOVERY_REQUIRED');
    expect(ex.getResponse()).toEqual({
      message: 'Account blocked pending login recovery code',
      userMessage: ex.userMessage,
      errorCode: ex.errorCode,
      statusCode: HttpStatus.FORBIDDEN,
    });
  });
});
