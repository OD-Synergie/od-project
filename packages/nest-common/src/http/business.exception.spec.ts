import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { BusinessException } from './business.exception';

describe('BusinessException', () => {
  it('exposes the technical message, userMessage and status', () => {
    const ex = new BusinessException(
      'tech detail',
      'message utilisateur',
      HttpStatus.CONFLICT,
    );
    expect(ex.userMessage).toBe('message utilisateur');
    expect(ex.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(ex.getResponse()).toMatchObject({
      message: 'tech detail',
      userMessage: 'message utilisateur',
      statusCode: HttpStatus.CONFLICT,
    });
  });

  it('defaults the status to 400 when omitted', () => {
    const ex = new BusinessException('m', 'u');
    expect(ex.getStatus()).toBe(HttpStatus.BAD_REQUEST);
  });

  it('exposes errorCode when provided, for front-side discrimination without text matching', () => {
    const ex = new BusinessException(
      'tech detail',
      'message utilisateur',
      HttpStatus.FORBIDDEN,
      'SOME_ERROR_CODE',
    );
    expect(ex.errorCode).toBe('SOME_ERROR_CODE');
    expect(ex.getResponse()).toMatchObject({ errorCode: 'SOME_ERROR_CODE' });
  });

  it('leaves errorCode undefined when omitted', () => {
    const ex = new BusinessException('m', 'u');
    expect(ex.errorCode).toBeUndefined();
  });
});
