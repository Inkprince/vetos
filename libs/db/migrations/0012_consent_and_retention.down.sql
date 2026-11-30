DROP INDEX patients_retention_idx;
ALTER TABLE patients DROP COLUMN purged_at;
UPDATE attachments SET category = 'other' WHERE category = 'consent';
ALTER TABLE attachments DROP CONSTRAINT attachments_category_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_category_check
  CHECK (category IN ('xray', 'lab_report', 'referral', 'photo', 'other'));
