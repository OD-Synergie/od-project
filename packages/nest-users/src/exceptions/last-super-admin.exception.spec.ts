import { describe, it, expect } from 'vitest';
import { LastSuperAdminException } from './last-super-admin.exception';

describe('LastSuperAdminException', () => {
  it('answers 409 with a stable errorCode', () => {
    const error = new LastSuperAdminException();
    const body = {
      message: 'Cannot remove the last super administrator',
      userMessage: 'Impossible de retirer le dernier super administrateur.',
      errorCode: 'LAST_SUPER_ADMIN',
      statusCode: 409,
    };
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toEqual(body);
    expect(error.userMessage).toBe(body.userMessage);
    expect(error.errorCode).toBe(body.errorCode);
  });
});
