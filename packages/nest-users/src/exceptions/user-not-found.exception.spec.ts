import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { UserNotFoundException } from './user-not-found.exception';

describe('UserNotFoundException', () => {
  it('exposes a 404 with the userId in the technical message and a generic userMessage', () => {
    const ex = new UserNotFoundException('user-1');

    expect(ex.userMessage).toBe('Utilisateur introuvable');
    expect(ex.getStatus()).toBe(HttpStatus.NOT_FOUND);
    expect(ex.getResponse()).toMatchObject({
      message: 'User with id user-1 not found',
      userMessage: 'Utilisateur introuvable',
      statusCode: HttpStatus.NOT_FOUND,
    });
  });
});
