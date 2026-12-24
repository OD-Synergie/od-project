import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const generateCsrfToken = vi.fn();
const ensureCsrfSessionId = vi.fn();
vi.mock('@lib/csrf', () => ({
  generateCsrfToken: (...args: unknown[]) => generateCsrfToken(...args),
  ensureCsrfSessionId: (...args: unknown[]) => ensureCsrfSessionId(...args),
}));

// Import after the mock is registered.
import { CsrfController } from './csrf.controller';

describe('CsrfController', () => {
  let controller: CsrfController;

  beforeEach(() => {
    generateCsrfToken.mockReset();
    ensureCsrfSessionId.mockReset();
    controller = new CsrfController();
  });

  it('binds the browser identifier before generating the token', () => {
    generateCsrfToken.mockReturnValue('csrf-123');
    const req = {} as Request;
    const res = { json: vi.fn() } as unknown as Response;

    controller.getCsrfToken(req, res);

    expect(ensureCsrfSessionId).toHaveBeenCalledWith(req, res);
    expect(ensureCsrfSessionId.mock.invocationCallOrder[0]).toBeLessThan(
      generateCsrfToken.mock.invocationCallOrder[0]!,
    );
  });

  it('generates a token and returns it as JSON', () => {
    generateCsrfToken.mockReturnValue('csrf-123');
    const req = {} as Request;
    const json = vi.fn().mockReturnValue('json-result');
    const res = { json } as unknown as Response;

    const result = controller.getCsrfToken(req, res);

    expect(generateCsrfToken).toHaveBeenCalledWith(req, res);
    expect(json).toHaveBeenCalledWith({ token: 'csrf-123' });
    expect(result).toBe('json-result');
  });
});
