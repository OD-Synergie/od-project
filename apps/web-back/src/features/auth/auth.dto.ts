import { createZodDto } from 'nestjs-zod';
import {
  loginSchema,
  signupSchema,
  verifyEmailCodeSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  loginWithCodeSchema,
  resendLoginCodeSchema,
  verifyTwoFactorSchema,
  resendTwoFactorSchema,
  setTwoFactorSchema,
  changePasswordSchema,
  startTotpSchema,
  confirmTotpSchema,
  replaceTotpSchema,
} from '@od-project/shared';

/**
 * DTOs auth — générés depuis les schémas Zod partagés (`@od-project/shared`).
 * `nestjs-zod` produit automatiquement des classes compatibles Swagger + ZodValidationPipe.
 */
export class LoginDto extends createZodDto(loginSchema) {}
export class SignupDto extends createZodDto(signupSchema) {}
export class VerifyEmailCodeDto extends createZodDto(verifyEmailCodeSchema) {}
export class ResendVerificationDto extends createZodDto(
  resendVerificationSchema,
) {}
export class ForgotPasswordDto extends createZodDto(forgotPasswordSchema) {}
export class ResetPasswordDto extends createZodDto(resetPasswordSchema) {}
export class LoginWithCodeDto extends createZodDto(loginWithCodeSchema) {}
export class ResendLoginCodeDto extends createZodDto(resendLoginCodeSchema) {}
export class VerifyTwoFactorDto extends createZodDto(verifyTwoFactorSchema) {}
export class ResendTwoFactorDto extends createZodDto(resendTwoFactorSchema) {}
export class SetTwoFactorDto extends createZodDto(setTwoFactorSchema) {}
export class ChangePasswordDto extends createZodDto(changePasswordSchema) {}
export class StartTotpDto extends createZodDto(startTotpSchema) {}
export class ConfirmTotpDto extends createZodDto(confirmTotpSchema) {}
export class ReplaceTotpDto extends createZodDto(replaceTotpSchema) {}
