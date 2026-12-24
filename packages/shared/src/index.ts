// Enums
export { Role } from './enums/role.js';
export { Gender } from './enums/gender.js';

// Sécurité
export { SENSITIVE_FIELD_WORDS } from './security/sensitive-fields.js';

// Utilitaires
export {
  MIN_SIGNUP_AGE,
  MAX_AGE,
  parseIsoDate,
  todayParts,
  ageOn,
  ageFromBirthdate,
  birthMonthOf,
  formatBirthdate,
  type DateParts,
} from './utils/birthdate.js';

// Schemas — auth
export {
  passwordSchema,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_POLICY_MESSAGE,
} from './schemas/password.schema.js';
export {
  emailSchema,
  nameSchema,
  currentPasswordSchema,
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  CURRENT_PASSWORD_MAX_LENGTH,
} from './schemas/fields.schema.js';
export {
  loginSchema,
  mobileLoginSchema,
  trustTokenSchema,
  signupSchema,
  verifyEmailCodeSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  resetPasswordWithCodeSchema,
  loginWithCodeSchema,
  resendLoginCodeSchema,
  verifyTwoFactorSchema,
  resendTwoFactorSchema,
  setTwoFactorSchema,
  changePasswordSchema,
  startTotpSchema,
  confirmTotpSchema,
  replaceTotpSchema,
  type LoginInput,
  type MobileLoginInput,
  type SignupInput,
  type VerifyEmailCodeInput,
  type ResendVerificationInput,
  type ForgotPasswordInput,
  type ResetPasswordWithCodeInput,
  type ResetPasswordInput,
  type LoginWithCodeInput,
  type ResendLoginCodeInput,
  type VerifyTwoFactorInput,
  type ResendTwoFactorInput,
  type SetTwoFactorInput,
  type ChangePasswordInput,
  type StartTotpInput,
  type ConfirmTotpInput,
  type ReplaceTotpInput,
} from './schemas/auth.schema.js';

// Schemas — admin
export {
  createAdminSchema,
  adminActionSchema,
  createAdminRequestSchema,
  type CreateAdminInput,
  type AdminActionInput,
  type CreateAdminRequest,
} from './schemas/admin.schema.js';

// Schemas — user
export {
  updateRgpdConsentSchema,
  deleteAccountSchema,
  listUsersQuerySchema,
  searchUserSchema,
  type UpdateRgpdConsentInput,
  type DeleteAccountInput,
  type ListUsersQuery,
  type SearchUserInput,
} from './schemas/user.schema.js';
