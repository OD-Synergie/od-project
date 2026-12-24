-- Crée (ou complète) le rôle Postgres restreint `app_runtime` : DML uniquement
-- (SELECT/INSERT/UPDATE/DELETE), distinct du rôle de migration (DDL complet)
-- utilisé par `prisma migrate deploy`. web-back et mobile-back se connectent
-- avec ce rôle (docker-compose.prod.yml le leur passe dans DATABASE_URL) : une
-- exécution de code à distance dans une app ne donne ni DROP, ni ALTER, ni
-- TRUNCATE, ni création de fonction ou de déclencheur. Cf. docs/DEPLOYMENT.md §6.
--
-- Un seul rôle pour les deux backs : ils ont besoin du même accès aux mêmes
-- tables, des droits séparés n'apporteraient presque rien.
--
-- À exécuter APRÈS les migrations (les droits portent sur les tables
-- existantes), connecté avec le rôle de migration. Aucune valeur à éditer dans
-- ce fichier : tout passe en variables psql, le mot de passe n'est jamais écrit
-- dans un fichier.
--
--   read -rs RUNTIME_DB_PASSWORD     # saisi sans écho, absent de l'historique
--   psql "$DATABASE_URL" \
--     -v runtime_password="$RUNTIME_DB_PASSWORD" \
--     -v migration_role=<rôle de DATABASE_URL> \
--     -f scripts/db-create-runtime-role.sql
--
-- Rejouable : le rôle n'est créé que s'il n'existe pas (le mot de passe d'un
-- rôle existant n'est pas modifié), les GRANT/REVOKE sont idempotents.

\set ON_ERROR_STOP on

-- 1. Création du rôle, s'il n'existe pas encore.
SELECT format('CREATE ROLE app_runtime WITH LOGIN PASSWORD %L', :'runtime_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime')
\gexec

-- 2. Connexion à la base courante et accès au schéma.
SELECT format('GRANT CONNECT ON DATABASE %I TO app_runtime', current_database())
\gexec
GRANT USAGE ON SCHEMA public TO app_runtime;

-- 3. DML sur les tables existantes. Pas de GRANT sur les séquences : le schéma
-- n'utilise aucun `autoincrement()` (identifiants en UUID partout).
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;

-- 4. Aucun droit sur l'historique des migrations : l'app n'a pas à le lire, et
-- un attaquant ne doit pas pouvoir le falsifier pour masquer une modification.
REVOKE ALL ON TABLE public."_prisma_migrations" FROM app_runtime;

-- 5. Les tables créées par les FUTURES migrations héritent du même accès DML,
-- sans rejouer ce script. Le rôle visé est celui qui exécute réellement
-- `prisma migrate deploy` (celui de DATABASE_URL).
ALTER DEFAULT PRIVILEGES FOR ROLE :"migration_role" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;
