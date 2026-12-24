import { describe, it, expect } from 'vitest';
import { Role } from './role.js';

// Les valeurs sérialisées sont un contrat (DB + API web/mobile) : un test de
// pin garantit qu'un renommage accidentel casse le build de tests, pas la prod.
describe('Role enum', () => {
  it('pins the serialized values', () => {
    expect(Role.USER).toBe('USER');
    expect(Role.ADMIN).toBe('ADMIN');
  });

  it('contains exactly USER and ADMIN', () => {
    expect(Object.values(Role).sort()).toEqual(['ADMIN', 'USER']);
  });
});
