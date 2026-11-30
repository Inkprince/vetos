CREATE TABLE owners (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  user_id            uuid NOT NULL UNIQUE REFERENCES users (id) ON DELETE RESTRICT,
  phone_enc          text,
  address_enc        text,
  notification_prefs jsonb NOT NULL DEFAULT '{}',
  crm_id             text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz,
  UNIQUE (tenant_id, id)
);
CREATE INDEX owners_tenant_user_idx ON owners (tenant_id, user_id);

CREATE TABLE patients (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  owner_id   uuid NOT NULL,
  name       text NOT NULL,
  species    text NOT NULL CHECK (species IN ('dog', 'cat', 'rabbit', 'bird', 'reptile', 'horse', 'other')),
  breed      text,
  sex        text NOT NULL DEFAULT 'unknown' CHECK (sex IN ('male', 'female', 'unknown')),
  desexed    boolean NOT NULL DEFAULT false,
  dob        date,
  weight_kg  numeric(7, 2) CHECK (weight_kg > 0),
  microchip  text,
  colour     text,
  allergies  text[] NOT NULL DEFAULT '{}',
  photo_key  text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (tenant_id, id),
  -- Composite keys: a row can only reference a parent inside the same clinic, even though
  -- foreign key checks themselves bypass RLS.
  FOREIGN KEY (tenant_id, owner_id) REFERENCES owners (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX patients_tenant_name_idx ON patients (tenant_id, lower(name), id) WHERE deleted_at IS NULL;
CREATE INDEX patients_tenant_owner_idx ON patients (tenant_id, owner_id);
CREATE UNIQUE INDEX patients_tenant_microchip_key ON patients (tenant_id, microchip)
  WHERE microchip IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX patients_name_trgm_idx ON patients USING gin (name gin_trgm_ops);

SELECT app.track_updates('owners');
SELECT app.track_updates('patients');
SELECT app.enable_tenant_rls('owners');
SELECT app.enable_tenant_rls('patients');
-- Patient-facing rows are soft deleted. The application cannot hard delete them at all.
REVOKE DELETE ON owners, patients FROM vetos_app;
