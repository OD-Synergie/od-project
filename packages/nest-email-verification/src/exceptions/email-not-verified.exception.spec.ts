import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { EmailNotVerifiedException } from './email-not-verified.exception';

describe('EmailNotVerifiedException', () => {
  it('maps to HTTP 403 with a technical message, a user message and an error code', () => {
    const ex = new EmailNotVerifiedException();

    expect(ex.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(ex.userMessage).toBe(
      "Votre email n'est pas encore vérifié. Cliquez sur le lien reçu par mail ou demandez un nouveau lien.",
    );
    expect(ex.errorCode).toBe('EMAIL_NOT_VERIFIED');
    expect(ex.getResponse()).toEqual({
      message: 'Email not verified',
      userMessage: ex.userMessage,
      errorCode: ex.errorCode,
      statusCode: HttpStatus.FORBIDDEN,
    });
  });
});
