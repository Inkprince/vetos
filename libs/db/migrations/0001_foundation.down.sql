-- Roles are cluster-wide and may be shared with other databases, so they are left in place.
DROP SCHEMA app CASCADE;
REVOKE USAGE ON SCHEMA public FROM vetos_app, vetos_privileged;
DROP EXTENSION IF EXISTS pg_trgm;
DROP EXTENSION IF EXISTS btree_gist;
DROP EXTENSION IF EXISTS pgcrypto;
