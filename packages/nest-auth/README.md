# @od-project/nest-auth

> 🇬🇧 [English version below](#english-version)

Parcours d'authentification communs à `web-back` et `mobile-back`. Les controllers, les
DTO et le transport des jetons (cookies ou corps) restent dans chaque app.

## Usage

```ts
@Injectable()
export class AuthService extends AuthCoreService {
  protected async sendPasswordReset(recipient: MailRecipient) {
    await this.passwordReset.requestReset(recipient); // lien ; `requestCode` pour un code
  }
}

@Module({
  imports: [AuthCoreModule.forRoot({ prismaProvider: PrismaService })],
  providers: [AuthService, AuthGuard],
  exports: [AuthCoreModule, AuthGuard],
})
export class AuthModule {}
```

`AuthCoreModule` importe et réexporte les modules de vérification d'email, de mot de passe
oublié, de récupération de connexion et de second facteur. Requis en global :
`MailerModule`, `OutboxModule`, `UsersModule`, `AuditModule`.

## API exportée

| Export | Rôle |
|---|---|
| `AuthCoreService` | Inscription, connexion, second facteur, codes, changement de mot de passe, déconnexion |
| `SessionService` | Ouverture, vérification, rafraîchissement et fermeture des sessions |
| `AccountDeletionService` | Règles de suppression d'un compte |
| `PasswordConfirmationService` | Mot de passe de la personne connectée (`INVALID_PASSWORD` en 400) |
| `AccessTokenGuard` | Garde abstraite : l'app fournit `extractToken(req)` |
| `@CurrentUser` | Utilisateur de la requête |
| `tokenLifetimes()` | Durées de vie, communes au JWT, à la base et aux cookies |

## Sessions

- `ACCESS_TOKEN_EXPIRATION` (`15m`) et `REFRESH_TOKEN_EXPIRATION` (`7d`) règlent les durées.
- Le refresh token est à usage unique. Rotaté depuis moins de 30 s
  (`REFRESH_REUSE_GRACE_MS`), il est encore accepté : deux onglets, ou une réponse perdue
  par le réseau. Au-delà, le rejouer ferme toutes les sessions du compte (vol présumé).
- Limite assumée : un mobile qui perd la réponse et ne réessaie qu'après 30 s doit se
  reconnecter.
- Une panne de la base répond 500, jamais 401 : elle ne déconnecte personne.

## Suppression d'un compte

Le mot de passe de la personne qui supprime est exigé. Chacun supprime son compte, sauf
le dernier admin (`LAST_ADMIN`) et le dernier super admin (`LAST_SUPER_ADMIN`). Un admin
au TOTP actif supprime aussi un compte `USER`, jamais celui d'un autre admin
(`ADMIN_ACCOUNT_PROTECTED`).

## Développement

```bash
pnpm build
pnpm check
pnpm lint
pnpm test
pnpm test:mutation      # Stryker
```

---

# English version

## @od-project/nest-auth

Authentication flows shared by `web-back` and `mobile-back`. Controllers, DTOs and the token
transport (cookies or body) stay in each app.

### Usage

```ts
@Injectable()
export class AuthService extends AuthCoreService {
  protected async sendPasswordReset(recipient: MailRecipient) {
    await this.passwordReset.requestReset(recipient); // link; `requestCode` for a code
  }
}

@Module({
  imports: [AuthCoreModule.forRoot({ prismaProvider: PrismaService })],
  providers: [AuthService, AuthGuard],
  exports: [AuthCoreModule, AuthGuard],
})
export class AuthModule {}
```

`AuthCoreModule` imports and re-exports the email verification, forgotten password, login
recovery and second factor modules. Required globally: `MailerModule`, `OutboxModule`,
`UsersModule`, `AuditModule`.

### Exported API

| Export | Purpose |
|---|---|
| `AuthCoreService` | Signup, login, second factor, codes, password change, logout |
| `SessionService` | Opens, verifies, refreshes and closes sessions |
| `AccountDeletionService` | Account deletion rules |
| `PasswordConfirmationService` | Password of the connected person (`INVALID_PASSWORD` as a 400) |
| `AccessTokenGuard` | Abstract guard: the app provides `extractToken(req)` |
| `@CurrentUser` | User of the request |
| `tokenLifetimes()` | Lifetimes, shared by the JWT, the database and the cookies |

### Sessions

- `ACCESS_TOKEN_EXPIRATION` (`15m`) and `REFRESH_TOKEN_EXPIRATION` (`7d`) set the lifetimes.
- A refresh token is single-use. Rotated less than 30 s ago (`REFRESH_REUSE_GRACE_MS`), it
  is still accepted: two tabs, or a response lost by the network. Beyond that, replaying it
  closes every session of the account (presumed theft).
- Accepted limit: a mobile that loses the response and only retries after 30 s must log in
  again.
- A database outage answers 500, never 401: it logs nobody out.

### Account deletion

The password of the person deleting is required. Everyone deletes their own account, except
the last admin (`LAST_ADMIN`) and the last super admin (`LAST_SUPER_ADMIN`). An admin with
an active TOTP also deletes a `USER` account, never another admin's
(`ADMIN_ACCOUNT_PROTECTED`).

### Development

```bash
pnpm build
pnpm check
pnpm lint
pnpm test
pnpm test:mutation      # Stryker
```
