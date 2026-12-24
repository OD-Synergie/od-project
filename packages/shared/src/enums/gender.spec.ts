import { describe, it, expect } from 'vitest';
import { Gender } from './gender.js';

// Idem Role : valeurs sérialisées = contrat partagé back/front, on les épingle.
describe('Gender enum', () => {
  it('pins the serialized values', () => {
    expect(Gender.MALE).toBe('MALE');
    expect(Gender.FEMALE).toBe('FEMALE');
  });

  it('contains exactly MALE and FEMALE', () => {
    expect(Object.values(Gender).sort()).toEqual(['FEMALE', 'MALE']);
  });
});
