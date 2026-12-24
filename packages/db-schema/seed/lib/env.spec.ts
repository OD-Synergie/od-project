import { describe, it, expect } from 'vitest';
import { assertSafeTarget, resolveDatabaseUrl } from './env';

describe('resolveDatabaseUrl', () => {
  it('rewrites the Docker host "db" to localhost', () => {
    expect(
      resolveDatabaseUrl({
        DATABASE_URL: 'postgresql://user:password@db:5432/mydb',
      }),
    ).toBe('postgresql://user:password@localhost:5432/mydb');
  });

  it('keeps a host that is not the Docker alias', () => {
    expect(
      resolveDatabaseUrl({
        DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/mydb',
      }),
    ).toBe('postgresql://u:p@127.0.0.1:5432/mydb');
  });

  it('prefers SEED_DATABASE_URL over DATABASE_URL', () => {
    expect(
      resolveDatabaseUrl({
        SEED_DATABASE_URL: 'postgresql://u:p@localhost:5433/other',
        DATABASE_URL: 'postgresql://u:p@db:5432/mydb',
      }),
    ).toBe('postgresql://u:p@localhost:5433/other');
  });

  it('fails clearly when no URL is configured', () => {
    expect(() => resolveDatabaseUrl({})).toThrow(/DATABASE_URL/);
  });
});

describe('assertSafeTarget', () => {
  it.each(['localhost', '127.0.0.1'])(
    'accepts a local database (%s)',
    (host) => {
      expect(() =>
        assertSafeTarget(`postgresql://u:p@${host}:5432/mydb`, {}),
      ).not.toThrow();
    },
  );

  it('refuses a remote database', () => {
    expect(() =>
      assertSafeTarget('postgresql://u:p@db.example.com:5432/mydb', {}),
    ).toThrow(/non-local database/);
  });

  it('refuses to run when NODE_ENV=production, even on localhost', () => {
    expect(() =>
      assertSafeTarget('postgresql://u:p@localhost:5432/mydb', {
        NODE_ENV: 'production',
      }),
    ).toThrow(/NODE_ENV=production/);
  });
});
