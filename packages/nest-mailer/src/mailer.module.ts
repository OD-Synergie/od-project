import { DynamicModule, Module, Provider } from '@nestjs/common';
import { MAILER_PORT, MailerPort } from './mailer.port';
import { BrevoMailer, BrevoMailerOptions } from './adapters/brevo.mailer';
import { InMemoryMailer } from './adapters/in-memory.mailer';

export type MailerModuleOptions =
  | {
      adapter: 'brevo';
      apiKey: string;
      fromEmail: string;
      fromName: string;
      baseUrl?: string;
      fetchImpl?: typeof fetch;
    }
  | {
      adapter: 'in-memory';
    }
  | {
      adapter: 'custom';
      instance: MailerPort;
    };

/**
 * Module dynamique pour câbler un `MailerPort` dans une app Nest.
 *
 * Trois adapters supportés :
 * - `'brevo'`  : POST direct vers l'API HTTP Brevo (production / staging).
 * - `'in-memory'` : collecte en mémoire pour la test suite (Vitest, Playwright).
 * - `'custom'` : injection d'une instance custom (tests fins, fakes spécifiques).
 *
 * Le module est `global: true` — toutes les features de l'app peuvent injecter
 * `@Inject(MAILER_PORT)` sans réimporter le module.
 *
 * Usage :
 * ```ts
 * MailerModule.forRoot({
 *   adapter: 'brevo',
 *   apiKey: process.env.BREVO_API_KEY!,
 *   fromEmail: process.env.BREVO_FROM_EMAIL!,
 *   fromName: process.env.BREVO_FROM_NAME!,
 * })
 * ```
 */
@Module({})
export class MailerModule {
  static forRoot(options: MailerModuleOptions): DynamicModule {
    const provider: Provider = {
      provide: MAILER_PORT,
      useValue: MailerModule.buildAdapter(options),
    };

    return {
      module: MailerModule,
      providers: [provider],
      exports: [provider],
      global: true,
    };
  }

  private static buildAdapter(options: MailerModuleOptions): MailerPort {
    switch (options.adapter) {
      case 'brevo':
        return new BrevoMailer(MailerModule.buildBrevoOptions(options));
      case 'in-memory':
        return new InMemoryMailer();
      case 'custom':
        return options.instance;
    }
  }

  private static buildBrevoOptions(
    options: Extract<MailerModuleOptions, { adapter: 'brevo' }>,
  ): BrevoMailerOptions {
    const brevoOptions: BrevoMailerOptions = {
      apiKey: options.apiKey,
      fromEmail: options.fromEmail,
      fromName: options.fromName,
    };
    if (options.baseUrl !== undefined) brevoOptions.baseUrl = options.baseUrl;
    if (options.fetchImpl !== undefined) {
      brevoOptions.fetchImpl = options.fetchImpl;
    }
    return brevoOptions;
  }
}
