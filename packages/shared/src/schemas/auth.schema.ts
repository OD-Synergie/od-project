import { z } from 'zod';
import { passwordSchema } from './password.schema.js';
import {
  currentPasswordSchema,
  emailSchema,
  nameSchema,
} from './fields.schema.js';
import {
  MAX_AGE,
  MIN_SIGNUP_AGE,
  ageFromBirthdate,
  parseIsoDate,
} from '../utils/birthdate.js';

/**
 * Schéma de connexion (POST /api/auth/login) : mot de passe non vide et borné,
 * sans la politique de complexité (cf. `currentPasswordSchema`).
 */
export const loginSchema = z
  .object({
    email: emailSchema,
    password: currentPasswordSchema,
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;

/**
 * Jeton d'appareil de confiance du second facteur (64 caractères
 * hexadécimaux), rendu par POST /api/auth/login/verify-2fa.
 */
export const trustTokenSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, "Jeton d'appareil invalide");

/**
 * Connexion mobile (POST /api/auth/login du mobile-back) : comme `loginSchema`,
 * plus le jeton d'appareil de confiance gardé dans le trousseau, qui dispense
 * du second facteur pendant sa validité. Côté web, ce jeton voyage en cookie.
 */
export const mobileLoginSchema = loginSchema
  .extend({ trustToken: trustTokenSchema.optional() })
  .strict();

export type MobileLoginInput = z.infer<typeof mobileLoginSchema>;

/**
 * Schéma d'inscription (POST /api/auth/signup).
 *
 * Note : la date de naissance complète (`AAAA-MM-JJ`) est collectée ; le contrôle
 * d'âge est exact (15 ans révolus).
 */
export const signupSchema = z
  .object({
    email: emailSchema,
    // Mot de passe choisi : politique complète.
    password: passwordSchema,
    firstName: nameSchema('Le prénom'),
    lastName: nameSchema('Le nom'),
    gender: z.enum(['MALE', 'FEMALE'], {
      message: 'Le sexe est requis',
    }),
    // Date complète `AAAA-MM-JJ` (chiffrée en base ; seul le 1er du mois est
    // conservé en clair, pour les statistiques). Âge EXACT, en années révolues.
    birthdate: z
      .string({ message: 'La date de naissance est requise' })
      // Message de z.string({ message }) ci-dessus, repris par Zod.
      .min(1)
      .refine((value) => value === '' || parseIsoDate(value) !== null, {
        message: 'Date de naissance invalide (format AAAA-MM-JJ)',
      })
      // Un calcul invalide (`null`) est déjà signalé au contrôle précédent.
      .refine((value) => (ageFromBirthdate(value) ?? 0) >= 0, {
        message: 'La date de naissance ne peut pas être dans le futur',
      })
      .refine(
        (value) => {
          const age = ageFromBirthdate(value);
          return age === null || age < 0 || age >= MIN_SIGNUP_AGE;
        },
        { message: `Vous devez avoir au moins ${MIN_SIGNUP_AGE} ans` },
      )
      .refine((value) => (ageFromBirthdate(value) ?? 0) <= MAX_AGE, {
        message: 'Date de naissance invalide',
      }),
  })
  .strict();

export type SignupInput = z.infer<typeof signupSchema>;

/**
 * Schéma de vérification d'email PAR CODE (POST /api/auth/verify-email-code) : l'email
 * + le code à 6 chiffres reçu par mail (valable 5 minutes, 3 essais). Le code reste une chaîne (les zéros initiaux comptent).
 */
export const verifyEmailCodeSchema = z
  .object({
    email: emailSchema,
    code: z.string().regex(/^\d{6}$/, 'Code invalide'),
  })
  .strict();

export type VerifyEmailCodeInput = z.infer<typeof verifyEmailCodeSchema>;

/**
 * Schéma de demande de renvoi du mail de vérification
 * (POST /api/auth/resend-verification).
 *
 * L'endpoint a une réponse identique pour email connu / inconnu / déjà vérifié
 * (anti-énumération). Le rate-limit est par email cible, en complément du
 * @Throttle par IP.
 */
export const resendVerificationSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;

/**
 * Schéma de demande de reset de mot de passe (POST /api/auth/forgot-password).
 *
 * Réponse identique que l'email soit connu, inconnu, ou throttlé
 * (anti-énumération, même contrat que resendVerificationSchema). Rate-limit
 * par email cible en complément du @Throttle global par IP.
 */
export const forgotPasswordSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

/**
 * Schéma de confirmation de reset de mot de passe (POST /api/auth/reset-password).
 * Le token est récupéré dans le fragment `#token=` du lien envoyé par mail.
 */
export const resetPasswordSchema = z
  .object({
    token: z.string().regex(/^[a-f0-9]{64}$/, 'Token invalide'),
    newPassword: passwordSchema,
  })
  .strict();

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/**
 * Reset de mot de passe PAR CODE (POST /api/auth/reset-password du mobile-back) :
 * l'email, le code à 6 chiffres reçu par mail (5 minutes, 3 essais) et le
 * nouveau mot de passe.
 */
export const resetPasswordWithCodeSchema = z
  .object({
    email: emailSchema,
    code: z.string().regex(/^\d{6}$/, 'Code invalide (6 chiffres)'),
    newPassword: passwordSchema,
  })
  .strict();

export type ResetPasswordWithCodeInput = z.infer<
  typeof resetPasswordWithCodeSchema
>;

/**
 * Schéma de connexion par code de récupération (POST /api/auth/login-with-code).
 * Le compte doit être `isBlocked` (seuil `LOGIN_RECOVERY_THRESHOLD` atteint)
 * pour qu'un code ait été émis — le mot de passe n'est plus vérifié tant que
 * ce flow n'a pas réussi.
 */
export const loginWithCodeSchema = z
  .object({
    email: emailSchema,
    otp: z.string().regex(/^\d{6}$/, 'Code invalide'),
  })
  .strict();

export type LoginWithCodeInput = z.infer<typeof loginWithCodeSchema>;

/**
 * Schéma de demande de renvoi du code de récupération de connexion
 * (POST /api/auth/resend-login-code).
 *
 * Réponse identique que l'email soit connu, inconnu, le compte pas en
 * recovery, ou la demande throttlée (anti-énumération, même contrat que
 * resendVerificationSchema/forgotPasswordSchema).
 */
export const resendLoginCodeSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export type ResendLoginCodeInput = z.infer<typeof resendLoginCodeSchema>;

/**
 * Jeton de défi du second facteur, renvoyé par `POST /api/auth/login` quand un
 * code est exigé. Opaque pour le client (JWT signé par le back, 5 minutes).
 */
const challengeTokenSchema = z.string().min(1).max(2048);

/**
 * Code du second facteur : 6 chiffres, reçu par mail ou affiché par
 * l'application d'authentification.
 */
const secondFactorCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Code invalide');

/**
 * Saisie du code du second facteur (POST /api/auth/login/verify-2fa) : le
 * jeton de défi reçu au login, et le code reçu par mail ou affiché par
 * l'application d'authentification.
 */
export const verifyTwoFactorSchema = z
  .object({
    challengeToken: challengeTokenSchema,
    otp: secondFactorCodeSchema,
  })
  .strict();

export type VerifyTwoFactorInput = z.infer<typeof verifyTwoFactorSchema>;

/** Renvoi du code du second facteur (POST /api/auth/login/resend-2fa). */
export const resendTwoFactorSchema = z
  .object({
    challengeToken: challengeTokenSchema,
  })
  .strict();

export type ResendTwoFactorInput = z.infer<typeof resendTwoFactorSchema>;

/**
 * Activation ou désactivation du second facteur par l'utilisateur connecté
 * (PATCH /api/auth/two-factor). Désactiver demande le mot de passe : une
 * session volée ne doit pas pouvoir retirer la protection. Le mot de passe
 * n'est pas soumis à la politique de complexité (il est seulement comparé).
 */
export const setTwoFactorSchema = z
  .object({
    enabled: z.boolean(),
    password: currentPasswordSchema.optional(),
  })
  .strict()
  .refine((data) => data.enabled || data.password !== undefined, {
    message:
      'Le mot de passe est requis pour désactiver la double authentification',
    path: ['password'],
  });

export type SetTwoFactorInput = z.infer<typeof setTwoFactorSchema>;

/**
 * Changement du mot de passe par l'utilisateur connecté
 * (POST /api/auth/change-password) : l'actuel est seulement comparé, le nouveau
 * suit la politique complète.
 */
export const changePasswordSchema = z
  .object({
    currentPassword: currentPasswordSchema,
    newPassword: passwordSchema,
  })
  .strict()
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "Le nouveau mot de passe doit être différent de l'actuel",
    path: ['newPassword'],
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/**
 * Début de l'activation d'une application d'authentification par un
 * administrateur (POST /api/auth/two-factor/totp/setup) : le mot de passe,
 * pour qu'une session volée ne puisse pas installer sa propre application.
 */
export const startTotpSchema = z
  .object({
    password: currentPasswordSchema,
  })
  .strict();

export type StartTotpInput = z.infer<typeof startTotpSchema>;

/**
 * Confirmation de l'activation (POST /api/auth/two-factor/totp/confirm) : le
 * premier code affiché par l'application.
 */
export const confirmTotpSchema = z
  .object({
    otp: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Code invalide'),
  })
  .strict();

export type ConfirmTotpInput = z.infer<typeof confirmTotpSchema>;

/**
 * Début du remplacement de l'application d'authentification (changement de
 * téléphone, POST /api/auth/two-factor/totp/replace) : le mot de passe et un
 * code de l'application ACTUELLE.
 */
export const replaceTotpSchema = z
  .object({
    password: currentPasswordSchema,
    otp: secondFactorCodeSchema,
  })
  .strict();

export type ReplaceTotpInput = z.infer<typeof replaceTotpSchema>;
