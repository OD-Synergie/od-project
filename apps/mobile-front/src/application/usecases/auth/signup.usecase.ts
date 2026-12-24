import { signup } from '../../../infrastructure/api/auth.api';
import type { SignupFormData } from '../../../schemas/auth.schema';

export interface SignupInput {
    data: SignupFormData;
}

/**
 * Use case : inscription.
 *
 * Le back impose une vérification d'email obligatoire avant le premier login
 * (cf. `EmailVerificationService.assertVerified` côté `mobile-back`). On ne
 * peut donc plus auto-login après signup — le user reçoit un mail, clique le
 * lien, le compte passe `emailVerifiedAt`, puis il peut se connecter.
 *
 * L'appelant (`SignupScreen`) redirige vers le `LoginScreen` avec un message
 * "Vérifie ton email" après succès de ce use case.
 *
 * Anti-énumération : le back répond 201 que l'email soit nouveau ou déjà pris
 * (no-op silencieux côté back, pas d'enqueue mail si email existant).
 */
export async function signupUseCase({ data }: SignupInput): Promise<void> {
    await signup(data);
}
