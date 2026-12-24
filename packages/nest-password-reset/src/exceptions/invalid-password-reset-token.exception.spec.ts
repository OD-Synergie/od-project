import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { InvalidPasswordResetTokenException } from './invalid-password-reset-token.exception';

describe('InvalidPasswordResetTokenException', () => {
  it('maps to HTTP 400 with a technical message and a user message', () => {
    const ex = new InvalidPasswordResetTokenException();

    expect(ex.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(ex.userMessage).toBe(
      'Ce lien est invalide ou expiré. Demandez un nouveau lien de réinitialisation.',
    );
    expect(ex.getResponse()).toEqual({
      message: 'Invalid or expired password reset token',
      userMessage: ex.userMessage,
      statusCode: HttpStatus.BAD_REQUEST,
    });
  });
});
