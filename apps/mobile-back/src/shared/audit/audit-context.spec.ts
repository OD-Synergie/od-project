import { describe, it, expect } from 'vitest';
import type { Request } from 'express';
import { auditContext, readDeviceId } from './audit-context';

const VALID = 'AbCdEf0123456789_-AbCdEf0123456789';
const reqWith = (headers: unknown, ip = '203.0.113.7') =>
  ({ headers, ip }) as unknown as Request;

describe('readDeviceId', () => {
  it('returns a well-formed header value', () => {
    expect(readDeviceId(reqWith({ 'x-device-id': VALID }))).toBe(VALID);
  });

  it.each([
    ['missing header', {}],
    ['no headers object', undefined],
    ['too short', { 'x-device-id': 'short' }],
    ['too long', { 'x-device-id': 'a'.repeat(129) }],
    ['forbidden characters', { 'x-device-id': 'a'.repeat(20) + '!' }],
    ['array value', { 'x-device-id': [VALID] }],
  ])('ignores %s', (_label, headers) => {
    expect(readDeviceId(reqWith(headers))).toBeUndefined();
  });

  it('accepts the 16 and 128 character boundaries', () => {
    expect(readDeviceId(reqWith({ 'x-device-id': 'a'.repeat(16) }))).toBe(
      'a'.repeat(16),
    );
    expect(readDeviceId(reqWith({ 'x-device-id': 'a'.repeat(128) }))).toBe(
      'a'.repeat(128),
    );
  });
});

describe('auditContext', () => {
  it('returns ip and device id', () => {
    expect(auditContext(reqWith({ 'x-device-id': VALID }))).toEqual({
      ip: '203.0.113.7',
      deviceId: VALID,
    });
  });

  it('leaves deviceId undefined when absent', () => {
    expect(auditContext(reqWith({}))).toEqual({
      ip: '203.0.113.7',
      deviceId: undefined,
    });
  });
});
