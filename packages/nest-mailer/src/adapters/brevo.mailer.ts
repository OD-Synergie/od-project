import { Injectable } from '@nestjs/common';
import { MailerPort, MailerSendParams, MailerSendResult } from '../mailer.port';

/**
 * Implémentation `MailerPort` qui appelle directement l'API HTTP Brevo via
 * `fetch` natif (Node ≥ 18). Pas de dépendance vers `@getbrevo/brevo` — on
 * évite le couplage au SDK provider, ce qui rend le swap (Mailgun, SES…)
 * trivial : écrire un nouvel adapter du même `MailerPort`.
 *
 * Endpoint utilisé : `POST https://api.brevo.com/v3/smtp/email`
 * Doc : https://developers.brevo.com/reference/sendtransacemail
 */

export interface BrevoMailerOptions {
  apiKey: string;
  fromEmail: string;
  fromName: string;
  /** Surcharge utile pour les tests (default: api.brevo.com). */
  baseUrl?: string;
  /** Surcharge utile pour mock (default: globalThis.fetch). */
  fetchImpl?: typeof fetch;
  /**
   * Délai maximal d'un appel, en millisecondes (défaut 10 s). Sans lui, une
   * connexion qui pend figerait le worker outbox, et donc tous les mails.
   */
  timeoutMs?: number;
}

/** Délai maximal par défaut d'un appel à l'API Brevo. */
export const BREVO_DEFAULT_TIMEOUT_MS = 10_000;

interface BrevoSendBody {
  sender: { email: string; name?: string };
  to: Array<{ email: string; name?: string }>;
  subject: string;
  htmlContent?: string;
  templateId?: number;
  params?: Record<string, unknown>;
}

interface BrevoSendResponse {
  messageId?: string;
}

export class BrevoApiError extends Error {
  /**
   * Vrai pour une requête refusée (4xx hors 429) : la rejouer ne change rien.
   * Lu par l'outbox (contrat `permanent: true`), qui passe alors l'événement
   * en FAILED sans nouvelle tentative. 429 (trop de requêtes) et 5xx restent
   * transitoires.
   */
  public readonly permanent: boolean;

  constructor(
    message: string,
    public readonly status: number,
    public readonly body: unknown,
  ) {
    super(message);
    this.name = 'BrevoApiError';
    this.permanent = status >= 400 && status < 500 && status !== 429;
  }
}

@Injectable()
export class BrevoMailer implements MailerPort {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: BrevoMailerOptions) {
    this.timeoutMs = options.timeoutMs ?? BREVO_DEFAULT_TIMEOUT_MS;
    this.baseUrl = options.baseUrl ?? 'https://api.brevo.com';
    // Bind est nécessaire : sans bind, fetch natif perd son `this` interne.
    this.fetchImpl = (options.fetchImpl ?? globalThis.fetch).bind(globalThis);
  }

  async send(params: MailerSendParams): Promise<MailerSendResult> {
    const body = this.buildSendBody(params);

    const response = await this.fetchImpl(`${this.baseUrl}/v3/smtp/email`, {
      method: 'POST',
      headers: {
        'api-key': this.options.apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(body),
      // Délai dépassé : l'appel échoue (erreur transitoire, rejouée par
      // l'outbox) au lieu de bloquer le worker.
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      throw new BrevoApiError(
        `Brevo API error ${response.status}`,
        response.status,
        await this.readErrorBody(response),
      );
    }

    const data = (await response.json()) as BrevoSendResponse;
    return { messageId: data.messageId };
  }

  private buildSendBody(params: MailerSendParams): BrevoSendBody {
    const body: BrevoSendBody = {
      sender: params.from ?? {
        email: this.options.fromEmail,
        name: this.options.fromName,
      },
      to: [params.to],
      subject: params.subject,
    };
    this.assignIfDefined(body, 'htmlContent', params.html);
    this.assignIfDefined(body, 'templateId', params.templateId);
    this.assignIfDefined(body, 'params', params.params);
    return body;
  }

  private assignIfDefined<T, K extends keyof T>(
    target: T,
    key: K,
    value: T[K] | undefined,
  ): void {
    // Stryker disable next-line ConditionalExpression: une clé à undefined disparaît de toute façon à la sérialisation JSON
    if (value !== undefined) target[key] = value;
  }

  /** Best-effort : l'API Brevo répond en JSON, mais on tolère un body texte
   * (ou absent) sur les erreurs hors du contrat habituel (proxy, 5xx bruts). */
  private async readErrorBody(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      return await response.text().catch(() => '<no body>');
    }
  }
}
