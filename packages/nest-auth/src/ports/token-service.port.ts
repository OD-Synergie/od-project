import type { JWTPayload } from 'jose';

/** Contenu des jetons : aucun champ personnel (l'email n'y figure pas). */
export interface JwtPayload extends JWTPayload {
  sub: string;
  /** Version des sessions du compte : un jeton d'une version passée est refusé. */
  tokenVersion: number;
}

export interface TokenService {
  sign(payload: JwtPayload): Promise<string>;
  verify(token: string): Promise<JwtPayload>;
  signRefreshToken(payload: JwtPayload): Promise<string>;
  verifyRefreshToken(token: string): Promise<JwtPayload>;
  /**
   * Jeton de défi du second facteur (5 minutes) : prouve qu'un mot de passe
   * correct vient d'être saisi pour ce compte. N'ouvre aucune session ; refusé
   * par `verify` et `verifyRefreshToken` (type distinct).
   */
  signTwoFactorChallenge(payload: JwtPayload): Promise<string>;
  verifyTwoFactorChallenge(token: string): Promise<JwtPayload>;
  hashToken(token: string): string;
}
