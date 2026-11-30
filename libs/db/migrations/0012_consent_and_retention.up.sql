-- Consent forms are their own kind of file, so a clinic can require one before surgery is recorded.
ALTER TABLE attachments DROP CONSTRAINT attachments_category_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_category_check
  CHECK (category IN ('xray', 'lab_report', 'referral', 'photo', 'consent', 'other'));

-- Set when the retention job has scrubbed a removed patient. The row stays for referential history.
ALTER TABLE patients ADD COLUMN purged_at timestamptz;
CREATE INDEX patients_retention_idx ON patients (tenant_id, deleted_at) WHERE deleted_at IS NOT NULL AND purged_at IS NULL;
