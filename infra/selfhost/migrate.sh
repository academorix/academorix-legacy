#!/bin/sh
# Applies every Encore database's migrations before the app starts (ACA-3137, Plan B self-hosted staging).
#
# Runs inside the academorix-migrate:<sha> image (postgres client + the sha's migration files + the
# migrations.tsv plan from gen-infra-config.mjs). Encore's self-hosted image runs no migrations itself.
#
#   PGHOST / PGPORT        the Postgres server (PGSSLMODE as libpq reads it; RDS forces TLS)
#   DB_ADMIN_USER          the server's admin login, REQUIRED, never assumed: on staging compose the
#                          postgres image's POSTGRES_USER (.env), on production-selfhost the `username`
#                          of the RDS master secret academorix/selfhost/production/rds-master
#                          (academorix_admin; RUNBOOK-PROD.md §4 step 4). It creates the app role, the
#                          databases and the extensions, and keeps the ledger. Never used by the app.
#   DB_ADMIN_PASSWORD      that login's password (the master secret's `password`)
#   DB_APP_USER            the app's role (default academorix_app): NOSUPERUSER NOBYPASSRLS, so RLS
#                          ENABLE + FORCE binds it. It owns each database and runs the migrations, so every
#                          object is the app's, as on Encore Cloud.
#   DB_APP_PASSWORD        that role's password
#   MIGRATE_PLAN           the plan (default /migrations/migrations.tsv): "<db>\t<number>\t<path>" lines
#   MIGRATE_ROOT           where the plan's paths start (default /migrations/services)
#   MIGRATE_BASELINE=1     adopt a database that already has a version but no ledger (see below). Never on
#                          a fresh stack.
#   MIGRATE_ENV_NAME_FILE  the image's environment name (default /migrations/env-name, baked in by
#                          build-image.sh from gen-infra-config.mjs --env-name)
#   ACADEMORIX_SELFHOST, ACADEMORIX_SELFHOST_ENV_NAME
#                          optional; a caller that passes them must pass exactly 1 and the image's own name
#
# The self-host marker and the exact environment name (ACA-3982 wave r4, CTO 3 Dec): the runner SETS
# ACADEMORIX_SELFHOST=1 and ACADEMORIX_SELFHOST_ENV_NAME itself, for itself and everything it runs, from
# the name baked into this image (the same --env-name the backend image's infra config carries as
# env_name), so a one-off run never depends on someone remembering them. Only exactly
# production-selfhost or staging-selfhost runs; a missing, empty or lookalike name refuses before any
# connection, as does a passed marker that is not exactly 1 or a passed name that is not the image's
# (the wrong image on the wrong stack). The backend checks the same variable the same way: its
# environment name is the one baked into its own image, and its boot check refuses when
# ACADEMORIX_SELFHOST_ENV_NAME is set to another (services/platform/service-kit/selfhost-boot.ts).
#
# Same bookkeeping as Encore / golang-migrate: each database has schema_migrations(version, dirty), and a
# migration runs when its number is above that version, in number order, each in ONE transaction together
# with the version bump (a failed file leaves nothing behind and the run stops).
#
# The migration-order rule (CTO 29 Nov): Encore skips a migration numbered at or below the applied
# version. This runner refuses instead: a ledger (database selfhost_migrations, kept by the superuser)
# records every file applied here; a file numbered at or below a database's version that the ledger
# lacks is "below deployed" and stops the run before anything is applied, naming the files to renumber.
#
# Idempotent: a second run with the same plan applies nothing. Safe to re-run after a failure.
set -eu

PLAN=${MIGRATE_PLAN:-/migrations/migrations.tsv}
ROOT=${MIGRATE_ROOT:-/migrations/services}
APP_USER=${DB_APP_USER:-academorix_app}
LEDGER_DB=selfhost_migrations

ENV_NAME_FILE=${MIGRATE_ENV_NAME_FILE:-/migrations/env-name}
[ -s "$ENV_NAME_FILE" ] || { echo "migrate: REFUSED: no environment name at $ENV_NAME_FILE (build the image with build-image.sh)" >&2; exit 2; }
IMAGE_ENV_NAME=$(cat "$ENV_NAME_FILE")
case "$IMAGE_ENV_NAME" in
  production-selfhost | staging-selfhost) ;;
  *) echo "migrate: REFUSED: the image's environment name is not exactly production-selfhost or staging-selfhost" >&2; exit 2 ;;
esac
if [ -n "${ACADEMORIX_SELFHOST+set}" ] && [ "$ACADEMORIX_SELFHOST" != "1" ]; then
  echo "migrate: REFUSED: ACADEMORIX_SELFHOST is set but not exactly 1" >&2
  exit 2
fi
if [ -n "${ACADEMORIX_SELFHOST_ENV_NAME+set}" ] && [ "$ACADEMORIX_SELFHOST_ENV_NAME" != "$IMAGE_ENV_NAME" ]; then
  echo "migrate: REFUSED: ACADEMORIX_SELFHOST_ENV_NAME is not this image's environment ($IMAGE_ENV_NAME)" >&2
  exit 2
fi
ACADEMORIX_SELFHOST=1
ACADEMORIX_SELFHOST_ENV_NAME=$IMAGE_ENV_NAME
export ACADEMORIX_SELFHOST ACADEMORIX_SELFHOST_ENV_NAME

: "${PGHOST:?}" "${DB_APP_PASSWORD:?}"
ADMIN_USER=${DB_ADMIN_USER:-}
[ -n "$ADMIN_USER" ] || { echo "migrate: DB_ADMIN_USER is required (the admin login: compose POSTGRES_USER, or the RDS master secret's username)" >&2; exit 2; }
[ -n "${DB_ADMIN_PASSWORD:-}" ] || { echo "migrate: DB_ADMIN_PASSWORD is required" >&2; exit 2; }
export PGPORT="${PGPORT:-5432}"
# Notices ("already exists, skipping") and query results of the migrations stay out of the log.
export PGOPTIONS="${PGOPTIONS:--c client_min_messages=warning}"

case "$APP_USER" in *[!a-z0-9_]* | "") echo "migrate: DB_APP_USER must be [a-z0-9_]+" >&2; exit 2 ;; esac
case "$ADMIN_USER" in *[!a-z0-9_]*) echo "migrate: DB_ADMIN_USER must be [a-z0-9_]+" >&2; exit 2 ;; esac
[ "$ADMIN_USER" = "$APP_USER" ] && { echo "migrate: DB_ADMIN_USER must not be the app role $APP_USER" >&2; exit 2; }
[ -s "$PLAN" ] || { echo "migrate: no plan at $PLAN" >&2; exit 2; }

# Admin and app connections; passwords travel in the environment only, never on a command line.
su_psql() { PGPASSWORD="$DB_ADMIN_PASSWORD" psql -X -q -v ON_ERROR_STOP=1 -U "$ADMIN_USER" "$@"; }
app_psql() { PGPASSWORD="$DB_APP_PASSWORD" psql -X -q -v ON_ERROR_STOP=1 -U "$APP_USER" "$@"; }

i=0
until su_psql -d postgres -tAc "select 1" >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -ge 60 ] && { echo "migrate: Postgres at $PGHOST:$PGPORT not ready after 60 s" >&2; exit 1; }
  sleep 1
done

echo "migrate: $ACADEMORIX_SELFHOST_ENV_NAME (ACADEMORIX_SELFHOST=1), admin $ADMIN_USER, role $APP_USER, ledger $LEDGER_DB"
# The password is read by psql from its own environment (\getenv), so it never reaches argv or a log.
# An admin that is not a real superuser (RDS: academorix_admin is rds_superuser, not SUPERUSER) may not
# name SUPERUSER / BYPASSRLS in ALTER ROLE at all (PostgreSQL 16+), and may hand databases and the public
# schema to the app role only as a member of it (SET). So: those attributes are set at CREATE (allowed:
# both off) and re-asserted only by a real superuser; a non-superuser admin grants itself membership.
# The check after it refuses an app role that could skip RLS, whoever the admin is.
su_psql -d postgres <<SQL
\getenv app_pw DB_APP_PASSWORD
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE', '$APP_USER')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$APP_USER') \gexec
ALTER ROLE "$APP_USER" WITH LOGIN PASSWORD :'app_pw';
SELECT format('ALTER ROLE %I NOSUPERUSER NOBYPASSRLS', '$APP_USER')
WHERE (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) \gexec
SELECT format('GRANT %I TO %I WITH INHERIT TRUE, SET TRUE', '$APP_USER', current_user)
WHERE NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) \gexec
SELECT 'CREATE DATABASE $LEDGER_DB' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '$LEDGER_DB') \gexec
SQL
if [ "$(su_psql -d postgres -tAc "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = '$APP_USER'")" != "f" ]; then
  echo "migrate: REFUSED: role $APP_USER is SUPERUSER or BYPASSRLS (RLS would not bind it); fix the role by hand" >&2
  exit 1
fi
su_psql -d "$LEDGER_DB" -c "CREATE TABLE IF NOT EXISTS applied (
  db text NOT NULL, version bigint NOT NULL, file text NOT NULL,
  state text NOT NULL CHECK (state IN ('applying', 'applied', 'baseline')),
  at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (db, version))"

DBS=$(cut -f1 "$PLAN" | sort -u)

# 1. Databases, owner, extensions (the extensions the migrations use need a superuser on a fresh server).
for db in $DBS; do
  case "$db" in *[!a-z0-9_]*) echo "migrate: bad database name $db" >&2; exit 2 ;; esac
  su_psql -d postgres <<SQL
SELECT 'CREATE DATABASE "$db" OWNER "$APP_USER"' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '$db') \gexec
ALTER DATABASE "$db" OWNER TO "$APP_USER";
SQL
  su_psql -d "$db" <<SQL
CREATE EXTENSION IF NOT EXISTS ltree;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gin;
CREATE EXTENSION IF NOT EXISTS vector;
ALTER SCHEMA public OWNER TO "$APP_USER";
SQL
  app_psql -d "$db" -c "CREATE TABLE IF NOT EXISTS schema_migrations (version bigint NOT NULL PRIMARY KEY, dirty boolean NOT NULL)"
done

version_of() { app_psql -d "$1" -tAc "SELECT coalesce(max(version), 0) FROM schema_migrations"; }
dirty_of() { app_psql -d "$1" -tAc "SELECT coalesce(bool_or(dirty), false) FROM schema_migrations"; }
ledger() { su_psql -d "$LEDGER_DB" -tAc "$1"; }

# 2. Settle interrupted runs, then the order check over the whole plan before any file runs.
BAD=""
for db in $DBS; do
  [ "$(dirty_of "$db")" = "t" ] && { echo "migrate: $db is dirty; repair it by hand (RUNBOOK.md \"Dirty database\")" >&2; exit 1; }
  v=$(version_of "$db")
  ledger "UPDATE applied SET state = 'applied' WHERE db = '$db' AND state = 'applying' AND version <= $v" >/dev/null
  ledger "DELETE FROM applied WHERE db = '$db' AND state = 'applying' AND version > $v" >/dev/null
  known=$(ledger "SELECT count(*) FROM applied WHERE db = '$db'")
  if [ "$v" -gt 0 ] && [ "$known" -eq 0 ]; then
    if [ "${MIGRATE_BASELINE:-0}" = "1" ]; then
      echo "migrate: $db: baseline at version $v (MIGRATE_BASELINE=1)"
      awk -F'\t' -v d="$db" -v v="$v" '$1 == d && $2 <= v { print $2 "\t" $3 }' "$PLAN" | while IFS="$(printf '\t')" read -r n f; do
        ledger "INSERT INTO applied (db, version, file, state) VALUES ('$db', $n, '$f', 'baseline') ON CONFLICT DO NOTHING" >/dev/null
      done
      continue
    fi
    echo "migrate: $db is at version $v but has no ledger rows; set MIGRATE_BASELINE=1 once to adopt it" >&2
    exit 1
  fi
  for n in $(awk -F'\t' -v d="$db" -v v="$v" '$1 == d && $2 <= v { print $2 }' "$PLAN"); do
    have=$(ledger "SELECT count(*) FROM applied WHERE db = '$db' AND version = $n")
    [ "$have" -eq 0 ] && BAD="$BAD $db:$n"
  done
done
if [ -n "$BAD" ]; then
  echo "migrate: REFUSED (migration-order rule): unapplied migrations at or below the applied version:$BAD" >&2
  echo "migrate: renumber them above the database's version (RUNBOOK.md \"Below deployed\"); nothing was applied" >&2
  exit 1
fi

# 3. Apply, database by database, file by file, each file and its version bump in one transaction.
applied=0
for db in $DBS; do
  v=$(version_of "$db")
  for line in $(awk -F'\t' -v d="$db" -v v="$v" '$1 == d && $2 > v { print $2 "|" $3 }' "$PLAN"); do
    n=${line%%|*}
    f=${line#*|}
    [ -f "$ROOT/$f" ] || { echo "migrate: missing file $ROOT/$f" >&2; exit 1; }
    ledger "INSERT INTO applied (db, version, file, state) VALUES ('$db', $n, '$f', 'applying') ON CONFLICT (db, version) DO UPDATE SET state = 'applying', file = EXCLUDED.file" >/dev/null
    echo "migrate: $db $n $(basename "$f")"
    app_psql -d "$db" -1 -f "$ROOT/$f" -c "DELETE FROM schema_migrations" -c "INSERT INTO schema_migrations (version, dirty) VALUES ($n, false)" >/dev/null
    ledger "UPDATE applied SET state = 'applied', at = now() WHERE db = '$db' AND version = $n" >/dev/null
    applied=$((applied + 1))
  done
done
echo "migrate: done, $applied applied, $(echo "$DBS" | wc -w) databases"
