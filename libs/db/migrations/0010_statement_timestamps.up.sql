-- now() is fixed for a whole transaction, so rows saved together tied and sorted arbitrarily.
-- clock_timestamp() advances per statement and keeps the order in which they were entered.
ALTER TABLE treatments ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE messages ALTER COLUMN created_at SET DEFAULT clock_timestamp();
ALTER TABLE payments ALTER COLUMN received_at SET DEFAULT clock_timestamp();
ALTER TABLE audit_logs ALTER COLUMN created_at SET DEFAULT clock_timestamp();
