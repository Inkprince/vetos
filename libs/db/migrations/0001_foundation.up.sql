-- Extensions, roles, helper schema and the functions every later migration relies on.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- NOLOGIN group roles. Login users (or managed identities) are granted membership per environment.
--   vetos_app         request traffic; every row it sees is filtered by RLS
--   vetos_privileged  group reporting, platform admin and cross-tenant job scans
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vetos_app') THEN
    CREATE ROLE vetos_app NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vetos_privileged') THEN
    CREATE ROLE vetos_privileged NOLOGIN;
  END IF;
END $$;

CREATE SCHEMA app;
GRANT USAGE ON SCHEMA app TO vetos_app, vetos_privileged;
GRANT USAGE ON SCHEMA public TO vetos_app, vetos_privileged;

-- NULL when unset, and no tenant_id equals NULL, so a missing context fails closed.
CREATE FUNCTION app.tenant_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid $$;

CREATE FUNCTION app.set_updated_at() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE FUNCTION app.track_updates(tbl regclass) RETURNS void
  LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format(
    'CREATE TRIGGER set_updated_at BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()',
    tbl);
END $$;

-- Privileged access is an explicit policy rather than BYPASSRLS: managed PostgreSQL does not always
-- allow that attribute, and a policy is visible in the catalogue and in review.
CREATE FUNCTION app.enable_privileged_rls(tbl regclass) RETURNS void
  LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', tbl);
  EXECUTE format(
    'CREATE POLICY privileged_access ON %s TO vetos_privileged USING (true) WITH CHECK (true)', tbl);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO vetos_privileged', tbl);
END $$;

CREATE FUNCTION app.enable_tenant_rls(tbl regclass) RETURNS void
  LANGUAGE plpgsql AS $$
BEGIN
  PERFORM app.enable_privileged_rls(tbl);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s TO vetos_app
       USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id())', tbl);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO vetos_app', tbl);
END $$;
