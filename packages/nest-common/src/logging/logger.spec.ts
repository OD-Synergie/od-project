import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// On mocke pino pour intercepter ce que le logger lui transmet (meta normalisée
// + config de construction). vi.hoisted : le factory de vi.mock est hissé en
// haut du fichier, l'objet doit donc être disponible avant les déclarations
// classiques.
const pinoInstance = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
const pinoFactory = vi.hoisted(() =>
  vi.fn((_config: unknown, _destination?: unknown) => pinoInstance),
);
vi.mock('pino', () => ({ default: pinoFactory }));

// pino-pretty n'est pas mocké : flux JS sans effet de bord, on vérifie sa forme.
import { logger } from './logger';

describe('logger', () => {
  beforeEach(() => {
    Object.values(pinoInstance).forEach((fn) => fn.mockReset());
  });

  it('forwards each level to pino (message + undefined meta)', () => {
    logger.debug('d');
    logger.info('i');
    logger.warn('w');
    logger.error('e');

    expect(pinoInstance.debug).toHaveBeenCalledWith(undefined, 'd');
    expect(pinoInstance.info).toHaveBeenCalledWith(undefined, 'i');
    expect(pinoInstance.warn).toHaveBeenCalledWith(undefined, 'w');
    expect(pinoInstance.error).toHaveBeenCalledWith(undefined, 'e');
  });

  it('normalizes an Error into a serializable { err } object', () => {
    const error = new Error('boom');
    logger.error('failed', error);

    expect(pinoInstance.error).toHaveBeenCalledWith(
      { err: { message: 'boom', stack: error.stack } },
      'failed',
    );
  });

  it('passes a plain meta object through unchanged', () => {
    logger.info('with meta', { userId: 'user-1' });

    expect(pinoInstance.info).toHaveBeenCalledWith(
      { userId: 'user-1' },
      'with meta',
    );
  });

  // ============================================
  // Garde-fou anti-fuite : exception hors production, valeur masquée en production.
  // ============================================
  describe('sensitive key guard', () => {
    it('throws with the exact key and path when meta has a top-level password key', () => {
      expect(() => logger.info('x', { password: 'secret' })).toThrow(
        'Clé sensible détectée dans la méta de log (meta.password). ' +
          "Tracer par l'id (userId…), ou renommer la clé si sa valeur est anodine.",
      );
      expect(pinoInstance.info).not.toHaveBeenCalled();
    });

    it('throws when meta has a top-level token key', () => {
      expect(() => logger.warn('x', { token: 'abc' })).toThrow(/Clé sensible/);
    });

    it('throws with the exact nested path for a nested sensitive key (object)', () => {
      expect(() => logger.info('x', { user: { accessToken: 'abc' } })).toThrow(
        '(meta.user.accessToken)',
      );
    });

    it('throws with the exact indexed path for a sensitive key inside an array', () => {
      expect(() =>
        logger.info('x', { items: [{ id: '1' }, { refreshToken: 'abc' }] }),
      ).toThrow('(meta.items[1].refreshToken)');
    });

    it('throws on header-shaped sensitive keys regardless of nesting path', () => {
      expect(() =>
        logger.info('x', { req: { headers: { authorization: 'Bearer x' } } }),
      ).toThrow(/Clé sensible/);
      expect(() =>
        logger.info('x', { headers: { cookie: '__session=x' } }),
      ).toThrow(/Clé sensible/);
    });

    it('matches case-insensitively', () => {
      expect(() => logger.info('x', { Password: 'secret' })).toThrow(
        /Clé sensible/,
      );
    });

    it('matches sensitive substrings in longer key names', () => {
      expect(() => logger.info('x', { resetPasswordToken: 'abc' })).toThrow(
        /Clé sensible/,
      );
    });

    it('does not throw on an Error whose message merely mentions "password" (key-based, not content-based)', () => {
      expect(() =>
        logger.error('login failed', new Error('invalid password')),
      ).not.toThrow();
      expect(pinoInstance.error).toHaveBeenCalledWith(
        { err: { message: 'invalid password', stack: expect.any(String) } },
        'login failed',
      );
    });

    it('does not throw and passes through a meta value containing null (typeof null === "object" trap)', () => {
      logger.info('x', { userId: 'user-1', extra: null });
      expect(pinoInstance.info).toHaveBeenCalledWith(
        { userId: 'user-1', extra: null },
        'x',
      );
    });

    it('does not throw and terminates on a circular meta object', () => {
      const circular: Record<string, unknown> = { userId: 'user-1' };
      circular.self = circular;

      expect(() => logger.info('x', circular)).not.toThrow();
      expect(pinoInstance.info).toHaveBeenCalledWith(circular, 'x');
    });

    it('terminates on an array that contains itself', () => {
      const circular: unknown[] = ['user-1'];
      circular.push(circular);

      expect(() => logger.info('x', { circular })).not.toThrow();
      const logged = pinoInstance.info.mock.calls[0]![0] as {
        circular: unknown[];
      };
      expect(logged.circular[0]).toBe('user-1');
      expect(logged.circular[1]).toBe(logged.circular);
    });
  });

  describe('sensitive key guard in production', () => {
    beforeEach(() => vi.stubEnv('NODE_ENV', 'production'));
    afterEach(() => vi.unstubAllEnvs());

    it('masks the values, keeps the rest and reports the keys, without throwing', () => {
      const when = new Date('2030-01-01T00:00:00.000Z');
      logger.info('x', {
        userId: 'user-1',
        when,
        passwordResetCodes: 2,
        items: [{ refreshToken: 'abc' }],
      });

      expect(pinoInstance.info).toHaveBeenCalledWith(
        {
          userId: 'user-1',
          when,
          passwordResetCodes: '[REDACTED]',
          items: [{ refreshToken: '[REDACTED]' }],
        },
        'x',
      );
      expect(pinoInstance.error).toHaveBeenCalledWith(
        expect.stringContaining(
          '(meta.passwordResetCodes, meta.items[0].refreshToken)',
        ),
      );
    });

    it('masks the keys of a class instance too', () => {
      class Session {
        token = 'abc';
      }
      logger.info('x', { session: new Session() });
      expect(pinoInstance.info).toHaveBeenCalledWith(
        { session: { token: '[REDACTED]' } },
        'x',
      );
    });

    it('reports nothing for a clean meta', () => {
      logger.info('x', { userId: 'user-1' });
      expect(pinoInstance.error).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // Construction de l'instance pino (level / transport)
  // ============================================
  describe('pino instance configuration', () => {
    const originalEnv = process.env;

    beforeEach(() => {
      process.env = { ...originalEnv };
    });

    afterEach(() => {
      process.env = originalEnv;
    });

    async function reloadLoggerWithEnv(
      env: Record<string, string | undefined>,
    ) {
      Object.assign(process.env, env);
      pinoFactory.mockClear();
      vi.resetModules();
      await import('./logger.js');
      const [options, destination] = pinoFactory.mock.calls[0] as [
        { level: string },
        unknown,
      ];
      return { options, destination };
    }

    it('defaults level to "info" when LOG_LEVEL is unset', async () => {
      delete process.env.LOG_LEVEL;
      const { options } = await reloadLoggerWithEnv({});
      expect(options.level).toBe('info');
    });

    it('uses LOG_LEVEL when set', async () => {
      const { options } = await reloadLoggerWithEnv({ LOG_LEVEL: 'debug' });
      expect(options.level).toBe('debug');
    });

    it('enables the pino-pretty transport outside production', async () => {
      const { destination } = await reloadLoggerWithEnv({
        NODE_ENV: 'development',
      });
      expect(destination).toMatchObject({ write: expect.any(Function) });
    });

    it('disables the transport in production', async () => {
      const { destination } = await reloadLoggerWithEnv({
        NODE_ENV: 'production',
      });
      expect(destination).toBeUndefined();
    });
  });
});
