# Politique de sécurité

> 🇬🇧 [English version below](#english-version)

## Signaler une vulnérabilité

**Ne publiez pas de faille dans une issue publique.**

Utilisez le signalement privé de GitHub : onglet **Security** du dépôt >
**Report a vulnerability**. Le message n'est visible que des mainteneurs.

Merci d'indiquer :
- le composant concerné (web-back, mobile-back, web-front, mobile-front, un
  package `packages/*`, la configuration Docker/Traefik) ;
- les étapes pour reproduire, et l'impact estimé ;
- la version ou le commit testé.

## Versions couvertes

Seule la branche par défaut (`develop`, puis `main` une fois créée) reçoit des
correctifs de sécurité.

## Ce que le projet met déjà en place

Dependabot (mises à jour et alertes), CodeQL, recherche de secrets (gitleaks),
scan Trivy des images Docker et audit `pnpm audit` : cf. la section
« Dépendances et veille sécurité » de [CONTRIBUTING.md](CONTRIBUTING.md).

---

# English version

## Security policy

### Reporting a vulnerability

**Do not publish a vulnerability in a public issue.**

Use GitHub's private reporting: the repository's **Security** tab > **Report a vulnerability**. The message is only visible to the maintainers.

Please include:
- the affected component (web-back, mobile-back, web-front, mobile-front, a `packages/*` package, the Docker/Traefik configuration);
- the steps to reproduce, and the estimated impact;
- the version or commit tested.

### Supported versions

Only the default branch (`develop`, then `main` once created) receives security fixes.

### What the project already puts in place

Dependabot (updates and alerts), CodeQL, secret scanning (gitleaks), Trivy scanning of Docker images and `pnpm audit`: see the "Dependencies and security monitoring" section of [CONTRIBUTING.md](CONTRIBUTING.md).
