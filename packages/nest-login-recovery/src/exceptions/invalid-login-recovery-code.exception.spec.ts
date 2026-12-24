import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { InvalidLoginRecoveryCodeException } from './invalid-login-recovery-code.exception';

describe('InvalidLoginRecoveryCodeException', () => {
  it('maps to HTTP 400 with a technical message, a user message and an error code', () => {
    const ex = new InvalidLoginRecoveryCodeException();

    expect(ex.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(ex.userMessage).toBe(
      'Ce code est invalide ou expiré. Demandez un nouveau code.',
    );
    expect(ex.errorCode).toBe('INVALID_LOGIN_RECOVERY_CODE');
    expect(ex.getResponse()).toEqual({
      message: 'Invalid, expired or exhausted login recovery code',
      userMessage: ex.userMessage,
      errorCode: ex.errorCode,
      statusCode: HttpStatus.BAD_REQUEST,
    });
  });
});
