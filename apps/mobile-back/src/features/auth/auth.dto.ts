import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  mobileLoginSchema,
  signupSchema,
  verifyEmailCodeSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordWithCodeSchema,
  loginWithCodeSchema,
  resendLoginCodeSchema,
  verifyTwoFactorSchema,
  resendTwoFactorSchema,
  setTwoFactorSchema,
  changePasswordSchema,
} from '@od-project/shared';

// Refresh token JWT (signé HS256). Borne haute pour éviter les abus côté HTTP
// (un JWT légitime fait < 1kb même avec un payload riche).
// Spécifique au mobile (le web utilise les cookies), donc pas dans @od-project/shared.
const refreshSchema = z
  .object({
    refreshToken: z
      .string()
      .min(1, 'Le refresh token est requis')
      .max(2048, 'Refresh token invalide'),
  })
  .strict();

/** Connexion : identifiants + jeton d'appareil de confiance facultatif. */
export class LoginDto extends createZodDto(mobileLoginSchema) {}
export class SignupDto extends createZodDto(signupSchema) {}
export class RefreshDto extends createZodDto(refreshSchema) {}
export class VerifyEmailCodeDto extends createZodDto(verifyEmailCodeSchema) {}
export class ResendVerificationDto extends createZodDto(
  resendVerificationSchema,
) {}
export class ForgotPasswordDto extends createZodDto(forgotPasswordSchema) {}
export class ResetPasswordDto extends createZodDto(
  resetPasswordWithCodeSchema,
) {}
export class LoginWithCodeDto extends createZodDto(loginWithCodeSchema) {}
export class ResendLoginCodeDto extends createZodDto(resendLoginCodeSchema) {}
export class VerifyTwoFactorDto extends createZodDto(verifyTwoFactorSchema) {}
export class ResendTwoFactorDto extends createZodDto(resendTwoFactorSchema) {}
export class SetTwoFactorDto extends createZodDto(setTwoFactorSchema) {}
export class ChangePasswordDto extends createZodDto(changePasswordSchema) {}
