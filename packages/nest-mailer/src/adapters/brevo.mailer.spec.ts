import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BrevoMailer, BrevoApiError, BrevoMailerOptions } from './brevo.mailer';

interface MockResponseInit {
  ok: boolean;
  status: number;
  jsonBody?: unknown;
  textBody?: string;
  jsonThrows?: boolean;
}

function mockResponse(init: MockResponseInit): Response {
  return {
    ok: init.ok,
    status: init.status,
    json: vi.fn(async () => {
      if (init.jsonThrows) throw new Error('invalid json');
      return init.jsonBody;
    }),
    text: vi.fn(async () => init.textBody ?? ''),
  } as unknown as Response;
}

function buildMailer(
  fetchImpl: typeof fetch,
  overrides: Partial<BrevoMailerOptions> = {},
): BrevoMailer {
  return new BrevoMailer({
    apiKey: 'test-key',
    fromEmail: 'noreply@example.com',
    fromName: 'Test App',
    fetchImpl,
    ...overrides,
  });
}

describe('BrevoMailer', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends a POST request matching the Brevo API for a basic HTML mail', async () => {
    fetchMock.mockResolvedValueOnce(
      mockResponse({
        ok: true,
        status: 201,
        jsonBody: { messageId: 'msg-123' },
      }),
    );

    const mailer = buildMailer(fetchMock as unknown as typeof fetch);
    const result = await mailer.send({
      to: { email: 'dest@example.com', name: 'Dest' },
      subject: 'Hello',
      html: '<p>Hi</p>',
    });

    expect(result).toEqual({ messageId: 'msg-123' });
    expect(fetchMock).toHaveBeenCalledOnce();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'api-key': 'test-key',
      'content-type': 'application/json',
      accept: 'application/json',
    });
    expect(JSON.parse(init.body)).toEqual({
      sender: { email: 'noreply@example.com', name: 'Test App' },
      to: [{ email: 'dest@example.com', name: 'Dest' }],
      subject: 'Hello',
      htmlContent: '<p>Hi</p>',
    });
  });

  it('sends templateId + params instead of htmlContent', async () => {
    fetchMock.mockResolvedValueOnce(
      mockResponse({
        ok: true,
        status: 201,
        jsonBody: { messageId: 'msg-tpl' },
      }),
    );

    const mailer = buildMailer(fetchMock as unknown as typeof fetch);
    await mailer.send({
      to: { email: 'dest@example.com' },
      subject: 'Templated',
      templateId: 42,
      params: { firstName: 'Alice', link: 'https://x.test/verify' },
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.templateId).toBe(42);
    expect(body.params).toEqual({
      firstName: 'Alice',
      link: 'https://x.test/verify',
    });
    expect(body.htmlContent).toBeUndefined();
  });

  it('overrides the sender via params.from', async () => {
    fetchMock.mockResolvedValueOnce(
      mockResponse({
        ok: true,
        status: 201,
        jsonBody: { messageId: 'msg-from' },
      }),
    );

    const mailer = buildMailer(fetchMock as unknown as typeof fetch);
    await mailer.send({
      to: { email: 'dest@example.com' },
      subject: 'Custom sender',
      html: '<p>Hi</p>',
      from: { email: 'custom@example.com', name: 'Custom Name' },
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.sender).toEqual({
      email: 'custom@example.com',
      name: 'Custom Name',
    });
  });

  it('propagates a fetch network error as-is', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    const mailer = buildMailer(fetchMock as unknown as typeof fetch);
    await expect(
      mailer.send({
        to: { email: 'dest@example.com' },
        subject: 'x',
        html: '<p>x</p>',
      }),
    ).rejects.toThrow('ECONNREFUSED');
  });

  it('throws BrevoApiError on 4xx with a parsed JSON body', async () => {
    fetchMock.mockResolvedValueOnce(
      mockResponse({
        ok: false,
        status: 400,
        jsonBody: { code: 'invalid_parameter', message: 'subject missing' },
      }),
    );

    const mailer = buildMailer(fetchMock as unknown as typeof fetch);
    let caught: unknown;
    try {
      await mailer.send({
        to: { email: 'dest@example.com' },
        subject: '',
        html: '<p>x</p>',
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(BrevoApiError);
    const apiError = caught as BrevoApiError;
    expect(apiError.status).toBe(400);
    expect(apiError.body).toEqual({
      code: 'invalid_parameter',
      message: 'subject missing',
    });
    expect(apiError.message).toBe('Brevo API error 400');
  });

  it('falls back to text() when the error body is non-JSON', async () => {
    fetchMock.mockResolvedValueOnce(
      mockResponse({
        ok: false,
        status: 400,
        jsonThrows: true,
        textBody: '<html>Bad Request</html>',
      }),
    );

    const mailer = buildMailer(fetchMock as unknown as typeof fetch);
    let caught: unknown;
    try {
      await mailer.send({
        to: { email: 'dest@example.com' },
        subject: 'x',
        html: '<p>x</p>',
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(BrevoApiError);
    expect((caught as BrevoApiError).body).toBe('<html>Bad Request</html>');
  });

  it('falls back to "<no body>" when both json() and text() fail', async () => {
    // Body d'erreur totalement illisible : json() rejette, puis text() rejette
    // aussi → dégradation gracieuse sur un placeholder plutôt qu'un crash.
    const unreadable = {
      ok: false,
      status: 502,
      json: vi.fn(async () => {
        throw new Error('not json');
      }),
      text: vi.fn(async () => {
        throw new Error('not text');
      }),
    } as unknown as Response;
    fetchMock.mockResolvedValueOnce(unreadable);

    const mailer = buildMailer(fetchMock as unknown as typeof fetch);
    let caught: unknown;
    try {
      await mailer.send({
        to: { email: 'dest@example.com' },
        subject: 'x',
        html: '<p>x</p>',
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(BrevoApiError);
    expect((caught as BrevoApiError).body).toBe('<no body>');
  });

  it.each([
    [302, false],
    [399, false],
    [400, true],
    [401, true],
    [404, true],
    [429, false],
    [499, true],
    [500, false],
    [503, false],
  ])('marks a %i error as permanent=%s', (status, permanent) => {
    expect(new BrevoApiError('x', status, null).permanent).toBe(permanent);
  });

  it('bounds every call with a timeout signal (10 s by default)', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    fetchMock.mockResolvedValueOnce(
      mockResponse({ ok: true, status: 201, jsonBody: { messageId: 'm' } }),
    );

    await buildMailer(fetchMock as unknown as typeof fetch).send({
      to: { email: 'dest@example.com' },
      subject: 'x',
      html: '<p>x</p>',
    });

    expect(timeout).toHaveBeenCalledWith(10_000);
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    timeout.mockRestore();
  });

  it('uses the configured timeout', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    fetchMock.mockResolvedValueOnce(
      mockResponse({ ok: true, status: 201, jsonBody: {} }),
    );

    await buildMailer(fetchMock as unknown as typeof fetch, {
      timeoutMs: 2_500,
    }).send({ to: { email: 'dest@example.com' }, subject: 'x', html: 'x' });

    expect(timeout).toHaveBeenCalledWith(2_500);
    timeout.mockRestore();
  });

  it('throws BrevoApiError on 5xx', async () => {
    fetchMock.mockResolvedValueOnce(
      mockResponse({
        ok: false,
        status: 503,
        jsonBody: { message: 'service unavailable' },
      }),
    );

    const mailer = buildMailer(fetchMock as unknown as typeof fetch);
    await expect(
      mailer.send({
        to: { email: 'dest@example.com' },
        subject: 'x',
        html: '<p>x</p>',
      }),
    ).rejects.toMatchObject({
      name: 'BrevoApiError',
      status: 503,
    });
  });

  it('returns an undefined messageId when the ok response has no messageId', async () => {
    fetchMock.mockResolvedValueOnce(
      mockResponse({ ok: true, status: 201, jsonBody: {} }),
    );

    const mailer = buildMailer(fetchMock as unknown as typeof fetch);
    const result = await mailer.send({
      to: { email: 'dest@example.com' },
      subject: 'x',
      html: '<p>x</p>',
    });
    expect(result).toEqual({ messageId: undefined });
  });

  it('falls back to globalThis.fetch when no fetchImpl is provided', async () => {
    const globalFetch = vi
      .fn()
      .mockResolvedValue(
        mockResponse({ ok: true, status: 201, jsonBody: { messageId: 'g' } }),
      );
    vi.stubGlobal('fetch', globalFetch);

    // Pas de fetchImpl : l'adapter doit utiliser le fetch global (chemin prod).
    const mailer = new BrevoMailer({
      apiKey: 'test-key',
      fromEmail: 'noreply@example.com',
      fromName: 'Test App',
    });
    const result = await mailer.send({
      to: { email: 'dest@example.com' },
      subject: 'x',
      html: '<p>x</p>',
    });

    expect(globalFetch).toHaveBeenCalledOnce();
    expect(result).toEqual({ messageId: 'g' });
  });
});
