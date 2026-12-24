import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { Prisma } from '@od-project/db-schema';
import { SENSITIVE_FIELD_WORDS } from '@od-project/shared';
import { logger } from '../logging/logger';
import { BusinessException } from './business.exception';

interface ErrorResult {
  status: number;
  message: string | string[];
  userMessage: string;
  errorCode?: string;
  /** Erreur inattendue : identifiant commun à la réponse et au journal. */
  errorId?: string;
}

/** Corps d'une `HttpException` Nest : texte libre côté `message`. */
interface HttpErrorBody {
  message?: string | string[];
  userMessage?: string;
  errorCode?: string;
}

interface RequestLike {
  url: string;
  method: string;
}

// Le message peut reprendre du texte choisi par l'appelant (« Cannot GET <url> ») :
// le borner évite qu'une requête forgée monopolise le serveur dans les regex de
// masquage (ReDoS).
const MAX_SANITIZED_MESSAGE_LENGTH = 2000;

/** Erreur de `csrf-csrf` (code par défaut de sa `errorConfig`). */
function isCsrfError(exception: unknown): boolean {
  return (exception as { code?: unknown } | null)?.code === 'EBADCSRFTOKEN';
}

/** `{ [name]: value }`, ou rien quand la valeur est absente. */
function optionalField(
  name: string,
  value: string | undefined,
): Record<string, string> {
  return value ? { [name]: value } : {};
}

/**
 * Global Exception Filter
 *
 * 🔒 Sécurité :
 * - Ne log PAS les données sensibles (password, token, etc.)
 * - Masque les détails techniques en production
 * - userMessage toujours "safe" pour le front
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly isProd = process.env.NODE_ENV === 'production';

  // 🔒 Champs sensibles à NE JAMAIS logger — liste centralisée dans
  // @od-project/shared, partagée avec logging/logger.ts (même garde-fou,
  // deux mécanismes différents : ici on redacte la valeur dans un message
  // texte, dans logger.ts on jette si une clé sensible apparaît).
  // `token` matche aussi accessToken/refreshToken/tokenHash en substring
  // (cf. sanitizeSingleMessage) — pas besoin de les lister séparément.
  private readonly sensitiveFields: readonly string[] = SENSITIVE_FIELD_WORDS;

  private readonly prismaErrorMap: Record<
    string,
    (error: Prisma.PrismaClientKnownRequestError) => {
      status: number;
      message: string;
      userMessage: string;
    }
  > = {
    P2002: (error) => ({
      // Unique constraint violation
      status: HttpStatus.CONFLICT,
      // Le nom du champ en conflit (colonne interne) ne part pas dans la réponse en prod.
      message: this.isProd
        ? 'Duplicate value'
        : `Duplicate value for field: ${(error.meta?.target as string[])?.join(', ')}`,
      userMessage: 'Cette valeur existe déjà',
    }),
    P2025: () => ({
      // Record not found
      status: HttpStatus.NOT_FOUND,
      message: 'Record not found',
      userMessage: 'Ressource introuvable',
    }),
    P2003: () => ({
      // Foreign key constraint violation
      status: HttpStatus.BAD_REQUEST,
      message: 'Invalid reference',
      userMessage: 'Référence invalide',
    }),
    P2014: () => ({
      // Relation violation
      status: HttpStatus.BAD_REQUEST,
      message: 'Cannot delete record with related data',
      userMessage: 'Impossible de supprimer : données liées existantes',
    }),
  };

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest();

    const result = this.resolveErrorResult(exception, request);

    // 🚀 Retourner la réponse HTTP avec userMessage (toujours safe)
    response
      .status(result.status)
      .json(this.buildResponseBody(result, exception, request));
  }

  private buildResponseBody(
    result: ErrorResult,
    exception: unknown,
    request: RequestLike,
  ): Record<string, unknown> {
    return {
      statusCode: result.status,
      message: Array.isArray(result.message)
        ? result.message
        : [result.message],
      userMessage: result.userMessage, // ✅ Toujours safe (jamais de détails techniques)
      // errorCode : discriminant stable pour le front, seulement si présent
      // (pas toutes les erreurs n'ont besoin d'être distinguées par le front).
      ...optionalField('errorCode', result.errorCode),
      // Rapproche ce que voit l'utilisateur de la ligne du journal.
      ...optionalField('errorId', result.errorId),
      timestamp: new Date().toISOString(),
      path: request.url,
      // 🔒 En prod : pas de détails techniques
      ...(this.isProd
        ? {}
        : { debug: { type: this.exceptionTypeName(exception) } }),
    };
  }

  private exceptionTypeName(exception: unknown): string | undefined {
    return (exception as { constructor?: { name?: string } })?.constructor
      ?.name;
  }

  private resolveErrorResult(
    exception: unknown,
    request: RequestLike,
  ): ErrorResult {
    if (exception instanceof BusinessException) {
      return this.handleBusinessException(exception, request);
    }
    if (exception instanceof HttpException) {
      return this.handleHttpException(exception, request);
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return this.handlePrismaException(exception, request);
    }
    return this.handleOtherException(exception, request);
  }

  /** Erreurs hors Nest et Prisma : jeton CSRF invalide, ou erreur inattendue. */
  private handleOtherException(
    exception: unknown,
    request: RequestLike,
  ): ErrorResult {
    return isCsrfError(exception)
      ? this.handleCsrfError(request)
      : this.handleUnexpectedException(exception, request);
  }

  /**
   * Jeton CSRF absent ou invalide (`csrf-csrf` lève une erreur `http-errors`,
   * pas une `HttpException` Nest) : 403 et non 500. Le front recharge le jeton.
   */
  private handleCsrfError(request: RequestLike): ErrorResult {
    // Stryker disable next-line StringLiteral,ObjectLiteral: message + méta de log, non assertés (anti-bruit)
    logger.warn('Invalid CSRF token', {
      path: this.sanitizePath(request.url),
      method: request.method,
    });
    return {
      status: HttpStatus.FORBIDDEN,
      message: 'Invalid CSRF token',
      userMessage:
        'Votre session a expiré ou la requête est invalide. Rechargez la page.',
      errorCode: 'CSRF_INVALID',
    };
  }

  // 1. BusinessException (prioritaire, avec userMessage)
  private handleBusinessException(
    exception: BusinessException,
    request: RequestLike,
  ): ErrorResult {
    const status = exception.getStatus();
    // Stryker disable next-line StringLiteral: BusinessException porte toujours un message, le défaut ne sert qu'au typage
    const { message = '' } = exception.getResponse() as HttpErrorBody;
    const { userMessage, errorCode } = exception;

    // 🔒 Log sécurisé (pas de données sensibles)
    logger.warn('Business Exception', {
      status,
      message: this.sanitizeMessage(message),
      userMessage,
      path: this.sanitizePath(request.url),
      method: request.method,
    });

    return {
      status,
      message: message || 'Internal server error',
      userMessage,
      errorCode,
    };
  }

  // 2. Erreurs HTTP NestJS standards
  private handleHttpException(
    exception: HttpException,
    request: RequestLike,
  ): ErrorResult {
    const status = exception.getStatus();
    const { message, userMessage, errorCode } = this.extractHttpExceptionFields(
      exception.getResponse(),
    );

    this.logHttpException(status, message, request);

    return { status, message, userMessage, errorCode };
  }

  private extractHttpExceptionFields(exceptionResponse: unknown): {
    message: string | string[];
    userMessage: string;
    errorCode?: string;
  } {
    if (typeof exceptionResponse === 'string') {
      return { message: exceptionResponse, userMessage: exceptionResponse };
    }
    if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
      return this.extractHttpExceptionObjectFields(exceptionResponse);
    }
    return {
      message: 'Internal server error',
      userMessage: 'Une erreur est survenue',
    };
  }

  private extractHttpExceptionObjectFields(body: HttpErrorBody): {
    message: string | string[];
    userMessage: string;
    errorCode?: string;
  } {
    const message = body.message || 'Internal server error';
    return {
      message,
      // Un tableau (erreurs de validation) part tel quel : le front l'affiche.
      userMessage: body.userMessage || (message as string),
      errorCode: body.errorCode,
    };
  }

  private logHttpException(
    status: number,
    message: string | string[],
    request: RequestLike,
  ): void {
    const logData = {
      status,
      message: this.sanitizeMessage(message),
      path: this.sanitizePath(request.url),
      method: request.method,
    };

    if (status >= 500) {
      logger.error('HTTP Exception', logData);
    } else {
      // Stryker disable next-line StringLiteral,ObjectLiteral: message + méta de log, non assertés (anti-bruit)
      logger.warn('HTTP Exception', logData);
    }
  }

  // 3. Erreurs Prisma (transformation en erreurs métier)
  private handlePrismaException(
    exception: Prisma.PrismaClientKnownRequestError,
    request: RequestLike,
  ): ErrorResult {
    const prismaError = this.handlePrismaError(exception);

    // 🔒 Log Prisma sans exposer la query complète en prod
    // Stryker disable next-line StringLiteral,ObjectLiteral: message + méta de log, non assertés (anti-bruit)
    logger.error('Prisma Error', {
      code: exception.code,
      status: prismaError.status,
      message: this.isProd
        ? `Database error ${exception.code}`
        : this.sanitizeMessage(prismaError.message),
      userMessage: prismaError.userMessage,
      path: this.sanitizePath(request.url),
      method: request.method,
      // ⚠️ meta peut contenir des données sensibles, on filtre
      meta: this.isProd
        ? undefined
        : this.sanitizeMeta(
            exception.meta as Record<string, unknown> | undefined,
          ),
    });

    return prismaError;
  }

  // 4. ⚠️ Erreurs inattendues : 500 générique, détail dans le journal seulement
  private handleUnexpectedException(
    exception: unknown,
    request: RequestLike,
  ): ErrorResult {
    const errorId = randomUUID();
    logger.error('Unexpected Error', {
      errorId,
      type: this.exceptionTypeName(exception),
      code: this.exceptionCode(exception),
      ...this.describeError(exception),
      path: this.sanitizePath(request.url),
      method: request.method,
    });

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
      userMessage: 'Une erreur est survenue',
      errorId,
    };
  }

  /** Code technique de l'erreur (`ECONNREFUSED`, `P1001`…), s'il y en a un. */
  private exceptionCode(exception: unknown): string | undefined {
    const code = (exception as { code?: unknown } | null)?.code;
    return typeof code === 'string' ? code : undefined;
  }

  /**
   * 🔒 En production, le message est omis : il peut citer des données (valeur
   * refusée par Prisma, corps d'une réponse…). Le type, le code et les
   * emplacements de la pile suffisent à situer la panne.
   */
  private describeError(exception: unknown): {
    message?: string;
    stack?: string;
  } {
    if (!(exception instanceof Error)) return {};
    return this.isProd
      ? { stack: this.stackLocations(exception) }
      : { message: exception.message, stack: exception.stack };
  }

  /** Les lignes `at …` de la pile, sans l'en-tête qui répète le message. */
  private stackLocations(error: Error): string | undefined {
    return error.stack
      ?.split('\n')
      .filter((line) => /^\s+at .+:\d+:\d+\)?$/.test(line))
      .join('\n');
  }

  /**
   * 🔒 Sanitize le message pour éviter d'exposer des données sensibles
   */
  private sanitizeMessage(message: string | string[]): string | string[] {
    if (Array.isArray(message)) {
      return message.map((m) => this.sanitizeSingleMessage(m));
    }
    return this.sanitizeSingleMessage(message);
  }

  private sanitizeSingleMessage(message: string): string {
    let sanitized = message.slice(0, MAX_SANITIZED_MESSAGE_LENGTH);

    // Masquer les champs sensibles. `\w*` après le mot couvre les noms composés
    // (tokenHash:, myApiKey=) ; le préfixe reste dans le texte sans être capturé.
    // Pas de `\w*` avant le mot : le coût deviendrait cubique sur un long texte.
    this.sensitiveFields.forEach((field) => {
      const regex = new RegExp(`(${field}\\w*[\\s:=]+)([^\\s,}]+)`, 'gi');
      sanitized = sanitized.replace(regex, `$1***`);
    });

    // Masquer les emails partiellement (RGPD)
    sanitized = sanitized.replace(
      // Stryker disable next-line Regex: sans {2,}, une adresse est masquée à l'identique (la fin de l'extension reste dans le texte)
      /([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
      (match, local, domain) => {
        if (local.length <= 2) return `${local}@${domain}`;
        return `${local[0]}***${local[local.length - 1]}@${domain}`;
      },
    );

    return sanitized;
  }

  /**
   * 🔒 Sanitize le path pour éviter d'exposer des IDs ou tokens dans l'URL
   */
  private sanitizePath(path: string): string {
    // Masquer les UUIDs
    let sanitized = path.replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      ':uuid',
    );

    // Masquer les tokens dans l'URL
    sanitized = sanitized.replace(/token=[^&]+/gi, 'token=***');

    return sanitized;
  }

  /**
   * 🔒 Sanitize les meta Prisma (peuvent contenir des données sensibles)
   */
  private sanitizeMeta(
    meta: Record<string, unknown> | undefined,
  ): { target: unknown } | undefined {
    // Seulement les champs en erreur (ex : email), jamais leurs valeurs.
    return meta && { target: meta.target };
  }

  /**
   * 🔒 Transformer les erreurs Prisma en erreurs HTTP sécurisées
   */
  private handlePrismaError(error: Prisma.PrismaClientKnownRequestError): {
    status: number;
    message: string;
    userMessage: string;
  } {
    const known = this.prismaErrorMap[error.code];
    if (known) return known(error);

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: `Database error: ${error.code}`,
      userMessage: 'Erreur de base de données',
    };
  }
}
