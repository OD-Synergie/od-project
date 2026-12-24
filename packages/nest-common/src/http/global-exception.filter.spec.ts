import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HttpException, ArgumentsHost } from '@nestjs/common';
import { Prisma } from '@od-project/db-schema';

const loggerMock = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock('../logging/logger', () => ({ logger: loggerMock }));

import { GlobalExceptionFilter } from './global-exception.filter';
import { BusinessException } from './business.exception';

class InvalidCredentialsException extends BusinessException {
  constructor() {
    super('Invalid email or password', 'Identifiants invalides', 401);
  }
}

function createHost(
  request: { url: string; method: string } = { url: '/test', method: 'GET' },
) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const response = { status, json };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

function prismaError(code: string, meta?: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError('db error', {
    code,
    clientVersion: '7.0.0',
    meta,
  });
}

describe('GlobalExceptionFilter (dev mode)', () => {
  let filter: GlobalExceptionFilter;

  beforeEach(() => {
    vi.clearAllMocks();
    // NODE_ENV en test n'est pas 'production' → isProd = false
    filter = new GlobalExceptionFilter();
  });

  it('handles a BusinessException with its userMessage and warns', () => {
    const { host, status, json } = createHost();
    filter.catch(new InvalidCredentialsException(), host);

    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 401,
        userMessage: 'Identifiants invalides',
      }),
    );
    expect(loggerMock.warn).toHaveBeenCalledWith(
      'Business Exception',
      expect.any(Object),
    );
  });

  it('propagates errorCode from a BusinessException when present', () => {
    const { host, json } = createHost();
    filter.catch(
      new BusinessException('tech', 'user', 403, 'SOME_ERROR_CODE'),
      host,
    );

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ errorCode: 'SOME_ERROR_CODE' }),
    );
  });

  it('omits errorCode entirely when a BusinessException does not provide one', () => {
    const { host, json } = createHost();
    filter.catch(new InvalidCredentialsException(), host);

    expect(json.mock.calls[0]![0]).not.toHaveProperty('errorCode');
  });

  it('propagates errorCode from a generic HttpException object response', () => {
    const { host, json } = createHost();
    filter.catch(
      new HttpException(
        { message: 'blocked', userMessage: 'safe', errorCode: 'X_CODE' },
        403,
      ),
      host,
    );

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ errorCode: 'X_CODE' }),
    );
  });

  it('falls back to the default message when a BusinessException carries an empty technical message', () => {
    const { host, json } = createHost();
    filter.catch(new BusinessException('', 'message utilisateur', 400), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: ['Internal server error'],
        userMessage: 'message utilisateur',
      }),
    );
  });

  it('falls back to defaults when an HttpException object response has no message field', () => {
    const { host, json } = createHost();
    filter.catch(new HttpException({ error: 'no message key' }, 400), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: ['Internal server error'],
        userMessage: 'Internal server error',
      }),
    );
  });

  it('handles an HttpException with a string response', () => {
    const { host, status, json } = createHost();
    filter.catch(new HttpException('plain message', 418), host);

    expect(status).toHaveBeenCalledWith(418);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: ['plain message'],
        userMessage: 'plain message',
      }),
    );
    expect(loggerMock.warn).toHaveBeenCalled();
  });

  it('handles an HttpException with an object response (userMessage fallback to message)', () => {
    const { host, json } = createHost();
    filter.catch(new HttpException({ message: 'obj message' }, 400), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: ['obj message'],
        userMessage: 'obj message',
      }),
    );
  });

  it('handles an HttpException with an explicit userMessage and array message', () => {
    const { host, json } = createHost();
    filter.catch(
      new HttpException(
        { message: ['err1', 'err2'], userMessage: 'safe' },
        422,
      ),
      host,
    );

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: ['err1', 'err2'],
        userMessage: 'safe',
      }),
    );
  });

  it('logs as error when the HTTP status is >= 500', () => {
    const { host } = createHost();
    filter.catch(new HttpException('boom', 503), host);
    expect(loggerMock.error).toHaveBeenCalledWith(
      'HTTP Exception',
      expect.any(Object),
    );
  });

  it('logs as error exactly at the 500 boundary (>= not >)', () => {
    const { host } = createHost();
    filter.catch(new HttpException('boom', 500), host);
    expect(loggerMock.error).toHaveBeenCalled();
    expect(loggerMock.warn).not.toHaveBeenCalled();
  });

  it('logs as warn just below the 500 boundary (499)', () => {
    const { host } = createHost();
    filter.catch(new HttpException('teapot-ish', 499), host);
    expect(loggerMock.warn).toHaveBeenCalled();
    expect(loggerMock.error).not.toHaveBeenCalled();
  });

  it('maps Prisma P2002 to a 409 conflict', () => {
    const { host, status, json } = createHost();
    filter.catch(prismaError('P2002', { target: ['email'] }), host);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ userMessage: 'Cette valeur existe déjà' }),
    );
  });

  it('maps Prisma P2025 to a 404 not found', () => {
    const { host, status } = createHost();
    filter.catch(prismaError('P2025'), host);
    expect(status).toHaveBeenCalledWith(404);
  });

  it('maps Prisma P2003 to a 400 bad request', () => {
    const { host, status } = createHost();
    filter.catch(prismaError('P2003'), host);
    expect(status).toHaveBeenCalledWith(400);
  });

  it('maps Prisma P2014 to a 400 bad request', () => {
    const { host, status } = createHost();
    filter.catch(prismaError('P2014'), host);
    expect(status).toHaveBeenCalledWith(400);
  });

  it('maps an unknown Prisma code to a 500', () => {
    const { host, status, json } = createHost();
    filter.catch(prismaError('P9999'), host);
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ userMessage: 'Erreur de base de données' }),
    );
  });

  it('answers 403 CSRF_INVALID to an invalid CSRF token, not 500', () => {
    const { host, status, json } = createHost();
    // Forme de l'erreur de csrf-csrf (http-errors) : pas une HttpException Nest.
    filter.catch(
      Object.assign(new Error('invalid csrf token'), {
        status: 403,
        code: 'EBADCSRFTOKEN',
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 403, errorCode: 'CSRF_INVALID' }),
    );
    expect(loggerMock.error).not.toHaveBeenCalled();
  });

  it('handles an unexpected Error (500) and logs its message in dev', () => {
    const { host, status, json } = createHost();
    filter.catch(new Error('kaboom'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(loggerMock.error).toHaveBeenCalledWith(
      'Unexpected Error',
      expect.objectContaining({ message: 'kaboom' }),
    );
    // En dev, le bloc debug est présent
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ debug: { type: 'Error' } }),
    );
  });

  it('handles a non-Error thrown value (errorDetails null branch)', () => {
    const { host, status } = createHost();
    filter.catch('a raw string', host);
    expect(status).toHaveBeenCalledWith(500);
    expect(loggerMock.error).toHaveBeenCalledWith(
      'Unexpected Error',
      expect.not.objectContaining({ message: expect.anything() as unknown }),
    );
  });

  it('sanitizes sensitive fields, emails, UUIDs and tokens', () => {
    const { host } = createHost({
      url: '/users/123e4567-e89b-12d3-a456-426614174000?token=abcdef',
      method: 'POST',
    });
    filter.catch(
      new HttpException(
        'login failed for john@example.com password: secret',
        400,
      ),
      host,
    );

    const warnMeta = loggerMock.warn.mock.calls.at(-1)?.[1] as {
      message: string;
      path: string;
    };
    // Sortie exacte : un mutant sur les regex (email/UUID/token) produit une
    // chaîne différente et est tué.
    expect(warnMeta.message).toBe(
      'login failed for j***n@example.com password: ***',
    );
    expect(warnMeta.path).toBe('/users/:uuid?token=***');
  });

  it('sanitizes compound field names (e.g. tokenHash) around a sensitive word', () => {
    const { host } = createHost();
    filter.catch(
      new HttpException('reset failed, tokenHash: abc123', 400),
      host,
    );

    const warnMeta = loggerMock.warn.mock.calls.at(-1)?.[1] as {
      message: string;
    };
    expect(warnMeta.message).toBe('reset failed, tokenHash: ***');
  });

  it('keeps very short email local parts unmasked', () => {
    const { host } = createHost();
    filter.catch(new HttpException('contact ab@x.io', 400), host);
    const warnMeta = loggerMock.warn.mock.calls.at(-1)?.[1] as {
      message: string;
    };
    expect(warnMeta.message).toContain('ab@x.io');
  });

  it('logs a BusinessException with its message masked', () => {
    const { host } = createHost({ url: '/auth/login', method: 'POST' });
    filter.catch(
      new BusinessException(
        'login failed for john@example.com',
        'Identifiants invalides',
        401,
      ),
      host,
    );

    expect(loggerMock.warn).toHaveBeenCalledWith('Business Exception', {
      status: 401,
      message: 'login failed for j***n@example.com',
      userMessage: 'Identifiants invalides',
      path: '/auth/login',
      method: 'POST',
    });
  });

  it('masks every entry of an array message', () => {
    const { host } = createHost();
    filter.catch(
      new HttpException({ message: ['password: a', 'token: b'] }, 400),
      host,
    );

    const warnMeta = loggerMock.warn.mock.calls.at(-1)?.[1] as {
      message: string[];
    };
    expect(warnMeta.message).toEqual(['password: ***', 'token: ***']);
  });

  it('masks every occurrence of a sensitive field, whatever its case', () => {
    const { host } = createHost();
    filter.catch(new HttpException('PASSWORD: a, password: b', 400), host);

    const warnMeta = loggerMock.warn.mock.calls.at(-1)?.[1] as {
      message: string;
    };
    expect(warnMeta.message).toBe('PASSWORD: ***, password: ***');
  });

  it('logs only the target of the Prisma meta, never the values', () => {
    const { host } = createHost();
    filter.catch(
      prismaError('P2002', { target: ['email'], value: 'john@example.com' }),
      host,
    );

    const errMeta = loggerMock.error.mock.calls.at(-1)?.[1] as {
      message: string;
      meta: unknown;
    };
    expect(errMeta.meta).toEqual({ target: ['email'] });
    expect(errMeta.message).toBe('Duplicate value for field: email');
  });

  it('logs no meta when Prisma gives none', () => {
    const { host } = createHost();
    filter.catch(prismaError('P2025'), host);

    const errMeta = loggerMock.error.mock.calls.at(-1)?.[1] as {
      meta: unknown;
    };
    expect(errMeta).toHaveProperty('meta', undefined);
  });

  it('logs a null Prisma meta as is', () => {
    const { host } = createHost();
    filter.catch(prismaError('P2025', null as never), host);

    const errMeta = loggerMock.error.mock.calls.at(-1)?.[1] as {
      meta: unknown;
    };
    expect(errMeta.meta).toBeNull();
  });

  it('lists every conflicting field of a duplicate', () => {
    const { host } = createHost();
    filter.catch(prismaError('P2002', { target: ['email', 'role'] }), host);

    const errMeta = loggerMock.error.mock.calls.at(-1)?.[1] as {
      message: string;
    };
    expect(errMeta.message).toBe('Duplicate value for field: email, role');
  });

  it('survives a thrown value without prototype', () => {
    const { host, status, json } = createHost();
    filter.catch(Object.create(null), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ debug: { type: undefined } }),
    );
  });

  it('logs the stack of an unexpected error in dev', () => {
    const { host } = createHost();
    const error = new Error('kaboom');
    filter.catch(error, host);

    const errMeta = loggerMock.error.mock.calls.at(-1)?.[1] as {
      stack: unknown;
    };
    expect(errMeta.stack).toBe(error.stack);
  });

  it.each([
    ['P2025', 404, 'Record not found', 'Ressource introuvable'],
    ['P2003', 400, 'Invalid reference', 'Référence invalide'],
    [
      'P2014',
      400,
      'Cannot delete record with related data',
      'Impossible de supprimer : données liées existantes',
    ],
    ['P9999', 500, 'Database error: P9999', 'Erreur de base de données'],
  ])(
    'answers Prisma %s with its own messages',
    (code, status, message, userMessage) => {
      const { host, json } = createHost();
      filter.catch(prismaError(code), host);

      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: status,
          message: [message],
          userMessage,
        }),
      );
    },
  );

  it('names no field for a duplicate without target, without crashing', () => {
    const { host, json } = createHost();
    filter.catch(prismaError('P2002'), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 409,
        message: ['Duplicate value for field: undefined'],
      }),
    );
  });

  it('answers the generic 500 messages to an unexpected error', () => {
    const { host, json } = createHost();
    filter.catch(new Error('kaboom'), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: ['Internal server error'],
        userMessage: 'Une erreur est survenue',
      }),
    );
  });

  it('survives a thrown null (no type, no crash)', () => {
    const { host, status, json } = createHost();
    filter.catch(null, host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ debug: { type: undefined } }),
    );
  });

  it('answers the generic messages to an HttpException with a non-text, non-object response', () => {
    const { host, json } = createHost();
    filter.catch(new HttpException(42 as never, 400), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        message: ['Internal server error'],
        userMessage: 'Une erreur est survenue',
      }),
    );
  });

  it('answers the generic messages to an HttpException with a null response', () => {
    const { host, json } = createHost();
    filter.catch(new HttpException(null as never, 400), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        message: ['Internal server error'],
      }),
    );
  });

  it('logs no code when the error carries one that is not a text', () => {
    const { host } = createHost();
    filter.catch(Object.assign(new Error('boom'), { code: 42 }), host);

    const logged = loggerMock.error.mock.calls.at(-1)?.[1] as {
      code?: unknown;
    };
    expect(logged.code).toBeUndefined();
  });

  it('explains an invalid CSRF token to the user', () => {
    const { host, json } = createHost();
    filter.catch(
      Object.assign(new Error('invalid csrf token'), {
        code: 'EBADCSRFTOKEN',
      }),
      host,
    );

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: ['Invalid CSRF token'],
        userMessage:
          'Votre session a expiré ou la requête est invalide. Rechargez la page.',
      }),
    );
    expect(loggerMock.warn).toHaveBeenCalledWith(
      'Invalid CSRF token',
      expect.objectContaining({ path: '/test', method: 'GET' }),
    );
  });

  it('stays fast on a very long message forged through the URL', () => {
    const { host } = createHost();
    const message = `Cannot GET /api/${'password'.repeat(1800)}`;
    const start = performance.now();
    filter.catch(new HttpException(message, 404), host);

    expect(performance.now() - start).toBeLessThan(1000);
    const logged = loggerMock.warn.mock.calls[0]![1] as { message: string };
    expect(logged.message.length).toBeLessThanOrEqual(2000);
  });
});

describe('GlobalExceptionFilter (production mode)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('answers a generic 500 and logs what locates the failure, never its message', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const filter = new GlobalExceptionFilter();
    const { host, json } = createHost();
    const error = Object.assign(
      new TypeError('value jean@example.com\n    at a glance refused'),
      { code: 'P1001' },
    );

    filter.catch(error, host);

    const body = json.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(body.userMessage).toBe('Une erreur est survenue');
    expect(body.debug).toBeUndefined();
    const logged = loggerMock.error.mock.calls.at(-1)?.[1] as {
      errorId: string;
      stack: string;
    };
    expect(logged).toMatchObject({ type: 'TypeError', code: 'P1001' });
    expect(logged).not.toHaveProperty('message');
    expect(logged.stack).toMatch(/^\s+at .*global-exception\.filter\.spec/);
    expect(JSON.stringify(logged)).not.toContain('jean@example.com');
    expect(logged.stack).not.toContain('glance');
    expect(logged.errorId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.errorId).toBe(logged.errorId);
    vi.unstubAllEnvs();
  });

  it('does not expose the conflicting column name in the response in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const filter = new GlobalExceptionFilter();
    const { host, json } = createHost();

    filter.catch(prismaError('P2002', { target: ['emailHash'] }), host);

    const body = json.mock.calls.at(-1)?.[0] as { message: string[] };
    expect(JSON.stringify(body)).not.toContain('emailHash');
    expect(body.message).toEqual(['Duplicate value']);
    vi.unstubAllEnvs();
  });

  it('logs a generic Prisma message without meta in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const filter = new GlobalExceptionFilter();
    const { host, status } = createHost();

    filter.catch(prismaError('P2002', { target: ['email'] }), host);

    expect(status).toHaveBeenCalledWith(409);
    const errMeta = loggerMock.error.mock.calls.at(-1)?.[1] as {
      message: string;
      meta: unknown;
    };
    expect(errMeta.message).toBe('Database error P2002');
    expect(errMeta.meta).toBeUndefined();
    vi.unstubAllEnvs();
  });

  it.each([
    [
      'only whole location lines are kept, one per line',
      [
        'Error: secret',
        '    at first (/app/a.js:10:25)',
        '    at /app/b.js:3:7',
        'secret    at c (/app/c.js:1:2)',
        '    at d (/app/d.js:1:2) secret',
      ].join('\n'),
      '    at first (/app/a.js:10:25)\n    at /app/b.js:3:7',
    ],
    ['an error without stack', undefined, undefined],
  ])('production stack: %s', (_label, stack, expected) => {
    vi.stubEnv('NODE_ENV', 'production');
    const filter = new GlobalExceptionFilter();
    const { host } = createHost();

    filter.catch(Object.assign(new Error('secret'), { stack }), host);

    const logged = loggerMock.error.mock.calls.at(-1)?.[1] as {
      stack?: string;
    };
    expect(logged.stack).toBe(expected);
    vi.unstubAllEnvs();
  });
});
