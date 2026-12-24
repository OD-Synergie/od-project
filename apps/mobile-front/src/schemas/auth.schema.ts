// Schémas d'authentification consommés depuis @od-project/shared (source unique
// partagée avec les backs). Les types conservent leurs noms locaux `...FormData`
// pour ne pas impacter les consumers (screens, use cases, api).
//
// Le jour où le mobile devra diverger du web, ré-introduire ici des schémas
// locaux (ou un package de contrats par plateforme) plutôt que de modifier
// @od-project/shared, qui reste le noyau universel.
export {
    passwordSchema,
    loginSchema,
    signupSchema,
    forgotPasswordSchema,
    resetPasswordWithCodeSchema,
    changePasswordSchema,
    loginWithCodeSchema,
    resendLoginCodeSchema,
    type LoginInput as LoginFormData,
    type SignupInput as SignupFormData,
    type ForgotPasswordInput as ForgotPasswordFormData,
    type LoginWithCodeInput as LoginWithCodeFormData,
    type ResendLoginCodeInput as ResendLoginCodeFormData,
} from '@od-project/shared';
