# Tests d'envoi réel via Brevo

> 🇬🇧 [English version below](#english-version)

Suite **manuelle** qui hit le vrai endpoint `api.brevo.com/v3/smtp/email` et envoie de vrais mails à une adresse de test. Sert à valider :

- Que la clé API Brevo est valide
- Que le sender (`BREVO_FROM_EMAIL_TEST`) est bien vérifié côté Brevo
- Que le payload envoyé par `BrevoMailer` est accepté par l'API
- Que le mail arrive réellement dans une inbox (vérification manuelle)

> 🛑 **Cette suite n'est PAS dans `pnpm test` ni en CI.** Elle se lance à la main, à la demande.

## Configuration

Créer `tests-integration/integration-mailer/.env.local` (gitignored) :

```env
BREVO_API_KEY_TEST=xkeysib-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
BREVO_FROM_EMAIL_TEST=noreply@example.com
BREVO_FROM_NAME_TEST=My App
MAIL_TEST_RECIPIENT=mon-mail-perso@example.com
```

- **`BREVO_API_KEY_TEST`** : clé API Brevo (compte de staging recommandé, sinon prod).
- **`BREVO_FROM_EMAIL_TEST`** : adresse expéditrice. Doit être **vérifiée** dans le dashboard Brevo (`Senders, Domains & Dedicated IPs > Senders`) sinon `401 unauthorized`.
- **`BREVO_FROM_NAME_TEST`** : libre.
- **`MAIL_TEST_RECIPIENT`** : adresse où arrivent les mails de test. Une boîte perso à toi.

Si une variable manque, la suite **skip automatiquement** au lancement (avec un message d'avertissement).

## Lancer

Depuis la racine du repo :

```bash
# Tous les cas
pnpm test:mailer:real

# Un cas précis (filtre Vitest sur le nom du test)
pnpm test:mailer:real -- -t "verify-email"
pnpm test:mailer:real -- -t "minimal"
```

À chaque test exécuté, le messageId Brevo s'affiche dans les logs. Va vérifier la réception dans la boîte `MAIL_TEST_RECIPIENT` (la livraison prend généralement 5-30 secondes).

## Ajouter un cas

Créer un fichier `<scénario>.spec.ts` dans ce dossier, importer `BrevoMailer` depuis `@od-project/nest-mailer`, instancier avec les env vars, appeler `mailer.send({...})`. Voir [`verify-email.spec.ts`](./verify-email.spec.ts) comme exemple.

## Pièges connus

- **401 `unauthorized`** : sender non vérifié dans Brevo, ou clé API expirée/révoquée.
- **400 `Invalid email parameter`** : le `MAIL_TEST_RECIPIENT` est mal formé ou le `BREVO_FROM_EMAIL_TEST` n'est pas vérifié.
- **Mail bloqué côté provider du destinataire** : certains providers (Gmail, Proton) marquent en spam les mails de domaine non DKIM-signé. Vérifie le dossier spam si tu ne reçois rien dans la boîte principale.
- **Quota Brevo dépassé** : le free tier Brevo limite à 300 mails/jour. Le test envoie 2 mails par run, donc largement suffisant.

---

# English version

## Real sending tests via Brevo

**Manual** suite that hits the real `api.brevo.com/v3/smtp/email` endpoint and sends real emails to a test address. It is used to validate:

- That the Brevo API key is valid
- That the sender (`BREVO_FROM_EMAIL_TEST`) is verified on the Brevo side
- That the payload sent by `BrevoMailer` is accepted by the API
- That the email actually lands in an inbox (manual check)

> 🛑 **This suite is NOT part of `pnpm test` nor of CI.** It is run by hand, on demand.

### Configuration

Create `tests-integration/integration-mailer/.env.local` (gitignored):

```env
BREVO_API_KEY_TEST=xkeysib-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
BREVO_FROM_EMAIL_TEST=noreply@example.com
BREVO_FROM_NAME_TEST=My App
MAIL_TEST_RECIPIENT=my-personal-mail@example.com
```

- **`BREVO_API_KEY_TEST`**: Brevo API key (a staging account is recommended, otherwise production).
- **`BREVO_FROM_EMAIL_TEST`**: sender address. Must be **verified** in the Brevo dashboard (`Senders, Domains & Dedicated IPs > Senders`), otherwise `401 unauthorized`.
- **`BREVO_FROM_NAME_TEST`**: free text.
- **`MAIL_TEST_RECIPIENT`**: address where the test emails arrive. A personal mailbox of yours.

If a variable is missing, the suite **skips automatically** at startup (with a warning message).

### Run

From the repository root:

```bash
# All cases
pnpm test:mailer:real

# A specific case (Vitest filter on the test name)
pnpm test:mailer:real -- -t "verify-email"
pnpm test:mailer:real -- -t "minimal"
```

For each executed test, the Brevo messageId is displayed in the logs. Check reception in the `MAIL_TEST_RECIPIENT` mailbox (delivery usually takes 5-30 seconds).

### Add a case

Create a `<scenario>.spec.ts` file in this folder, import `BrevoMailer` from `@od-project/nest-mailer`, instantiate it with the env vars, call `mailer.send({...})`. See [`verify-email.spec.ts`](./verify-email.spec.ts) as an example.

### Known pitfalls

- **401 `unauthorized`**: sender not verified in Brevo, or API key expired/revoked.
- **400 `Invalid email parameter`**: `MAIL_TEST_RECIPIENT` is malformed or `BREVO_FROM_EMAIL_TEST` is not verified.
- **Email blocked by the recipient's provider**: some providers (Gmail, Proton) flag emails from a non-DKIM-signed domain as spam. Check the spam folder if you receive nothing in the main inbox.
- **Brevo quota exceeded**: the Brevo free tier is limited to 300 emails/day. The test sends 2 emails per run, so it is plenty.
