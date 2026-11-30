CREATE TABLE organisations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL,
  settings          jsonb NOT NULL DEFAULT '{}',
  subscription_tier text NOT NULL DEFAULT 'standard'
                    CHECK (subscription_tier IN ('standard', 'professional', 'enterprise')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tenants (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organisations (id) ON DELETE RESTRICT,
  name          text NOT NULL,
  slug          text NOT NULL UNIQUE,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  branding      jsonb NOT NULL DEFAULT '{}',
  timezone      text NOT NULL DEFAULT 'Australia/Sydney',
  phone         text,
  address       text,
  tenant_config jsonb NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tenants_org_idx ON tenants (org_id, name);

SELECT app.track_updates('organisations');
SELECT app.track_updates('tenants');
SELECT app.enable_privileged_rls('organisations');
SELECT app.enable_privileged_rls('tenants');

-- A clinic reads its own row and its parent organisation, and edits only itself. Suspending a clinic
-- and moving it between organisations stay privileged, so those columns are not granted.
CREATE POLICY tenant_self ON tenants TO vetos_app
  USING (id = app.tenant_id()) WITH CHECK (id = app.tenant_id());
CREATE POLICY own_organisation ON organisations FOR SELECT TO vetos_app
  USING (id = (SELECT t.org_id FROM tenants t WHERE t.id = app.tenant_id()));
GRANT SELECT ON organisations, tenants TO vetos_app;
GRANT UPDATE (name, branding, timezone, phone, address, tenant_config) ON tenants TO vetos_app;
