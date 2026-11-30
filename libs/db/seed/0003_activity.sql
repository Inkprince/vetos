-- About 13 weeks of history and two weeks of bookings per clinic, always relative to today.
CREATE TEMP TABLE seed_notes (n int PRIMARY KEY, notes text, diagnosis text, summary text) ON COMMIT DROP;
INSERT INTO seed_notes VALUES
  (0, {{enc:Bright, alert and responsive. Weight stable. Teeth grade 1 calculus. Heart and lungs clear.}}, {{enc:Healthy, annual check}}, {{enc:A healthy check-up today. Keep up the current diet and exercise.}}),
  (1, {{enc:Intermittent vomiting for two days. Abdomen soft and non-painful. Mildly dehydrated.}}, {{enc:Gastroenteritis}}, {{enc:A mild stomach upset. Offer a bland diet in small meals for three days and call us if vomiting continues.}}),
  (2, {{enc:Scratching at both ears. Canals red with dark waxy discharge. Cytology shows yeast.}}, {{enc:Otitis externa}}, {{enc:An ear infection. Use the drops twice daily for seven days and come back for a recheck.}}),
  (3, {{enc:Grade 2/5 lameness in the left forelimb. Pain on elbow extension. No swelling.}}, {{enc:Soft tissue strain}}, {{enc:A strained front leg. Lead walks only for ten days with the pain relief provided.}}),
  (4, {{enc:Pruritus over flanks. Flea dirt present. Skin intact.}}, {{enc:Flea allergy dermatitis}}, {{enc:A skin reaction to fleas. Treat every pet in the house and wash bedding in hot water.}}),
  (5, {{enc:Presented for vaccination. No abnormalities found on examination.}}, {{enc:Healthy, vaccinated}}, {{enc:Vaccinated today. A little tiredness for a day is normal.}});

CREATE TEMP TABLE seed_vets ON COMMIT DROP AS
SELECT t.id AS tenant_id, t.timezone, u.id AS vet_id,
       row_number() OVER (PARTITION BY t.id ORDER BY u.id) AS vet_no
FROM tenants t JOIN users u ON u.tenant_id = t.id AND u.role = 'vet';

INSERT INTO shifts (tenant_id, user_id, start_time, end_time)
SELECT u.tenant_id, u.id, (d + time '08:00') AT TIME ZONE t.timezone, (d + time '17:00') AT TIME ZONE t.timezone
FROM users u JOIN tenants t ON t.id = u.tenant_id
CROSS JOIN LATERAL generate_series(current_date - 14, current_date + 21, interval '1 day') AS g (ts)
CROSS JOIN LATERAL (SELECT ts::date AS d) AS day
WHERE u.role IN ('vet', 'nurse', 'receptionist') AND extract(isodow FROM d) < 6;

INSERT INTO appointments (tenant_id, patient_id, vet_id, start_time, end_time, status, type, reason, source, started_at, completed_at)
SELECT v.tenant_id, p.id, v.vet_id, s.starts, s.starts + interval '30 minutes',
  CASE WHEN s.starts < now() - interval '1 hour' THEN
         CASE WHEN h.roll < 7 THEN 'no_show' WHEN h.roll < 13 THEN 'cancelled' ELSE 'completed' END
       WHEN h.roll < 50 THEN 'confirmed' ELSE 'scheduled' END,
  (ARRAY['consultation', 'consultation', 'vaccination', 'follow_up', 'dental', 'grooming'])[1 + h.roll % 6],
  (ARRAY['Annual check-up', 'Not eating well', 'Booster due', 'Recheck ear', 'Teeth cleaning', 'Nail trim'])[1 + h.roll % 6],
  CASE WHEN h.roll % 3 = 0 THEN 'portal' ELSE 'staff' END,
  CASE WHEN s.starts < now() - interval '1 hour' AND h.roll >= 13 THEN s.starts + interval '3 minutes' END,
  CASE WHEN s.starts < now() - interval '1 hour' AND h.roll >= 13 THEN s.starts + make_interval(mins => 16 + h.roll % 14) END
FROM seed_vets v
CROSS JOIN LATERAL generate_series(current_date - 90, current_date + 14, interval '1 day') AS g (ts)
CROSS JOIN unnest(ARRAY[0, 1, 2, 3, 4, 5]) AS slot (n)
CROSS JOIN LATERAL (
  SELECT (ts::date + time '09:00' + make_interval(mins => slot.n * 60 + (CASE WHEN v.vet_no = 2 THEN 30 ELSE 0 END)))
         AT TIME ZONE v.timezone AS starts) AS s
CROSS JOIN LATERAL (SELECT abs(hashtext(v.vet_id::text || ts::date::text || slot.n::text)) % 100 AS roll) AS h
CROSS JOIN LATERAL (
  SELECT id FROM patients WHERE tenant_id = v.tenant_id
  ORDER BY md5(id::text || ts::date::text || slot.n::text || v.vet_id::text) LIMIT 1) AS p
WHERE extract(isodow FROM ts) < 6 AND (slot.n + v.vet_no + extract(doy FROM ts)::int) % 3 <> 0;

INSERT INTO medical_records (tenant_id, appointment_id, patient_id, vet_id, kind, notes_enc, diagnosis_enc, summary_enc, created_at)
SELECT a.tenant_id, a.id, a.patient_id, a.vet_id,
  CASE WHEN a.type = 'follow_up' THEN 'follow_up' ELSE 'consultation' END,
  n.notes, n.diagnosis, n.summary, a.completed_at
FROM appointments a
JOIN seed_notes n ON n.n = CASE WHEN a.type = 'vaccination' THEN 5 ELSE abs(hashtext(a.id::text)) % 5 END
WHERE a.status = 'completed';

INSERT INTO treatments (tenant_id, record_id, service_item_id, name, dosage, instructions, quantity, cost_cents, created_at)
SELECT r.tenant_id, r.id, si.id, si.name, NULL, NULL, 1, si.unit_price_cents, r.created_at
FROM medical_records r JOIN appointments a ON a.id = r.appointment_id
JOIN service_items si ON si.tenant_id IS NULL AND si.code = CASE a.type
  WHEN 'vaccination' THEN 'VAX-C5' WHEN 'follow_up' THEN 'CONSULT-FU' WHEN 'dental' THEN 'DENTAL'
  WHEN 'grooming' THEN 'NAIL' ELSE 'CONSULT' END
UNION ALL
SELECT r.tenant_id, r.id, si.id, si.name, '1 dose daily', 'Give with food.', 1, si.unit_price_cents, r.created_at
FROM medical_records r JOIN appointments a ON a.id = r.appointment_id
JOIN service_items si ON si.tenant_id IS NULL AND si.code = (ARRAY['AMOX', 'MELOX', 'WORM', 'BLOOD'])[1 + abs(hashtext(r.id::text)) % 4]
WHERE a.type = 'consultation';

-- Totals come from the lines, so the ledger reconciles to the cent.
WITH lines AS (
  SELECT r.tenant_id, r.appointment_id, sum(t.cost_cents)::bigint AS subtotal,
         sum(round(t.cost_cents * 0.1))::bigint AS tax
  FROM medical_records r JOIN treatments t ON t.record_id = r.id GROUP BY 1, 2
), numbered AS (
  SELECT a.*, p.owner_id, l.subtotal, l.tax, t.timezone,
         row_number() OVER (PARTITION BY a.tenant_id ORDER BY a.completed_at, a.id) AS n,
         abs(hashtext(a.id::text || 'pay')) % 100 AS pay
  FROM appointments a JOIN lines l ON l.appointment_id = a.id
  JOIN patients p ON p.id = a.patient_id JOIN tenants t ON t.id = a.tenant_id
)
INSERT INTO invoices (tenant_id, number, owner_id, appointment_id, status, subtotal_cents, tax_cents, total_cents,
                      paid_cents, issued_on, due_date, paid_at, created_at)
SELECT tenant_id, 'INV-' || lpad(n::text, 5, '0'), owner_id, id,
  CASE WHEN pay < 82 THEN 'paid'
       WHEN (completed_at AT TIME ZONE timezone)::date + 14 < current_date THEN 'overdue' ELSE 'issued' END,
  subtotal, tax, subtotal + tax, CASE WHEN pay < 82 THEN subtotal + tax ELSE 0 END,
  (completed_at AT TIME ZONE timezone)::date, (completed_at AT TIME ZONE timezone)::date + 14,
  CASE WHEN pay < 82 THEN completed_at + interval '10 minutes' END, completed_at
FROM numbered;

INSERT INTO invoice_line_items (tenant_id, invoice_id, treatment_id, description, quantity, unit_price_cents, tax_rate_bp, total_cents, position)
SELECT i.tenant_id, i.id, t.id, t.name, t.quantity, t.cost_cents, 1000, t.cost_cents,
       row_number() OVER (PARTITION BY i.id ORDER BY t.cost_cents DESC, t.id) - 1
FROM invoices i JOIN medical_records r ON r.appointment_id = i.appointment_id JOIN treatments t ON t.record_id = r.id;

INSERT INTO payments (tenant_id, invoice_id, amount_cents, method, kind, idempotency_key, recorded_by, received_at)
SELECT i.tenant_id, i.id, i.paid_cents,
  (ARRAY['card', 'eftpos', 'cash', 'online'])[1 + abs(hashtext(i.id::text)) % 4], 'payment', 'seed-' || i.number,
  (SELECT u.id FROM users u WHERE u.tenant_id = i.tenant_id AND u.role = 'receptionist' LIMIT 1), i.paid_at
FROM invoices i WHERE i.paid_cents > 0;

INSERT INTO tenant_counters (tenant_id, name, value)
SELECT tenant_id, 'invoice', count(*) FROM invoices GROUP BY tenant_id;

INSERT INTO vaccinations (tenant_id, patient_id, vaccine, batch_number, administered_on, due_on, administered_by)
SELECT p.tenant_id, p.id, CASE p.species WHEN 'cat' THEN 'F3' WHEN 'rabbit' THEN 'Calicivirus' ELSE 'C5' END,
  'B' || (1000 + row_number() OVER (ORDER BY p.id))::text,
  current_date - 365 + (abs(hashtext(p.id::text)) % 80 - 20), current_date + (abs(hashtext(p.id::text)) % 80 - 20),
  (SELECT v.vet_id FROM seed_vets v WHERE v.tenant_id = p.tenant_id AND v.vet_no = 1)
FROM patients p WHERE p.species IN ('dog', 'cat', 'rabbit');

INSERT INTO lab_results (tenant_id, patient_id, test_name, result_value, unit, reference_range, flag, collected_on)
SELECT p.tenant_id, p.id, l.test, l.val, l.unit, l.range, l.flag, current_date - 30
FROM patients p CROSS JOIN (VALUES
  ('Creatinine', '112', 'umol/L', '44-159', 'normal'),
  ('ALT', '168', 'U/L', '10-125', 'high'),
  ('Packed cell volume', '44', '%', '37-55', 'normal')) AS l (test, val, unit, range, flag)
WHERE p.species = 'dog';

INSERT INTO walk_ins (tenant_id, patient_id, reason, priority, arrived_at) VALUES
  ('20000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000005', 'Limping since this morning', 'urgent', now() - interval '18 minutes'),
  ('20000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000004', 'Nail trim', 'routine', now() - interval '6 minutes');

INSERT INTO message_threads (id, tenant_id, owner_id, subject, last_message_at) VALUES
  ('60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000006', 'Biscuit''s ear drops', now() - interval '2 hours');
INSERT INTO messages (tenant_id, thread_id, sender_id, from_owner, body_enc, created_at, read_at) VALUES
  ('20000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000006', true, {{enc:Hi, how many days should I keep using the drops?}}, now() - interval '5 hours', now() - interval '4 hours'),
  ('20000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000005', false, {{enc:Seven days in total, then we will recheck the ear. Call us if it looks worse.}}, now() - interval '2 hours', NULL);

INSERT INTO notifications (tenant_id, user_id, type, channel, payload, status, dedupe_key, sent_at) VALUES
  ('20000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000001', 'reconciliation_ready', 'in_app',
   '{"title": "Yesterday is reconciled", "body": "No discrepancies were found."}', 'sent', 'seed-recon', now() - interval '9 hours');
