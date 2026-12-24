# @od-project/shared

> 🇬🇧 [English version below](#english-version)

Schémas Zod, types inférés et enums partagés entre **tous** les consommateurs
du monorepo : `apps/web-back`, `apps/web-front`, `apps/mobile-back`,
`apps/mobile-front`, `playwright/`, `mobile-front-e2e/`. Source unique de
vérité pour la validation — chaque backend enveloppe ces schémas en DTO via
`createZodDto()` (nestjs-zod), chaque front les consomme directement avec
React Hook Form (`@hookform/resolvers`).

## Contenu

```
src/
├── enums/
│   ├── role.ts        # Role (USER | ADMIN)
│   └── gender.ts       # Gender (MALE | FEMALE)
└── schemas/
    ├── password.schema.ts   # passwordSchema, PASSWORD_MIN_LENGTH, PASSWORD_POLICY_MESSAGE
    ├── auth.schema.ts        # login/signup/verify-email/forgot-password/reset-password/login-with-code/resend-*
    ├── admin.schema.ts       # createAdminSchema
    └── user.schema.ts        # updateRgpdConsentSchema
```

Chaque schéma exporte aussi son type inféré (`z.infer<typeof schema>`), ex.
`LoginInput`, `SignupInput`, `ResetPasswordInput`.

### Politique mot de passe

`passwordSchema` : **12 caractères minimum** + majuscule + minuscule +
chiffre + caractère spécial — **identique** web et mobile (les deux backs et
le front mobile consomment ce même schéma, cf. `PASSWORD_POLICY_MESSAGE`
pour le message d'erreur affiché).

### Formats à ancres strictes

`verifyEmailSchema`/`resetPasswordSchema` (token 64 hex chars) et
`loginWithCodeSchema` (code 6 chiffres) utilisent des regex ancrées
`^...$` — testées explicitement (préfixe/suffixe parasite rejeté), pas
seulement la longueur/le charset. Voir `src/schemas/auth.schema.spec.ts`.

## Usage

```ts
import { loginSchema, type LoginInput, Role } from '@od-project/shared';

const dto = createZodDto(loginSchema); // côté NestJS (nestjs-zod)
```

```ts
import { signupSchema } from '@od-project/shared';
import { zodResolver } from '@hookform/resolvers/zod';

useForm({ resolver: zodResolver(signupSchema) }); // côté front (React Hook Form)
```

Build **dual CJS/ESM** (`dist/cjs` + `dist/esm`, `exports` map avec
conditions `import`/`require`) — consommable indifféremment par NestJS (CJS)
et Next.js/Metro (ESM).

## Développement

```bash
pnpm build            # rm -rf dist && build:cjs && build:esm && build:pkg-types
pnpm dev               # tsc -p tsconfig.esm.json --watch
pnpm check              # tsc --noEmit
pnpm lint
```

## Tests

```bash
pnpm test              # Vitest
pnpm test:coverage
pnpm test:mutation      # Stryker — cf. stryker.config.mjs
```

Les survivants restants après mutation testing sont exclusivement le
**texte** des messages d'erreur Zod (StringLiteral du 2e argument des
validateurs) — muter une chaîne de message ne change pas le comportement de
validation (succès/échec identique), tester chaque message français serait
fragile et sans valeur comportementale.

## Décision d'architecture

Pas de `packages/api-contracts` séparé : la duplication résiduelle entre ce
package et les DTOs backend (`createZodDto(schema)`, quelques lignes de
wrapper par back) est triviale. `packages/shared` reste la source unique des
schémas/types ; extraire un package dédié pour ce boilerplate irait à
l'encontre du principe "extraction seulement quand ça fait réellement mal".

---

# English version

## @od-project/shared

Zod schemas, inferred types and enums shared between **all** consumers of the monorepo: `apps/web-back`, `apps/web-front`, `apps/mobile-back`, `apps/mobile-front`, `playwright/`, `mobile-front-e2e/`. Single source of truth for validation — each backend wraps these schemas into DTOs via `createZodDto()` (nestjs-zod), each front consumes them directly with React Hook Form (`@hookform/resolvers`).

### Contents

```
src/
├── enums/
│   ├── role.ts        # Role (USER | ADMIN)
│   └── gender.ts       # Gender (MALE | FEMALE)
└── schemas/
    ├── password.schema.ts   # passwordSchema, PASSWORD_MIN_LENGTH, PASSWORD_POLICY_MESSAGE
    ├── auth.schema.ts        # login/signup/verify-email/forgot-password/reset-password/login-with-code/resend-*
    ├── admin.schema.ts       # createAdminSchema
    └── user.schema.ts        # updateRgpdConsentSchema
```

Each schema also exports its inferred type (`z.infer<typeof schema>`), e.g. `LoginInput`, `SignupInput`, `ResetPasswordInput`.

#### Password policy

`passwordSchema`: **12 characters minimum** + uppercase + lowercase + digit + special character — **identical** on web and mobile (both backs and the mobile front consume this same schema; see `PASSWORD_POLICY_MESSAGE` for the displayed error message).

#### Strictly anchored formats

`verifyEmailSchema`/`resetPasswordSchema` (64-hex-char token) and `loginWithCodeSchema` (6-digit code) use anchored `^...$` regexes — explicitly tested (stray prefix/suffix rejected), not just the length/charset. See `src/schemas/auth.schema.spec.ts`.

### Usage

```ts
import { loginSchema, type LoginInput, Role } from '@od-project/shared';

const dto = createZodDto(loginSchema); // NestJS side (nestjs-zod)
```

```ts
import { signupSchema } from '@od-project/shared';
import { zodResolver } from '@hookform/resolvers/zod';

useForm({ resolver: zodResolver(signupSchema) }); // front side (React Hook Form)
```

**Dual CJS/ESM** build (`dist/cjs` + `dist/esm`, `exports` map with `import`/`require` conditions) — usable by NestJS (CJS) and Next.js/Metro (ESM) alike.

### Development

```bash
pnpm build            # rm -rf dist && build:cjs && build:esm && build:pkg-types
pnpm dev               # tsc -p tsconfig.esm.json --watch
pnpm check              # tsc --noEmit
pnpm lint
```

### Tests

```bash
pnpm test              # Vitest
pnpm test:coverage
pnpm test:mutation      # Stryker — see stryker.config.mjs
```

The survivors remaining after mutation testing are exclusively the **text** of Zod error messages (StringLiteral of the validators' 2nd argument) — mutating a message string does not change validation behavior (identical success/failure); testing each French message would be fragile and without behavioral value.

### Architecture decision

No separate `packages/api-contracts`: the residual duplication between this package and the backend DTOs (`createZodDto(schema)`, a few wrapper lines per back) is trivial. `packages/shared` remains the single source of schemas/types; extracting a dedicated package for this boilerplate would go against the "extract only when it really hurts" principle.
