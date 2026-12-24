import { test, expect } from '@playwright/test';
import { assertLocalTestDatabase } from './safe-target';

// Test pur (sans navigateur) de la garde des helpers de base.
test.describe('assertLocalTestDatabase', () => {
  test('accepts a database on this machine', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      expect(() =>
        assertLocalTestDatabase(`postgresql://u:p@${host}:5432/db`, {}),
      ).not.toThrow();
    }
  });

  test('refuses a remote or managed database', () => {
    for (const host of ['db.example.com', '10.0.0.5', 'postgres.example.com']) {
      expect(() =>
        assertLocalTestDatabase(`postgresql://u:p@${host}:5432/db`, {}),
      ).toThrow('non-local database');
    }
  });

  test('refuses to run in production, even on localhost', () => {
    expect(() =>
      assertLocalTestDatabase('postgresql://u:p@localhost:5432/db', {
        NODE_ENV: 'production',
      }),
    ).toThrow('NODE_ENV=production');
  });
});
