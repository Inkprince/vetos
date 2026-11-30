CREATE TABLE tenant_counters (
  tenant_id  uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  name       text NOT NULL,
  value      bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, name)
);

CREATE TABLE invoices (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  number         text NOT NULL,
  owner_id       uuid NOT NULL,
  appointment_id uuid,
  status         text NOT NULL DEFAULT 'issued' CHECK (status IN
                 ('draft', 'issued', 'partially_paid', 'paid', 'overdue', 'void', 'needs_review')),
  currency       text NOT NULL DEFAULT 'AUD',
  subtotal_cents bigint NOT NULL DEFAULT 0,
  tax_cents      bigint NOT NULL DEFAULT 0,
  total_cents    bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  paid_cents     bigint NOT NULL DEFAULT 0,
  issued_on      date NOT NULL,
  due_date       date NOT NULL,
  paid_at        timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  deleted_at     timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (total_cents = subtotal_cents + tax_cents),
  CHECK (paid_cents BETWEEN 0 AND total_cents),
  FOREIGN KEY (tenant_id, owner_id) REFERENCES owners (tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, id) ON DELETE RESTRICT
);
-- One live invoice per visit: this is what makes the invoice job safe to run twice.
CREATE UNIQUE INDEX invoices_appointment_key ON invoices (tenant_id, appointment_id)
  WHERE appointment_id IS NOT NULL AND status <> 'void';
CREATE INDEX invoices_tenant_owner_idx ON invoices (tenant_id, owner_id, issued_on DESC);
CREATE INDEX invoices_tenant_status_idx ON invoices (tenant_id, status, due_date);
CREATE INDEX invoices_tenant_issued_idx ON invoices (tenant_id, issued_on DESC, id DESC);

CREATE TABLE invoice_line_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  invoice_id       uuid NOT NULL,
  treatment_id     uuid REFERENCES treatments (id) ON DELETE RESTRICT,
  description      text NOT NULL,
  quantity         numeric(9, 2) NOT NULL CHECK (quantity > 0),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
  tax_rate_bp      int NOT NULL DEFAULT 1000,
  total_cents      bigint NOT NULL,
  position         int NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX invoice_line_items_tenant_invoice_idx ON invoice_line_items (tenant_id, invoice_id, position);

CREATE TABLE payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  invoice_id      uuid NOT NULL,
  -- Signed: refunds are negative, so a balance is always a plain SUM.
  amount_cents    bigint NOT NULL CHECK (amount_cents <> 0),
  method          text NOT NULL CHECK (method IN ('card', 'cash', 'eftpos', 'bank_transfer', 'online')),
  kind            text NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment', 'deposit', 'refund')),
  reference       text,
  idempotency_key text NOT NULL,
  recorded_by     uuid REFERENCES users (id) ON DELETE RESTRICT,
  received_at     timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key),
  CHECK ((kind = 'refund') = (amount_cents < 0)),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX payments_tenant_invoice_idx ON payments (tenant_id, invoice_id);
CREATE INDEX payments_tenant_received_idx ON payments (tenant_id, received_at);

CREATE TABLE payment_plan_instalments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  invoice_id   uuid NOT NULL,
  sequence     int NOT NULL,
  due_date     date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, invoice_id, sequence),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE reconciliation_reports (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants (id) ON DELETE RESTRICT,
  business_date        date NOT NULL,
  status               text NOT NULL CHECK (status IN ('complete', 'incomplete')),
  invoiced_cents       bigint NOT NULL DEFAULT 0,
  collected_cents      bigint NOT NULL DEFAULT 0,
  outstanding_cents    bigint NOT NULL DEFAULT 0,
  by_method            jsonb NOT NULL DEFAULT '{}',
  unbilled_appointments int NOT NULL DEFAULT 0,
  discrepancies        jsonb NOT NULL DEFAULT '[]',
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, business_date)
);

-- Processed provider events. Privileged: webhooks arrive before any tenant is known.
CREATE TABLE webhook_events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider   text NOT NULL,
  event_id   text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

SELECT app.track_updates(t) FROM unnest(ARRAY['tenant_counters', 'invoices', 'invoice_line_items',
  'payments', 'payment_plan_instalments', 'reconciliation_reports', 'webhook_events']::regclass[]) AS t;
SELECT app.enable_tenant_rls(t) FROM unnest(ARRAY['tenant_counters', 'invoices', 'invoice_line_items',
  'payments', 'payment_plan_instalments', 'reconciliation_reports']::regclass[]) AS t;
SELECT app.enable_privileged_rls('webhook_events');
-- The payment ledger is append-only: corrections are refunds, never edits.
REVOKE UPDATE, DELETE ON payments FROM vetos_app, vetos_privileged;
REVOKE DELETE ON invoices, invoice_line_items FROM vetos_app;
