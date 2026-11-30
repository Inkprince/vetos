CREATE TABLE users (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL for group and platform administrators, who belong to no single clinic.
  tenant_id        uuid REFERENCES tenants (id) ON DELETE RESTRICT,
  org_id           uuid REFERENCES organisations (id) ON DELETE RESTRICT,
  auth_provider_id text UNIQUE,
  role             text NOT NULL CHECK (role IN
                   ('super_admin', 'group_admin', 'clinic_admin', 'vet', 'nurse', 'receptionist', 'pet_owner')),
  full_name        text NOT NULL,
  email_enc        text NOT NULL,
  email_hash       text NOT NULL,
  profile          jsonb NOT NULL DEFAULT '{}',
  active           boolean NOT NULL DEFAULT true,
  last_login_at    timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  CONSTRAINT users_scope_matches_role CHECK (
    (role = 'super_admin' AND tenant_id IS NULL)
    OR (role = 'group_admin' AND tenant_id IS NULL AND org_id IS NOT NULL)
    OR (role NOT IN ('super_admin', 'group_admin') AND tenant_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX users_tenant_email_key ON users (tenant_id, email_hash) WHERE deleted_at IS NULL;
CREATE INDEX users_tenant_role_idx ON users (tenant_id, role) WHERE deleted_at IS NULL;

CREATE TABLE user_clinic_assignments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);
CREATE INDEX user_clinic_assignments_user_idx ON user_clinic_assignments (user_id);

CREATE TABLE staff_profiles (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id           uuid NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  title             text,
  qualifications    text[] NOT NULL DEFAULT '{}',
  shift_preferences text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_profiles_tenant_idx ON staff_profiles (tenant_id, user_id);

CREATE TABLE user_sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  session_key  text NOT NULL UNIQUE,
  device       text NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_sessions_user_idx ON user_sessions (user_id, revoked_at);

SELECT app.track_updates(t) FROM unnest(ARRAY[
  'users', 'user_clinic_assignments', 'staff_profiles', 'user_sessions']::regclass[]) AS t;

SELECT app.enable_tenant_rls('user_clinic_assignments');
SELECT app.enable_tenant_rls('staff_profiles');
-- Sessions span clinics and are read before a tenant is known: privileged only.
SELECT app.enable_privileged_rls('user_sessions');

SELECT app.enable_privileged_rls('users');
CREATE POLICY tenant_members ON users FOR SELECT TO vetos_app USING (
  tenant_id = app.tenant_id()
  OR EXISTS (SELECT 1 FROM user_clinic_assignments a
             WHERE a.user_id = users.id AND a.tenant_id = app.tenant_id()));
-- Request traffic can never create or become a group or platform administrator.
CREATE POLICY tenant_insert ON users FOR INSERT TO vetos_app
  WITH CHECK (tenant_id = app.tenant_id() AND role NOT IN ('super_admin', 'group_admin'));
CREATE POLICY tenant_update ON users FOR UPDATE TO vetos_app
  USING (tenant_id = app.tenant_id())
  WITH CHECK (tenant_id = app.tenant_id() AND role NOT IN ('super_admin', 'group_admin'));
GRANT SELECT, INSERT, UPDATE ON users TO vetos_app;
