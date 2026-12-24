import { DynamicModule, Module, Provider, Type } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import {
  createEncryption,
  type EncryptionOptions,
} from '@od-project/encryption';
import {
  OUTBOX_PAYLOAD_CODEC,
  createOutboxPayloadCodec,
  OutboxPayloadCodec,
} from './outbox-payload.codec';
import { OutboxService } from './outbox.service';
import { OutboxProcessor } from './outbox.processor';
import {
  OUTBOX_HANDLERS,
  OUTBOX_PRISMA_CLIENT,
  OutboxHandler,
} from './outbox.types';

export interface OutboxModuleOptions {
  /**
   * Classe du PrismaService du consumer (typiquement `PrismaService` qui
   * étend `PrismaClient`). Le module l'injecte via `useExisting` pour
   * partager la même connexion que le reste de l'app.
   */
  prismaProvider: Type<unknown>;
  /**
   * Liste des handlers à enregistrer. Chaque handler doit être une classe
   * `@Injectable()` implémentant `OutboxHandler`. Le module les ajoute aux
   * providers et agrège leurs instances dans le token `OUTBOX_HANDLERS`.
   *
   * Les handlers peuvent injecter n'importe quel service global (ex: `MailerPort`
   * via `@od-project/nest-mailer` qui est `global: true`).
   */
  handlers?: Array<Type<OutboxHandler>>;
  /**
   * `imports` additionnels rendus disponibles aux handlers. Utile si un
   * handler dépend d'un service exposé par un module non-global.
   */
  imports?: DynamicModule['imports'];
  /**
   * Chiffrement AES-GCM du payload des events (email, token, otp en clair
   * sinon). Même `key`/`enabled` que le chiffrement des données utilisateur.
   * Absent ou `enabled: false` → payload stocké tel quel (dev).
   */
  encryption?: EncryptionOptions;
}

function buildCodec(
  options: OutboxModuleOptions['encryption'],
): OutboxPayloadCodec {
  const resolved = options ?? { key: '', enabled: false };
  return createOutboxPayloadCodec(createEncryption(resolved), resolved.enabled);
}

/**
 * Module dynamique du pattern outbox.
 *
 * Usage côté app :
 * ```ts
 * @Module({
 *   imports: [
 *     OutboxModule.forRoot({
 *       prismaProvider: PrismaService,
 *       handlers: [UserEmailVerificationCodeHandler],
 *     }),
 *   ],
 * })
 * export class AppModule {}
 * ```
 *
 * Le module importe `ScheduleModule.forRoot()` automatiquement — pas besoin
 * de l'ajouter dans l'app. Multiple appels sont sans danger (Nest gère).
 *
 * Le module est `global: true` : `OutboxService` est injectable partout sans
 * réimport.
 */
@Module({})
export class OutboxModule {
  static forRoot(options: OutboxModuleOptions): DynamicModule {
    const handlerClasses = options.handlers ?? [];

    const prismaProvider: Provider = {
      provide: OUTBOX_PRISMA_CLIENT,
      useExisting: options.prismaProvider,
    };

    const handlersAggregateProvider: Provider = {
      provide: OUTBOX_HANDLERS,
      useFactory: (...handlers: OutboxHandler[]) => handlers,
      inject: handlerClasses,
    };

    const codecProvider: Provider = {
      provide: OUTBOX_PAYLOAD_CODEC,
      useValue: buildCodec(options.encryption),
    };

    return {
      module: OutboxModule,
      imports: [ScheduleModule.forRoot(), ...(options.imports ?? [])],
      providers: [
        OutboxService,
        OutboxProcessor,
        prismaProvider,
        codecProvider,
        handlersAggregateProvider,
        ...handlerClasses,
      ],
      exports: [OutboxService],
      global: true,
    };
  }
}
