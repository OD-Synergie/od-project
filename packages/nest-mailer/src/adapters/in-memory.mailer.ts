import { Injectable } from '@nestjs/common';
import { MailerPort, MailerSendParams, MailerSendResult } from '../mailer.port';

/**
 * Implémentation in-memory du `MailerPort` pour la test suite principale.
 *
 * Collecte chaque envoi dans `sent`, expose un getter `lastSent` et un `reset()`
 * pour les hooks `beforeEach`. Aucun appel réseau, déterministe.
 *
 * Usage typique :
 * ```ts
 * MailerModule.forRoot({ adapter: 'in-memory' })
 * // ...
 * const mailer = app.get<MailerPort>(MAILER_PORT) as InMemoryMailer
 * expect(mailer.sent).toHaveLength(1)
 * ```
 */
@Injectable()
export class InMemoryMailer implements MailerPort {
  private readonly _sent: MailerSendParams[] = [];
  private counter = 0;

  async send(params: MailerSendParams): Promise<MailerSendResult> {
    this._sent.push(params);
    this.counter += 1;
    return { messageId: `inmem-${Date.now()}-${this.counter}` };
  }

  /** Lecture seule des envois — pas de mutation externe. */
  get sent(): readonly MailerSendParams[] {
    return this._sent;
  }

  get lastSent(): MailerSendParams | undefined {
    return this._sent[this._sent.length - 1];
  }

  /** À appeler dans `beforeEach` pour isoler les tests. */
  reset(): void {
    this._sent.length = 0;
    this.counter = 0;
  }
}
