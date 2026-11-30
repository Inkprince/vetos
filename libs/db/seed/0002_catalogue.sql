-- Group price list, one clinic override, and shared treatment templates.
INSERT INTO service_items (org_id, tenant_id, code, name, category, unit_price_cents, tax_rate_bp)
SELECT '10000000-0000-4000-8000-000000000001', NULL, v.code, v.name, v.category, v.price, 1000
FROM (VALUES
  ('CONSULT', 'Standard consultation', 'Consultation', 9500),
  ('CONSULT-FU', 'Follow-up consultation', 'Consultation', 6000),
  ('EMERG', 'Emergency consultation', 'Consultation', 18500),
  ('VAX-C5', 'C5 canine vaccination', 'Vaccination', 11500),
  ('VAX-F3', 'F3 feline vaccination', 'Vaccination', 10500),
  ('DENTAL', 'Dental scale and polish', 'Dental', 42000),
  ('DESEX', 'Desexing surgery', 'Surgery', 38500),
  ('BLOOD', 'Blood panel', 'Pathology', 16500),
  ('XRAY', 'X-ray, two views', 'Imaging', 24500),
  ('NAIL', 'Nail trim', 'Grooming', 2500),
  ('AMOX', 'Amoxicillin course', 'Pharmacy', 3800),
  ('MELOX', 'Meloxicam oral suspension', 'Pharmacy', 4650),
  ('WORM', 'Worming tablet', 'Pharmacy', 2200)
) AS v (code, name, category, price);

INSERT INTO service_items (org_id, tenant_id, code, name, category, unit_price_cents, tax_rate_bp) VALUES
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'CONSULT', 'Standard consultation', 'Consultation', 8900, 1000);

INSERT INTO treatment_templates (org_id, tenant_id, name, notes, diagnosis, treatments) VALUES
  ('10000000-0000-4000-8000-000000000001', NULL, 'Annual canine vaccination',
   'Bright, alert and responsive. Heart and lungs clear on auscultation. Vaccinated and observed for 15 minutes with no reaction.',
   'Healthy, annual vaccination',
   '[{"name": "C5 canine vaccination", "dosage": "1 mL subcutaneous", "instructions": "Mild lethargy for 24 hours is normal.", "quantity": 1, "costCents": 11500}]'),
  ('10000000-0000-4000-8000-000000000001', NULL, 'Otitis externa',
   'Head shaking and ear scratching. Erythematous canal with dark discharge. Tympanic membrane intact.',
   'Otitis externa',
   '[{"name": "Ear flush", "dosage": null, "instructions": null, "quantity": 1, "costCents": 4500}, {"name": "Meloxicam oral suspension", "dosage": "0.1 mg/kg once daily", "instructions": "Give with food for 5 days.", "quantity": 1, "costCents": 4650}]'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Grass seed removal',
   'Interdigital swelling with a visible tract. Grass seed removed whole under sedation.',
   'Interdigital grass seed',
   '[{"name": "Sedation", "dosage": null, "instructions": null, "quantity": 1, "costCents": 12000}, {"name": "Grass seed removal", "dosage": null, "instructions": "Salt water soaks twice daily for 3 days.", "quantity": 1, "costCents": 9500}]');
