import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { GlobalExceptionFilter } from '@od-project/nest-common';
import { validateEnv } from '@lib/env';
import helmet from 'helmet';
import { json } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';
import { runAdminCli } from './cli';

async function bootstrap() {
  // Valider les variables d'environnement avant tout
  validateEnv();
  // bodyParser: false → on désactive le body-parser par défaut de NestJS (limite 100kb)
  // pour ré-appliquer manuellement avec une limite stricte (10kb).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });

  // Limite de taille des payloads : 10kb.
  // Suffisant pour tous les DTOs actuels (signup ≈ 500 bytes, login < 200 bytes).
  // Si un endpoint upload de fichier est ajouté plus tard, il faudra une route dédiée
  // avec sa propre limite (et idéalement multer pour le multipart).
  // L'API ne reçoit que du JSON : pas de parseur `urlencoded`. Les paramètres
  // de requête gardent le parseur `simple` d'Express 5 : le parseur
  // `extended` passe par `qs`, source de dénis de service, et aucune route ne
  // lit d'objet imbriqué dans l'URL.
  app.use(json({ limit: '10kb' }));

  /**
   * Traefik / reverse proxy
   * Needed for:
   * - X-Forwarded-Proto
   * - secure cookies
   * - correct req.protocol
   */
  // trust proxy = 1 : on ne fait confiance qu'à un seul hop devant nous (Traefik en
  // prod). Empêche un attaquant de spoofer son IP via X-Forwarded-For pour bypasser
  // le rate-limiter (req.ip est calculé en remontant les hops trusted).
  app.set('trust proxy', 1);

  const isProd = process.env.NODE_ENV === 'production';
  // FRONT_URL est garantie par validateEnv() : obligatoire en production, défaut en dev.
  const frontOrigin = process.env.FRONT_URL as string;

  app.enableCors({
    origin: frontOrigin,
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
    // En-tête du jeton CSRF envoyé par le front (`x-csrf-token`, cf. lib/csrf.ts).
    allowedHeaders: ['Content-Type', 'x-csrf-token'],
  });

  // Configuration Helmet
  // En prod, l'API ne sert que du JSON (Swagger gated par !isProd) — CSP minimale stricte.
  // En dev, directives permissives pour Swagger UI ('unsafe-inline' obligatoire).
  // La CSP du front web n'est PAS posée ici ni par Traefik : elle l'est par le middleware Next
  // (apps/web-front/middleware.ts, nonce strict par zone).
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: buildCspDirectives(isProd) as Record<string, string[]>,
      },
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.useGlobalFilters(new GlobalExceptionFilter());

  // Validation globale via Zod (cf. @od-project/shared pour les schémas).
  // Les DTOs sont générés via nestjs-zod `createZodDto` qui s'intègre nativement avec ce pipe.
  app.useGlobalPipes(new ZodValidationPipe());

  // Swagger API Documentation (AVANT setGlobalPrefix)
  setupSwaggerIfNeeded(app, isProd);

  app.setGlobalPrefix('api');

  // Arrêt propre : sans ça, Nest n'écoute pas SIGTERM et, Node étant PID 1 dans le
  // conteneur, `docker stop` attend le délai (10 s) puis tue le processus (137) —
  // OnModuleDestroy (fermeture Prisma), arrêt des tâches planifiées et de l'outbox
  // ne seraient jamais exécutés.
  app.enableShutdownHooks();

  const port = resolvePort();
  await app.listen(port, '0.0.0.0');

  console.log(
    `🚀 API running on https://localhost:${port} (${isProd ? 'prod' : 'dev'})`,
  );
}

function buildCspDirectives(isProd: boolean): Record<string, string[]> {
  if (isProd) {
    return {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
    };
  }
  return {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", "'unsafe-inline'"], // Swagger UI a besoin d'inline scripts
    styleSrc: ["'self'", "'unsafe-inline'"], // Swagger UI a besoin d'inline styles
    imgSrc: ["'self'", 'data:', 'https:'],
    connectSrc: ["'self'"],
    fontSrc: ["'self'", 'data:'],
    objectSrc: ["'none'"],
    frameAncestors: ["'none'"],
    baseUri: ["'self'"],
  };
}

function setupSwaggerIfNeeded(
  app: NestExpressApplication,
  isProd: boolean,
): void {
  if (isProd) return;

  const config = new DocumentBuilder()
    .setTitle('OD Project API (web)')
    .setDescription(
      'API REST web de OD Project — NestJS, organisée en feature modules ; authentification par cookies HttpOnly + CSRF',
    )
    .setVersion('1.0')
    .addCookieAuth('__session', {
      type: 'apiKey',
      in: 'cookie',
      name: '__session',
      description: 'Cookie de session JWT',
    })
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document, {
    customSiteTitle: 'OD Project API Docs',
    customCss: '.swagger-ui .topbar { display: none }',
  });

  console.log('📚 Swagger docs available at /api/docs');
}

function resolvePort(): number {
  return Number(process.env.PORT) || 3000;
}

// `node dist/main.js admin …` : commandes serveur (cf. cli.ts) ; sinon l'API.
if (process.argv[2] === 'admin') {
  void runAdminCli(process.argv.slice(3));
} else {
  void bootstrap();
}
