/**
 * Re-exports des schémas Zod partagés depuis @od-project/shared.
 * Ce module sert de point d'entrée pour les imports `@schemas/auth.schema`
 * existants dans le front. Les schémas eux-mêmes vivent dans `shared/src/schemas/`.
 */
export {
  loginSchema,
  signupSchema,
  createAdminSchema,
  passwordSchema,
  PASSWORD_POLICY_MESSAGE,
  forgotPasswordSchema,
  resetPasswordSchema,
  loginWithCodeSchema,
  resendLoginCodeSchema,
  verifyTwoFactorSchema,
  changePasswordSchema,
  startTotpSchema,
  confirmTotpSchema,
  replaceTotpSchema,
  type LoginInput as LoginFormData,
  type SignupInput as SignupFormData,
  type CreateAdminInput as CreateAdminFormData,
  type ForgotPasswordInput as ForgotPasswordFormData,
  type ResetPasswordInput as ResetPasswordFormData,
  type LoginWithCodeInput as LoginWithCodeFormData,
  type ResendLoginCodeInput as ResendLoginCodeFormData,
} from '@od-project/shared';
