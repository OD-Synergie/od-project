import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { LastAdminException } from './last-admin.exception';

describe('LastAdminException', () => {
  it('exposes a 409 with a stable errorCode for the front', () => {
    const ex = new LastAdminException();

    expect(ex.userMessage).toBe(
      'Impossible de supprimer le dernier administrateur',
    );
    expect(ex.errorCode).toBe('LAST_ADMIN');
    expect(ex.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(ex.getResponse()).toMatchObject({
      message: 'Cannot delete the last remaining admin',
      userMessage: 'Impossible de supprimer le dernier administrateur',
      errorCode: 'LAST_ADMIN',
      statusCode: HttpStatus.CONFLICT,
    });
  });
});
