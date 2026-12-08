#!/bin/sh
# Creates one database and one owner role per service.
# Runs only on the first start of the Postgres container (empty data volume).
set -eu

create_db() {
  db="$1"
  user="$2"
  password="$3"
  echo "Creating database '$db' owned by '$user'"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<-EOSQL
    CREATE ROLE "$user" LOGIN PASSWORD '$password';
    CREATE DATABASE "$db" OWNER "$user";
EOSQL
}

create_db case_db         case_user         "$CASE_DB_PASSWORD"
create_db document_db     document_user     "$DOCUMENT_DB_PASSWORD"
create_db notification_db notification_user "$NOTIFICATION_DB_PASSWORD"
create_db keycloak        keycloak_user     "$KEYCLOAK_DB_PASSWORD"
