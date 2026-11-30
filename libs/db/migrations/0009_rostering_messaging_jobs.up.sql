CREATE TABLE shifts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  start_time timestamptz NOT NULL,
  end_time   timestamptz NOT NULL,
  notes      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_time > start_time),
  CONSTRAINT shifts_no_overlap EXCLUDE USING gist (user_id WITH =, tstzrange(start_time, end_time) WITH &&)
);
CREATE INDEX shifts_tenant_start_idx ON shifts (tenant_id, start_time);

CREATE TABLE staff_unavailability (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  from_date  date NOT NULL,
  to_date    date NOT NULL,
  reason     text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (to_date >= from_date)
);
CREATE INDEX staff_unavailability_tenant_idx ON staff_unavailability (tenant_id, user_id, from_date);

CREATE TABLE message_threads (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  owner_id        uuid NOT NULL,
  subject         text NOT NULL,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, owner_id) REFERENCES owners (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX message_threads_tenant_idx ON message_threads (tenant_id, last_message_at DESC);

CREATE TABLE messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  thread_id  uuid NOT NULL,
  sender_id  uuid REFERENCES users (id) ON DELETE SET NULL,
  from_owner boolean NOT NULL,
  body_enc   text NOT NULL,
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, thread_id) REFERENCES message_threads (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX messages_tenant_thread_idx ON messages (tenant_id, thread_id, created_at);

CREATE TABLE dead_letters (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid REFERENCES tenants (id) ON DELETE CASCADE,
  queue       text NOT NULL,
  job_name    text NOT NULL,
  job_id      text NOT NULL,
  payload     jsonb NOT NULL DEFAULT '{}',
  error       text NOT NULL,
  attempts    int NOT NULL,
  resolved_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (queue, job_id)
);
CREATE INDEX dead_letters_tenant_idx ON dead_letters (tenant_id, created_at DESC);

CREATE TABLE report_exports (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  tenant_id    uuid REFERENCES tenants (id) ON DELETE CASCADE,
  requested_by uuid REFERENCES users (id) ON DELETE SET NULL,
  kind         text NOT NULL,
  format       text NOT NULL CHECK (format IN ('csv', 'pdf')),
  params       jsonb NOT NULL DEFAULT '{}',
  status       text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'ready', 'failed')),
  file_key     text,
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX report_exports_org_idx ON report_exports (org_id, created_at DESC);

SELECT app.track_updates(t) FROM unnest(ARRAY['shifts', 'staff_unavailability', 'message_threads',
  'messages', 'dead_letters', 'report_exports']::regclass[]) AS t;
SELECT app.enable_tenant_rls(t) FROM unnest(ARRAY['shifts', 'staff_unavailability', 'message_threads',
  'messages', 'dead_letters', 'report_exports']::regclass[]) AS t;
REVOKE DELETE ON messages, message_threads, dead_letters FROM vetos_app;
