import {
    describe,
    it,
    expect,
    jest,
    beforeEach,
    afterEach,
} from '@jest/globals';
import { passwordSchema, loginSchema, signupSchema } from './auth.schema';

describe('passwordSchema', () => {
    it.each([
        ['Password123!', 'happy path : 12 chars, maj, min, chiffre, spécial'],
        ['CorrectHorseBattery!1', 'longueur étendue OK'],
        ['Aa1!Aa1!Aa1!', 'pile 12 chars'],
    ])('accepts a valid password (%s — %s)', (input) => {
        expect(passwordSchema.safeParse(input).success).toBe(true);
    });

    it.each([
        ['Aa1!Aa1!Aa1', 'too short (11 chars)'],
        ['password123!', 'no uppercase'],
        ['PASSWORD123!', 'no lowercase'],
        ['PasswordWord!', 'no digit'],
        ['Password1234', 'no special char'],
        ['', 'empty'],
    ])('rejects %s (%s)', (input) => {
        expect(passwordSchema.safeParse(input).success).toBe(false);
    });
});

describe('loginSchema', () => {
    it('accepts a valid email + password', () => {
        const result = loginSchema.safeParse({
            email: 'jane@test.com',
            password: 'Password123!',
        });
        expect(result.success).toBe(true);
    });

    it('rejects an invalid email', () => {
        const result = loginSchema.safeParse({
            email: 'not-an-email',
            password: 'Password123!',
        });
        expect(result.success).toBe(false);
        expect(result.error?.issues.some((i) => i.path[0] === 'email')).toBe(
            true,
        );
    });

    it('rejects when password is missing', () => {
        const result = loginSchema.safeParse({ email: 'jane@test.com' });
        expect(result.success).toBe(false);
    });
});

describe('signupSchema', () => {
    const baseValid = {
        email: 'jane@test.com',
        password: 'Password123!',
        firstName: 'Jane',
        lastName: 'Doe',
        gender: 'FEMALE' as const,
        birthdate: '1995-06-15',
    };

    it('accepts a valid signup payload', () => {
        expect(signupSchema.safeParse(baseValid).success).toBe(true);
    });

    it('rejects when firstName is empty', () => {
        const result = signupSchema.safeParse({ ...baseValid, firstName: '' });
        expect(result.success).toBe(false);
    });

    it('rejects when lastName is empty', () => {
        const result = signupSchema.safeParse({ ...baseValid, lastName: '' });
        expect(result.success).toBe(false);
    });

    it('rejects when gender is missing', () => {
        const { gender, ...rest } = baseValid;
        void gender;
        expect(signupSchema.safeParse(rest).success).toBe(false);
    });

    it('rejects when gender is not in the enum', () => {
        const result = signupSchema.safeParse({
            ...baseValid,
            gender: 'OTHER',
        });
        expect(result.success).toBe(false);
    });

    describe('birthdate (exact age, 15-120)', () => {
        const NOW = new Date('2026-05-14T12:00:00Z');
        const messages = (birthdate: unknown) =>
            signupSchema
                .safeParse({ ...baseValid, birthdate })
                .error?.issues.map((i) => i.message);

        beforeEach(() => {
            jest.useFakeTimers();
            jest.setSystemTime(NOW);
        });
        afterEach(() => {
            jest.useRealTimers();
        });

        it('accepts a user who turns 15 today', () => {
            expect(
                signupSchema.safeParse({
                    ...baseValid,
                    birthdate: '2011-05-14',
                }).success,
            ).toBe(true);
        });

        it('rejects a user who turns 15 tomorrow (still 14) with the 15-year message', () => {
            expect(messages('2011-05-15')).toEqual([
                'Vous devez avoir au moins 15 ans',
            ]);
        });

        it('rejects a young child', () => {
            expect(messages('2020-01-01')).toEqual([
                'Vous devez avoir au moins 15 ans',
            ]);
        });

        it('rejects an unrealistically old user (>120) with its own message', () => {
            expect(messages('1900-01-01')).toEqual([
                'Date de naissance invalide',
            ]);
        });

        it('rejects a date in the future', () => {
            expect(messages('2030-01-01')).toEqual([
                'La date de naissance ne peut pas être dans le futur',
            ]);
        });

        it('rejects an empty value with a single required message', () => {
            expect(messages('')).toEqual(['La date de naissance est requise']);
        });

        it.each(['1995', '15/06/1995', '1995-6-15', '1995-02-30'])(
            'rejects the malformed or impossible date %s',
            (value) => {
                expect(messages(value)).toEqual([
                    'Date de naissance invalide (format AAAA-MM-JJ)',
                ]);
            },
        );
    });
});
