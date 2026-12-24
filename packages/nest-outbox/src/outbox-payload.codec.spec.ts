import { describe, it, expect } from 'vitest';
import { createEncryption } from '@od-project/encryption';
import { createOutboxPayloadCodec } from './outbox-payload.codec';

const KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const payload = {
  userId: 'u1',
  email: 'alice@example.com',
  firstName: 'Alice',
  token: 'secret-token',
};

describe('createOutboxPayloadCodec', () => {
  const encryption = createEncryption({ key: KEY, enabled: true });
  const codec = createOutboxPayloadCodec(encryption, true);

  it('hides every sensitive field but keeps userId readable', () => {
    const stored = codec.encode(payload);

    expect(stored).toEqual({ userId: 'u1', __enc: expect.any(String) });
    const raw = JSON.stringify(stored);
    expect(raw).not.toContain('alice@example.com');
    expect(raw).not.toContain('Alice');
    expect(raw).not.toContain('secret-token');
  });

  it('round-trips the payload', () => {
    expect(codec.decode(codec.encode(payload))).toEqual(payload);
  });

  it('omits userId from the envelope when the payload has none', () => {
    expect(codec.encode({ a: 1 })).toEqual({ __enc: expect.any(String) });
  });

  it('passes a legacy plaintext payload through on decode', () => {
    expect(codec.decode(payload)).toEqual(payload);
  });

  it('rejects a tampered ciphertext (GCM authentication)', () => {
    const stored = codec.encode(payload) as { __enc: string };
    const [iv, tag, data] = stored.__enc.split(':');
    const flipped = (data![0] === '0' ? '1' : '0') + data!.slice(1);
    expect(() => codec.decode({ __enc: `${iv}:${tag}:${flipped}` })).toThrow();
  });

  it.each([
    null,
    undefined,
    'text',
    42,
    true,
    {},
    { __enc: 123 },
    { __enc: null },
  ])('passes a non-envelope value through on decode: %j', (value) => {
    expect(codec.decode(value)).toBe(value);
  });

  it('round-trips payloads that are not objects', () => {
    expect(codec.decode(codec.encode(null))).toBeNull();
    expect(codec.decode(codec.encode('plain'))).toBe('plain');
    expect(codec.decode(codec.encode([1, 2]))).toEqual([1, 2]);
  });

  it('does not leak a non-string userId into the envelope', () => {
    const stored = codec.encode({ userId: 42, a: 1 }) as Record<
      string,
      unknown
    >;
    expect(stored).not.toHaveProperty('userId');
    expect(codec.decode(stored)).toEqual({ userId: 42, a: 1 });
  });

  it('is a pass-through when disabled', () => {
    const off = createOutboxPayloadCodec(
      createEncryption({ key: '', enabled: false }),
      false,
    );
    expect(off.encode(payload)).toBe(payload);
    expect(off.decode(payload)).toBe(payload);
  });
});
