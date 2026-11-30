CREATE TABLE medical_records (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  appointment_id uuid,
  patient_id     uuid NOT NULL,
  vet_id         uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  kind           text NOT NULL DEFAULT 'consultation' CHECK (kind IN ('consultation', 'surgery', 'follow_up', 'note')),
  notes_enc      text NOT NULL,
  diagnosis_enc  text,
  -- Owner-facing wording, kept apart from clinical notes so the portal never exposes those.
  summary_enc    text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  deleted_at     timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX medical_records_appointment_key ON medical_records (tenant_id, appointment_id)
  WHERE appointment_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX medical_records_tenant_patient_idx ON medical_records (tenant_id, patient_id, created_at DESC, id DESC);

CREATE TABLE service_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organisations (id) ON DELETE RESTRICT,
  -- NULL = group price list. A clinic row with the same code overrides it.
  tenant_id     uuid REFERENCES tenants (id) ON DELETE CASCADE,
  code          text NOT NULL,
  name          text NOT NULL,
  category      text NOT NULL,
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
  tax_rate_bp   int NOT NULL DEFAULT 1000 CHECK (tax_rate_bp BETWEEN 0 AND 10000),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX service_items_code_key
  ON service_items (org_id, COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), code);

CREATE TABLE treatments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  record_id       uuid NOT NULL,
  service_item_id uuid REFERENCES service_items (id) ON DELETE RESTRICT,
  name            text NOT NULL,
  dosage          text,
  instructions    text,
  quantity        numeric(9, 2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  cost_cents      bigint NOT NULL CHECK (cost_cents >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, record_id) REFERENCES medical_records (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX treatments_tenant_record_idx ON treatments (tenant_id, record_id);

CREATE TABLE lab_results (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  patient_id      uuid NOT NULL,
  record_id       uuid,
  test_name       text NOT NULL,
  result_value    text NOT NULL,
  unit            text,
  reference_range text,
  flag            text NOT NULL DEFAULT 'normal' CHECK (flag IN ('normal', 'low', 'high', 'critical')),
  collected_on    date NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, record_id) REFERENCES medical_records (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX lab_results_tenant_patient_idx ON lab_results (tenant_id, patient_id, collected_on DESC);

CREATE TABLE vaccinations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  patient_id      uuid NOT NULL,
  vaccine         text NOT NULL,
  batch_number    text,
  administered_on date NOT NULL,
  due_on          date,
  administered_by uuid REFERENCES users (id) ON DELETE RESTRICT,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  CHECK (due_on IS NULL OR due_on > administered_on),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX vaccinations_tenant_patient_idx ON vaccinations (tenant_id, patient_id, administered_on DESC);
CREATE INDEX vaccinations_tenant_due_idx ON vaccinations (tenant_id, due_on) WHERE deleted_at IS NULL;

CREATE TABLE attachments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  patient_id  uuid NOT NULL,
  record_id   uuid,
  category    text NOT NULL CHECK (category IN ('xray', 'lab_report', 'referral', 'photo', 'other')),
  file_name   text NOT NULL,
  -- Storage key. Clients only ever receive short-lived signed URLs derived from it.
  file_url    text NOT NULL,
  file_type   text NOT NULL,
  size_bytes  bigint NOT NULL CHECK (size_bytes > 0),
  status      text NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'scanning', 'ready', 'infected', 'failed')),
  uploaded_by uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, record_id) REFERENCES medical_records (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX attachments_tenant_patient_idx ON attachments (tenant_id, patient_id, created_at DESC);

CREATE TABLE treatment_templates (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organisations (id) ON DELETE RESTRICT,
  tenant_id  uuid REFERENCES tenants (id) ON DELETE CASCADE,
  name       text NOT NULL,
  notes      text,
  diagnosis  text,
  treatments jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX treatment_templates_tenant_idx ON treatment_templates (org_id, tenant_id);

SELECT app.track_updates(t) FROM unnest(ARRAY['medical_records', 'service_items', 'treatments',
  'lab_results', 'vaccinations', 'attachments', 'treatment_templates']::regclass[]) AS t;
SELECT app.enable_tenant_rls(t) FROM unnest(ARRAY['medical_records', 'treatments', 'lab_results',
  'vaccinations', 'attachments']::regclass[]) AS t;
REVOKE DELETE ON medical_records, lab_results, vaccinations, attachments FROM vetos_app;

-- Group-owned catalogues: a clinic reads its own rows plus its organisation's, and writes its own.
SELECT app.enable_privileged_rls('service_items');
SELECT app.enable_privileged_rls('treatment_templates');
CREATE POLICY catalogue_read ON service_items FOR SELECT TO vetos_app USING (
  tenant_id = app.tenant_id()
  OR (tenant_id IS NULL AND org_id = (SELECT t.org_id FROM tenants t WHERE t.id = app.tenant_id())));
CREATE POLICY catalogue_insert ON service_items FOR INSERT TO vetos_app WITH CHECK (
  tenant_id = app.tenant_id() AND org_id = (SELECT t.org_id FROM tenants t WHERE t.id = app.tenant_id()));
CREATE POLICY catalogue_update ON service_items FOR UPDATE TO vetos_app
  USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
CREATE POLICY template_read ON treatment_templates FOR SELECT TO vetos_app USING (
  tenant_id = app.tenant_id()
  OR (tenant_id IS NULL AND org_id = (SELECT t.org_id FROM tenants t WHERE t.id = app.tenant_id())));
CREATE POLICY template_insert ON treatment_templates FOR INSERT TO vetos_app WITH CHECK (
  tenant_id = app.tenant_id() AND org_id = (SELECT t.org_id FROM tenants t WHERE t.id = app.tenant_id()));
CREATE POLICY template_update ON treatment_templates FOR UPDATE TO vetos_app
  USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
GRANT SELECT, INSERT ON service_items, treatment_templates TO vetos_app;
GRANT UPDATE (code, name, category, unit_price_cents, tax_rate_bp, active) ON service_items TO vetos_app;
GRANT UPDATE (name, notes, diagnosis, treatments, deleted_at) ON treatment_templates TO vetos_app;
