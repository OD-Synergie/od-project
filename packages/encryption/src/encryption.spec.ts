import { describe, it, expect, beforeEach } from 'vitest';
import * as crypto from 'node:crypto';
import {
  createEncryption,
  assertStrongKey,
  parsePreviousKeys,
  encryptionOptionsFromEnv,
  type Encryption,
} from './encryption';

const TEST_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const INDEX_KEY =
  'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const OTHER_KEY =
  '1f2e3d4c5b6a79880a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef';

const make = (extra: Partial<Parameters<typeof createEncryption>[0]> = {}) =>
  createEncryption({
    key: TEST_KEY,
    indexKey: INDEX_KEY,
    enabled: true,
    ...extra,
  });

describe('createEncryption — key validation', () => {
  it('throws when enabled=true and the key is empty', () => {
    expect(() => createEncryption({ key: '', enabled: true })).toThrow(
      /ENCRYPTION_KEY must be 64 hex characters/,
    );
  });

  it('throws when enabled=true and the key is too short', () => {
    expect(() => createEncryption({ key: 'abcdef', enabled: true })).toThrow(
      /must be 64 hex characters/,
    );
  });

  it('throws when the key is 64 chars but not hexadecimal', () => {
    expect(() =>
      createEncryption({ key: 'z'.repeat(64), enabled: true }),
    ).toThrow(/must be 64 hex characters/);
  });

  it('accepts an empty key when enabled=false (cleartext dev boot)', () => {
    expect(() => createEncryption({ key: '', enabled: false })).not.toThrow();
  });

  it('accepts a nonsensical key when enabled=false', () => {
    expect(() =>
      createEncryption({ key: 'nawak', enabled: false }),
    ).not.toThrow();
  });

  it('rejects an invalid blind index key', () => {
    expect(() => make({ indexKey: 'short' })).toThrow(
      /BLIND_INDEX_KEY must be 64 hex characters/,
    );
  });

  it('rejects a blind index key identical to the encryption key', () => {
    expect(() => make({ indexKey: TEST_KEY })).toThrow(/must differ/);
  });

  it('rejects an invalid key version', () => {
    expect(() => make({ keyVersion: 0 })).toThrow(/positive integer/);
    expect(() => make({ keyVersion: 1.5 })).toThrow(/positive integer/);
  });
});

describe('createEncryption — pass-through mode (enabled=false)', () => {
  // Construction dans beforeEach (pas au niveau module) : un mutant qui casse
  // la construction échoue DANS un test → Stryker le compte killed, au lieu de
  // casser le chargement du fichier (mis-classé survived par le runner vitest).
  let enc: Encryption;
  beforeEach(() => {
    enc = createEncryption({ key: '', enabled: false });
  });

  it('encrypt returns the input unchanged', () => {
    expect(enc.encrypt('Alice')).toBe('Alice');
  });

  it('decrypt returns the input unchanged', () => {
    expect(enc.decrypt('Alice')).toBe('Alice');
  });

  it('blindIndex only normalizes (lowercase + trim), no hashing', () => {
    expect(enc.blindIndex('  Alice@Example.COM  ')).toBe('alice@example.com');
  });

  it('keyVersionOf reports the configured version (default 1)', () => {
    expect(enc.keyVersionOf('Alice')).toBe(1);
    expect(
      createEncryption({ key: '', enabled: false, keyVersion: 3 }).keyVersionOf(
        'x',
      ),
    ).toBe(3);
  });
});

describe('createEncryption — AES-256-GCM (non-deterministic)', () => {
  let enc: Encryption;
  beforeEach(() => {
    enc = make();
  });

  it('roundtrip encrypt + decrypt', () => {
    const original = 'Alice Dupont';
    expect(enc.decrypt(enc.encrypt(original))).toBe(original);
  });

  it('produces different ciphertexts for the same plaintext', () => {
    const text = 'test@example.com';
    const c1 = enc.encrypt(text);
    const c2 = enc.encrypt(text);
    expect(c1).not.toBe(c2);
    expect(enc.decrypt(c1)).toBe(text);
    expect(enc.decrypt(c2)).toBe(text);
  });

  it('handles special characters (accents, CJK, emoji)', () => {
    const original = 'Héloïse Müller 你好 🎉';
    expect(enc.decrypt(enc.encrypt(original))).toBe(original);
  });

  it('throws with an explicit message on invalid format', () => {
    expect(() => enc.decrypt('invalid-format')).toThrow(
      /Invalid encrypted format/,
    );
  });

  it('rejects the legacy unversioned format (iv:authTag:ciphertext)', () => {
    expect(() => enc.decrypt('00:11:22')).toThrow(/Invalid encrypted format/);
  });

  it('the ciphertext does not contain the original cleartext', () => {
    const encrypted = enc.encrypt('Données sensibles');
    expect(encrypted).not.toContain('Données sensibles');
    expect(encrypted).toMatch(/^v1:[0-9a-f:]+$/);
  });

  it('rejects a truncated authentication tag, even a valid prefix of the real one', () => {
    const [v, iv, tag, ct] = enc.encrypt('Alice').split(':');
    // 4 octets : Node l'accepterait sans authTagLength imposé.
    // Message de ce module (pas celui de Node, qui parlerait de « length »).
    const expected = 'Invalid authentication tag: expected 16 bytes';
    expect(() => enc.decrypt([v, iv, tag.slice(0, 8), ct].join(':'))).toThrow(
      expected,
    );
    expect(() => enc.decrypt([v, iv, tag.slice(0, 30), ct].join(':'))).toThrow(
      expected,
    );
  });

  it.each([
    ['a fifth part', (b: string) => `${b}:00`],
    ['text before the version', (b: string) => `x${b}`],
    ['text after the version', (b: string) => b.replace(/^v1:/, 'v1x:')],
  ])('rejects a blob with %s', (_label, forge) => {
    expect(() => enc.decrypt(forge(enc.encrypt('Alice')))).toThrow(
      /Invalid encrypted format/,
    );
  });

  it('rejects a tampered ciphertext (authentication)', () => {
    const [v, iv, tag, ct] = enc.encrypt('Alice').split(':');
    const flipped = (ct[0] === '0' ? '1' : '0') + ct.slice(1);
    expect(() => enc.decrypt([v, iv, tag, flipped].join(':'))).toThrow();
  });
});

describe('createEncryption — key versioning & rotation', () => {
  it('tags the ciphertext with the current key version', () => {
    const enc = make({ keyVersion: 4 });
    const encrypted = enc.encrypt('Alice');
    expect(encrypted.startsWith('v4:')).toBe(true);
    expect(enc.keyVersionOf(encrypted)).toBe(4);
  });

  it('decrypts values written with a previous key and encrypts with the new one', () => {
    const v1 = make({ key: OTHER_KEY, keyVersion: 1 });
    const oldBlob = v1.encrypt('Alice');

    const v2 = make({
      key: TEST_KEY,
      keyVersion: 2,
      previousKeys: { 1: OTHER_KEY },
    });
    expect(v2.decrypt(oldBlob)).toBe('Alice');
    expect(v2.keyVersionOf(oldBlob)).toBe(1);
    expect(v2.encrypt('Alice').startsWith('v2:')).toBe(true);
  });

  it('reads a version number of several digits', () => {
    const enc = make({ keyVersion: 12 });
    const encrypted = enc.encrypt('Alice');
    expect(encrypted.startsWith('v12:')).toBe(true);
    expect(enc.decrypt(encrypted)).toBe('Alice');
    expect(enc.keyVersionOf(encrypted)).toBe(12);
  });

  it('cannot decrypt a version it has no key for', () => {
    const v1 = make({ key: OTHER_KEY, keyVersion: 1 });
    const v2 = make({ key: TEST_KEY, keyVersion: 2 });
    expect(() => v2.decrypt(v1.encrypt('Alice'))).toThrow(
      /No encryption key available for version v1/,
    );
  });

  it('rejects a previous key list containing the current version', () => {
    expect(() =>
      make({ keyVersion: 2, previousKeys: { 2: OTHER_KEY } }),
    ).toThrow(/must not contain the current version/);
  });

  it('rejects an invalid previous key', () => {
    expect(() => make({ keyVersion: 2, previousKeys: { 1: 'nope' } })).toThrow(
      /previous key v1 must be 64 hex characters/,
    );
  });

  it('rotating the encryption key does NOT change the blind index', () => {
    const before = make({ key: TEST_KEY });
    const after = make({ key: OTHER_KEY, keyVersion: 2 });
    expect(after.blindIndex('alice@example.com')).toBe(
      before.blindIndex('alice@example.com'),
    );
  });
});

describe('createEncryption — blind index (HMAC-SHA256)', () => {
  let enc: Encryption;
  beforeEach(() => {
    enc = make();
  });

  it('is stable for the same input', () => {
    expect(enc.blindIndex('alice@example.com')).toBe(
      enc.blindIndex('alice@example.com'),
    );
  });

  it('differs for different inputs', () => {
    expect(enc.blindIndex('alice@example.com')).not.toBe(
      enc.blindIndex('bob@example.com'),
    );
  });

  it('normalizes (lowercase + trim) before hashing', () => {
    expect(enc.blindIndex('  Alice@Example.COM  ')).toBe(
      enc.blindIndex('alice@example.com'),
    );
  });

  it('is a 64-char hex digest that does not contain the input', () => {
    const idx = enc.blindIndex('alice@example.com');
    expect(idx).toMatch(/^[0-9a-f]{64}$/);
    expect(idx).not.toContain('alice');
  });

  it('is not the raw index key material (domain separation)', () => {
    const plainHmac = crypto
      .createHmac('sha256', Buffer.from(INDEX_KEY, 'hex'))
      .update('alice@example.com')
      .digest('hex');
    expect(enc.blindIndex('alice@example.com')).not.toBe(plainHmac);
  });

  it('separates purposes: same value, different index per purpose', () => {
    expect(enc.blindIndex('203.0.113.7', 'ip')).not.toBe(
      enc.blindIndex('203.0.113.7', 'email'),
    );
  });

  it('has a distinct index for the device purpose', () => {
    expect(enc.blindIndex('abc', 'device')).not.toBe(
      enc.blindIndex('abc', 'ip'),
    );
    expect(enc.blindIndex('abc', 'device')).not.toBe(
      enc.blindIndex('abc', 'email'),
    );
  });

  it('defaults to the email purpose', () => {
    expect(enc.blindIndex('alice@example.com')).toBe(
      enc.blindIndex('alice@example.com', 'email'),
    );
  });

  it('throws when no index key was provided', () => {
    const noIndex = createEncryption({ key: TEST_KEY, enabled: true });
    expect(() => noIndex.blindIndex('alice@example.com')).toThrow(
      /BLIND_INDEX_KEY is required/,
    );
  });
});

describe('createEncryption — interop between instances', () => {
  it('two instances with the same keys are compatible (written by A, read by B)', () => {
    const a = make();
    const b = make();

    const gcm = a.encrypt('Alice');
    expect(b.decrypt(gcm)).toBe('Alice');
    expect(b.blindIndex('alice@example.com')).toBe(
      a.blindIndex('alice@example.com'),
    );
  });

  it('different index keys → different blind index', () => {
    const a = make();
    const b = make({ indexKey: OTHER_KEY });

    expect(b.blindIndex('alice@example.com')).not.toBe(
      a.blindIndex('alice@example.com'),
    );
  });
});

/**
 * Golden vectors : sorties chiffrées EXACTES (octets figés) plutôt que des
 * roundtrips auto-cohérents. Un roundtrip `decrypt(encrypt(x)) === x` reste
 * vert même si l'algo, le label HKDF ou un encodage change (tant que les deux
 * sens changent ensemble). Figer la sortie verrouille le contrat de format —
 * LOAD-BEARING : ces vecteurs ne doivent changer qu'avec une rotation des
 * données chiffrées / indexées en DB.
 *
 * Les index ont été produits par un oracle node:crypto indépendant
 * (HMAC-SHA256 avec HKDF-SHA256(indexKey, info=label du purpose)). Le GCM
 * utilise un IV aléatoire en prod (non figeable) : on fige donc un blob de
 * référence pour le sens `decrypt`, plus un oracle pour le sens `encrypt`.
 */
describe('createEncryption — golden vectors', () => {
  let enc: Encryption;
  beforeEach(() => {
    enc = make();
  });

  const EMAIL_INDEX_GOLDEN =
    'f4cd3987eacb9e3d1b89a4d8df068a1dfd15b29f3cccd14f5972d4ef04353633';
  const IP_INDEX_GOLDEN =
    '303b56d39c10eec75998c172889559a9ad425967dade2b2a08e9a7fb406780db';
  // AES-256-GCM, IV fixe (test only) : encrypt('Alice'), format v1:iv:authTag:ct.
  const GCM_GOLDEN =
    'v1:00112233445566778899aabbccddeeff:919a56993c2a6712d7e4424b83459560:0275d1256e';

  it('blindIndex (email) produces exactly the reference digest', () => {
    expect(enc.blindIndex('alice@example.com')).toBe(EMAIL_INDEX_GOLDEN);
  });

  it('blindIndex (ip) produces exactly the reference digest', () => {
    expect(enc.blindIndex('203.0.113.7', 'ip')).toBe(IP_INDEX_GOLDEN);
  });

  it('decrypt decrypts a reference GCM blob', () => {
    expect(enc.decrypt(GCM_GOLDEN)).toBe('Alice');
  });

  it('encrypt produces a blob decryptable by an independent GCM oracle', () => {
    // Oracle externe (node crypto direct) avec les paramètres CORRECTS : si
    // l'implémentation mute un encodage ou l'algo côté encrypt, l'oracle
    // échoue à retrouver le plaintext.
    const key = Buffer.from(TEST_KEY, 'hex');
    const [version, ivHex, tagHex, ctHex] = enc.encrypt('Bob').split(':');
    expect(version).toBe('v1');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const out = decipher.update(ctHex, 'hex', 'utf8') + decipher.final('utf8');
    expect(out).toBe('Bob');
  });
});

describe('assertStrongKey', () => {
  it('accepts a random-looking key', () => {
    expect(() => assertStrongKey(OTHER_KEY, 'K')).not.toThrow();
    expect(() =>
      assertStrongKey(crypto.randomBytes(32).toString('hex'), 'K'),
    ).not.toThrow();
  });

  it('rejects a key with too few distinct characters', () => {
    expect(() => assertStrongKey('ab'.repeat(32), 'K')).toThrow(/too few/);
    expect(() => assertStrongKey('0'.repeat(64), 'K')).toThrow(/too few/);
  });

  it('rejects a repeated pattern even with enough distinct characters', () => {
    expect(() => assertStrongKey('0123456789abcdef'.repeat(4), 'K')).toThrow(
      /repeating pattern/,
    );
  });

  it('accepts exactly 10 distinct characters without a repeating pattern', () => {
    const key = '0123456789'.repeat(7).slice(0, 64);
    expect(new Set(key).size).toBe(10);
    expect(() => assertStrongKey(key, 'K')).not.toThrow();
  });

  it('rejects a key with text after 64 valid hex characters', () => {
    expect(() => assertStrongKey(`${OTHER_KEY}zz`, 'MY_KEY')).toThrow(
      /MY_KEY must be 64 hex characters/,
    );
  });

  it('rejects a malformed key', () => {
    expect(() => assertStrongKey('abc', 'MY_KEY')).toThrow(
      /MY_KEY must be 64 hex characters/,
    );
  });

  it('is case-insensitive when detecting patterns', () => {
    expect(() => assertStrongKey('0123456789aBcDeF'.repeat(4), 'K')).toThrow(
      /repeating pattern/,
    );
  });
});

describe('parsePreviousKeys', () => {
  it('returns an empty map for undefined or empty input', () => {
    expect(parsePreviousKeys(undefined)).toEqual({});
    expect(parsePreviousKeys('')).toEqual({});
    expect(parsePreviousKeys('  ')).toEqual({});
  });

  it('parses a comma-separated list of version:hex', () => {
    expect(parsePreviousKeys(` 1:${TEST_KEY} , 2:${OTHER_KEY}`)).toEqual({
      1: TEST_KEY,
      2: OTHER_KEY,
    });
  });

  it.each(['abc', '0:aa', 'x:aa', '1:', '1.5:aa', '1:aa:bb', '-1:aa'])(
    'rejects malformed entry %s',
    (raw) => {
      expect(() => parsePreviousKeys(raw)).toThrow(/ENCRYPTION_PREVIOUS_KEYS/);
    },
  );
});

describe('encryptionOptionsFromEnv', () => {
  it('maps environment variables to options', () => {
    expect(
      encryptionOptionsFromEnv({
        ENABLE_DATA_ENCRYPTION: 'true',
        ENCRYPTION_KEY: TEST_KEY,
        ENCRYPTION_KEY_VERSION: '3',
        ENCRYPTION_PREVIOUS_KEYS: `2:${OTHER_KEY}`,
        BLIND_INDEX_KEY: INDEX_KEY,
      }),
    ).toEqual({
      key: TEST_KEY,
      enabled: true,
      keyVersion: 3,
      previousKeys: { 2: OTHER_KEY },
      indexKey: INDEX_KEY,
    });
  });

  it('applies defaults when variables are absent', () => {
    expect(encryptionOptionsFromEnv({})).toEqual({
      key: '',
      enabled: false,
      keyVersion: 1,
      previousKeys: {},
      indexKey: undefined,
    });
  });

  it('lets the caller force `enabled`', () => {
    expect(encryptionOptionsFromEnv({}, true).enabled).toBe(true);
    expect(
      encryptionOptionsFromEnv({ ENABLE_DATA_ENCRYPTION: 'true' }, false)
        .enabled,
    ).toBe(false);
  });
});
