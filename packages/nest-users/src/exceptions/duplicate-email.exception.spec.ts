import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { DuplicateEmailException } from './duplicate-email.exception';

describe('DuplicateEmailException', () => {
  it('exposes a 409 with no email value in the technical message and a generic userMessage', () => {
    const ex = new DuplicateEmailException();

    expect(ex.userMessage).toBe('Cet email est déjà utilisé');
    expect(ex.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(ex.getResponse()).toMatchObject({
      message: 'Email already exists',
      userMessage: 'Cet email est déjà utilisé',
      statusCode: HttpStatus.CONFLICT,
    });
  });
});
