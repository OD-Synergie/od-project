import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { InvalidTwoFactorCodeException } from './invalid-two-factor-code.exception';
import { TwoFactorMandatoryException } from './two-factor-mandatory.exception';
import {
  InvalidTotpCodeException,
  TotpAdminOnlyException,
  TotpAlreadyEnabledException,
  TotpNotEnabledException,
  TotpEnrollmentRequiredException,
  TwoFactorResendUnavailableException,
} from './totp.exceptions';

describe('two-factor exceptions', () => {
  it('InvalidTwoFactorCodeException: 400 with a stable errorCode', () => {
    const e = new InvalidTwoFactorCodeException();
    expect(e.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(e.errorCode).toBe('INVALID_TWO_FACTOR_CODE');
    expect(e.getResponse()).toMatchObject({
      errorCode: 'INVALID_TWO_FACTOR_CODE',
      userMessage: e.userMessage,
      statusCode: 400,
    });
  });

  it('TwoFactorMandatoryException: 403 with a stable errorCode', () => {
    const e = new TwoFactorMandatoryException();
    expect(e.getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(e.errorCode).toBe('TWO_FACTOR_MANDATORY');
    expect(e.getResponse()).toMatchObject({
      errorCode: 'TWO_FACTOR_MANDATORY',
      statusCode: 403,
    });
  });

  it.each([
    [InvalidTotpCodeException, HttpStatus.BAD_REQUEST, 'INVALID_TOTP_CODE'],
    [TotpAlreadyEnabledException, HttpStatus.CONFLICT, 'TOTP_ALREADY_ENABLED'],
    [TotpNotEnabledException, HttpStatus.CONFLICT, 'TOTP_NOT_ENABLED'],
    [TotpAdminOnlyException, HttpStatus.FORBIDDEN, 'TOTP_ADMIN_ONLY'],
    [
      TotpEnrollmentRequiredException,
      HttpStatus.FORBIDDEN,
      'TOTP_ENROLLMENT_REQUIRED',
    ],
    [
      TwoFactorResendUnavailableException,
      HttpStatus.BAD_REQUEST,
      'TWO_FACTOR_RESEND_UNAVAILABLE',
    ],
  ])('%o: status and stable errorCode', (Exception, status, errorCode) => {
    const e = new Exception();
    expect(e.getStatus()).toBe(status);
    expect(e.errorCode).toBe(errorCode);
    expect(e.userMessage.length).toBeGreaterThan(0);
    expect(e.getResponse()).toMatchObject({
      errorCode,
      userMessage: e.userMessage,
      statusCode: status,
    });
  });
});

describe('two-factor exception texts', () => {
  it.each([
    [
      new InvalidTwoFactorCodeException(),
      'Invalid, expired or exhausted two-factor code',
      'Ce code est invalide ou expiré. Demandez un nouveau code, ou reconnectez-vous.',
    ],
    [
      new TwoFactorMandatoryException(),
      'Two-factor authentication is mandatory for this account',
      'La double authentification est obligatoire pour les administrateurs.',
    ],
    [
      new InvalidTotpCodeException(),
      'Invalid or already used TOTP code',
      "Code incorrect ou déjà utilisé. Saisissez le code affiché par votre application d'authentification.",
    ],
    [
      new TotpAlreadyEnabledException(),
      'TOTP is already enabled for this account',
      "Une application d'authentification est déjà activée pour ce compte.",
    ],
    [
      new TotpNotEnabledException(),
      'TOTP is not enabled for this account',
      "Aucune application d'authentification n'est activée pour ce compte.",
    ],
    [
      new TotpEnrollmentRequiredException(),
      'Administrators must enroll an authenticator app first',
      "Activez d'abord votre application d'authentification sur le site web, puis reconnectez-vous.",
    ],
    [
      new TotpAdminOnlyException(),
      'TOTP is reserved to administrators',
      "L'application d'authentification est réservée aux administrateurs.",
    ],
    [
      new TwoFactorResendUnavailableException(),
      'No code is sent for the TOTP method',
      "Aucun code n'est envoyé par mail : ouvrez votre application d'authentification.",
    ],
  ])('%o: technical message and user message', (e, message, userMessage) => {
    expect(e.getResponse()).toMatchObject({ message, userMessage });
    expect(e.userMessage).toBe(userMessage);
  });
});
