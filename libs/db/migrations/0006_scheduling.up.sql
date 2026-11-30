CREATE TABLE appointment_series (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  patient_id uuid NOT NULL,
  unit       text NOT NULL CHECK (unit IN ('day', 'week', 'month')),
  "interval" int NOT NULL CHECK ("interval" BETWEEN 1 AND 52),
  count      int NOT NULL CHECK (count BETWEEN 2 AND 26),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE appointments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  patient_id    uuid NOT NULL,
  vet_id        uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  series_id     uuid,
  start_time    timestamptz NOT NULL,
  end_time      timestamptz NOT NULL,
  status        text NOT NULL DEFAULT 'scheduled' CHECK (status IN
                ('scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show')),
  type          text NOT NULL CHECK (type IN
                ('consultation', 'vaccination', 'follow_up', 'surgery', 'dental', 'grooming', 'emergency')),
  reason        text,
  cancel_reason text,
  source        text NOT NULL DEFAULT 'staff' CHECK (source IN ('staff', 'portal', 'walk_in')),
  started_at    timestamptz,
  completed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  UNIQUE (tenant_id, id),
  CHECK (end_time > start_time),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, series_id) REFERENCES appointment_series (tenant_id, id) ON DELETE RESTRICT,
  -- The database, not the application, guarantees a vet is never double-booked. The vet is the
  -- whole key: someone assigned to two clinics cannot be in both at once.
  CONSTRAINT appointments_no_vet_overlap EXCLUDE USING gist (
    vet_id WITH =, tstzrange(start_time, end_time) WITH &&
  ) WHERE (status NOT IN ('cancelled', 'no_show') AND deleted_at IS NULL)
);
CREATE INDEX appointments_tenant_start_idx ON appointments (tenant_id, start_time, id) WHERE deleted_at IS NULL;
CREATE INDEX appointments_tenant_vet_idx ON appointments (tenant_id, vet_id, start_time);
CREATE INDEX appointments_tenant_patient_idx ON appointments (tenant_id, patient_id, start_time DESC);
CREATE INDEX appointments_reminder_scan_idx ON appointments (start_time) WHERE status IN ('scheduled', 'confirmed');

CREATE TABLE walk_ins (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  patient_id     uuid NOT NULL,
  reason         text NOT NULL,
  priority       text NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine', 'urgent', 'emergency')),
  status         text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'seen', 'left')),
  appointment_id uuid,
  arrived_at     timestamptz NOT NULL DEFAULT now(),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX walk_ins_tenant_status_idx ON walk_ins (tenant_id, status, arrived_at);

SELECT app.track_updates(t), app.enable_tenant_rls(t)
  FROM unnest(ARRAY['appointment_series', 'appointments', 'walk_ins']::regclass[]) AS t;
REVOKE DELETE ON appointments FROM vetos_app;
