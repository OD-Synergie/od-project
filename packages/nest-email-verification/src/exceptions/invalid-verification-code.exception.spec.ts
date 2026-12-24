import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { InvalidVerificationCodeException } from './invalid-verification-code.exception';

describe('InvalidVerificationCodeException', () => {
  const error = new InvalidVerificationCodeException();

  it('is a 400', () => {
    expect(error.getStatus()).toBe(HttpStatus.BAD_REQUEST);
  });

  it('carries a stable errorCode the clients branch on (never on the text)', () => {
    expect(error.errorCode).toBe('INVALID_VERIFICATION_CODE');
    expect(error.getResponse()).toMatchObject({
      errorCode: 'INVALID_VERIFICATION_CODE',
      statusCode: 400,
    });
  });

  it('gives a user message in French that points to asking for a new code', () => {
    expect(error.userMessage).toBe(
      'Ce code est invalide ou expiré. Demandez un nouveau code de vérification.',
    );
  });

  it('keeps its technical message', () => {
    expect(error.getResponse()).toMatchObject({
      message: 'Invalid, expired or exhausted email verification code',
      userMessage: error.userMessage,
    });
  });
});
