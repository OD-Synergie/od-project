import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UseInterceptors,
} from '@nestjs/common';
import { Observable, catchError, concatMap, map, of, timer } from 'rxjs';

/**
 * Durée minimale de réponse des routes anonymes qui reçoivent un email
 * (signup, login, codes, renvois, mot de passe oublié).
 *
 * Une vérification Argon2 et une transaction Prisma tiennent largement dans
 * ce délai : la route répond donc dans le même temps que le compte existe ou
 * non, et le temps de réponse ne permet pas de deviner quelles adresses ont
 * un compte. Un chemin plus lent que ce plancher (base très chargée) laisse
 * de nouveau paraître une différence.
 */
export const ANTI_ENUMERATION_MIN_MS = 300;

/**
 * Retient la réponse, succès comme erreur, jusqu'à `minMs` après le début de
 * la requête. Les gardes (throttle) s'exécutent avant : un 429 reste immédiat,
 * ce qui ne révèle rien sur le compte.
 */
@Injectable()
export class MinDurationInterceptor implements NestInterceptor {
  constructor(private readonly minMs: number) {}

  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    const startedAt = Date.now();
    return next.handle().pipe(
      concatMap((value) => this.release(startedAt, value)),
      catchError((error: unknown) => this.releaseError(startedAt, error)),
    );
  }

  /** Attend ce qui reste du délai minimal (rien s'il est déjà écoulé). */
  private remaining(startedAt: number): Observable<unknown> {
    const wait = this.minMs - (Date.now() - startedAt);
    // Stryker disable next-line EqualityOperator: à 0, timer(0) et of(0) répondent tous deux sans attente
    return wait > 0 ? timer(wait) : of(0);
  }

  private release<T>(startedAt: number, value: T): Observable<T> {
    return this.remaining(startedAt).pipe(map(() => value));
  }

  private releaseError(startedAt: number, error: unknown): Observable<never> {
    return this.remaining(startedAt).pipe(
      map(() => {
        throw error;
      }),
    );
  }
}

/** Applique `MinDurationInterceptor` à une route (anti-énumération par le temps). */
export function EqualizedResponseTime(minMs = ANTI_ENUMERATION_MIN_MS) {
  return UseInterceptors(new MinDurationInterceptor(minMs));
}
