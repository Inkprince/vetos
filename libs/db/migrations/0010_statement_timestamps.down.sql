ALTER TABLE audit_logs ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE payments ALTER COLUMN received_at SET DEFAULT now();
ALTER TABLE messages ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE treatments ALTER COLUMN created_at SET DEFAULT now();
