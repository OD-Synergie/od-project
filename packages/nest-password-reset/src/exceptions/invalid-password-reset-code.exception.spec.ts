import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { InvalidPasswordResetCodeException } from './invalid-password-reset-code.exception';

describe('InvalidPasswordResetCodeException', () => {
  it('is a 400 carrying a stable errorCode', () => {
    const error = new InvalidPasswordResetCodeException();

    expect(error.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(error.errorCode).toBe('INVALID_PASSWORD_RESET_CODE');
    expect(error.getResponse()).toMatchObject({
      errorCode: 'INVALID_PASSWORD_RESET_CODE',
      userMessage: error.userMessage,
      statusCode: HttpStatus.BAD_REQUEST,
    });
  });

  it('keeps its technical and user messages', () => {
    const error = new InvalidPasswordResetCodeException();

    expect(error.userMessage).toBe(
      'Ce code est invalide ou expiré. Demandez un nouveau code de réinitialisation.',
    );
    expect(error.getResponse()).toMatchObject({
      message: 'Invalid, expired or exhausted password reset code',
      userMessage: error.userMessage,
    });
  });
});
