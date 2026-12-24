import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Exception métier custom avec message utilisateur
 *
 * Permet de passer :
 * - message technique (pour les logs)
 * - userMessage (pour le front, affichage humain)
 * - errorCode optionnel (pour le front, discrimination programmatique) — à
 *   fournir dès qu'un cas d'erreur doit déclencher un comportement différent
 *   côté front (pas juste un texte différent). Ne JAMAIS faire discriminer le
 *   front sur le contenu de `userMessage` : ce champ est fait pour être lu
 *   par un humain, pas pour être parsé, et casse silencieusement au moindre
 *   changement de wording.
 *
 * Exemple :
 * ```typescript
 * throw new BusinessException(
 *   'Email john@example.com already exists in database',
 *   'Cet email est déjà utilisé',
 *   HttpStatus.CONFLICT
 * );
 * ```
 */
export class BusinessException extends HttpException {
  constructor(
    message: string,
    public readonly userMessage: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    public readonly errorCode?: string,
  ) {
    super(
      {
        message,
        userMessage,
        errorCode,
        statusCode: status,
      },
      status,
    );
  }
}
