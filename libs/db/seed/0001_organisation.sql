-- One clinic group with two clinics, and a user in every role. All people are fictional.
INSERT INTO organisations (id, name, subscription_tier, settings) VALUES
  ('10000000-0000-4000-8000-000000000001', 'Harbour Veterinary Group', 'enterprise',
   '{"values": {"invoiceDueDays": 14, "mandatoryDiagnosis": true}, "locked": ["mandatoryDiagnosis"]}');

INSERT INTO tenants (id, org_id, name, slug, timezone, phone, address, branding, tenant_config) VALUES
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
   'Bondi Harbour Vets', 'bondi-harbour', 'Australia/Sydney', '+61255501001', '12 Campbell Parade, Bondi Beach NSW',
   '{"primaryColour": "#0f6b5c", "logoUrl": null, "tagline": "Beachside care for every animal"}', '{}'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
   'Fremantle Paws', 'fremantle-paws', 'Australia/Perth', '+61855502002', '88 South Terrace, Fremantle WA',
   '{"primaryColour": "#1d4f91", "logoUrl": null, "tagline": "Your neighbourhood vets"}', '{"slotMinutes": 20}');

INSERT INTO users (id, tenant_id, org_id, auth_provider_id, role, full_name, email_enc, email_hash) VALUES
  ('30000000-0000-4000-8000-000000000001', NULL, NULL, 'dev|super', 'super_admin', 'Priya Platform', {{enc:super@vetos.local}}, {{hash:super@vetos.local}}),
  ('30000000-0000-4000-8000-000000000002', NULL, '10000000-0000-4000-8000-000000000001', 'dev|michelle', 'group_admin', 'Michelle Okafor', {{enc:michelle@vetos.local}}, {{hash:michelle@vetos.local}}),
  -- Bondi Harbour Vets
  ('31000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'dev|sarah', 'clinic_admin', 'Sarah Lindqvist', {{enc:sarah@vetos.local}}, {{hash:sarah@vetos.local}}),
  ('31000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'dev|james', 'vet', 'Dr James Whitlock', {{enc:james@vetos.local}}, {{hash:james@vetos.local}}),
  ('31000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'dev|amara', 'vet', 'Dr Amara Nwosu', {{enc:amara@vetos.local}}, {{hash:amara@vetos.local}}),
  ('31000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'dev|noah', 'nurse', 'Noah Tran', {{enc:noah@vetos.local}}, {{hash:noah@vetos.local}}),
  ('31000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'dev|grace', 'receptionist', 'Grace Pham', {{enc:grace@vetos.local}}, {{hash:grace@vetos.local}}),
  ('31000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'dev|david', 'pet_owner', 'David Marsh', {{enc:david@vetos.local}}, {{hash:david@vetos.local}}),
  ('31000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'dev|elena', 'pet_owner', 'Elena Rossi', {{enc:elena@vetos.local}}, {{hash:elena@vetos.local}}),
  ('31000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'dev|tom', 'pet_owner', 'Tom Becker', {{enc:tom@vetos.local}}, {{hash:tom@vetos.local}}),
  -- Fremantle Paws
  ('32000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'dev|olivia', 'clinic_admin', 'Olivia Grant', {{enc:olivia@vetos.local}}, {{hash:olivia@vetos.local}}),
  ('32000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'dev|raj', 'vet', 'Dr Raj Menon', {{enc:raj@vetos.local}}, {{hash:raj@vetos.local}}),
  ('32000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'dev|hannah', 'vet', 'Dr Hannah Cole', {{enc:hannah@vetos.local}}, {{hash:hannah@vetos.local}}),
  ('32000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'dev|lucas', 'nurse', 'Lucas Ferri', {{enc:lucas@vetos.local}}, {{hash:lucas@vetos.local}}),
  ('32000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'dev|mia', 'receptionist', 'Mia Duarte', {{enc:mia@vetos.local}}, {{hash:mia@vetos.local}}),
  ('32000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'dev|zoe', 'pet_owner', 'Zoe Hart', {{enc:zoe@vetos.local}}, {{hash:zoe@vetos.local}}),
  ('32000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'dev|ben', 'pet_owner', 'Ben Adeyemi', {{enc:ben@vetos.local}}, {{hash:ben@vetos.local}});

INSERT INTO staff_profiles (tenant_id, user_id, title, qualifications, shift_preferences)
SELECT u.tenant_id, u.id,
  CASE u.role WHEN 'clinic_admin' THEN 'Practice manager' WHEN 'vet' THEN 'Veterinarian'
              WHEN 'nurse' THEN 'Veterinary nurse' ELSE 'Front desk' END,
  CASE u.role WHEN 'vet' THEN ARRAY['BVSc (Hons)', 'MANZCVS'] WHEN 'nurse' THEN ARRAY['Cert IV Veterinary Nursing']
              ELSE ARRAY[]::text[] END,
  CASE u.role WHEN 'vet' THEN 'Prefers morning surgery lists' END
FROM users u WHERE u.role IN ('clinic_admin', 'vet', 'nurse', 'receptionist');

-- Dr Amara also covers Fremantle.
INSERT INTO user_clinic_assignments (tenant_id, user_id) VALUES
  ('20000000-0000-4000-8000-000000000002', '31000000-0000-4000-8000-000000000003');

INSERT INTO owners (id, tenant_id, user_id, phone_enc, address_enc, notification_prefs)
SELECT ('4' || substr(u.id::text, 2, 1) || substr(u.id::text, 3))::uuid, u.tenant_id, u.id, {{enc:+61400555010}}, {{enc:4 Example Street}}, '{"marketing": false}'
FROM users u WHERE u.role = 'pet_owner';

INSERT INTO patients (id, tenant_id, owner_id, name, species, breed, sex, desexed, dob, weight_kg, microchip, colour, allergies) VALUES
  ('51000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000006', 'Biscuit', 'dog', 'Border Collie', 'male', true, '2020-04-12', 19.4, '956000012340001', 'Black and white', ARRAY['Penicillin']),
  ('51000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000006', 'Waffles', 'dog', 'Cavoodle', 'female', true, '2022-09-03', 7.1, '956000012340002', 'Apricot', '{}'),
  ('51000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000007', 'Miso', 'cat', 'Burmese', 'female', true, '2019-01-20', 4.2, '956000012340003', 'Sable', ARRAY['Chicken protein']),
  ('51000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000007', 'Clover', 'rabbit', 'Mini Lop', 'female', false, '2024-02-14', 1.9, NULL, 'Grey', '{}'),
  ('51000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000008', 'Ziggy', 'dog', 'Kelpie', 'male', true, '2017-11-30', 18.0, '956000012340005', 'Red', '{}'),
  ('51000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000008', 'Pepper', 'bird', 'Cockatiel', 'unknown', false, '2023-06-01', 0.09, NULL, 'Pied', '{}'),
  ('52000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', '42000000-0000-4000-8000-000000000006', 'Juniper', 'dog', 'Labrador', 'female', true, '2021-07-08', 27.5, '956000012350001', 'Chocolate', ARRAY['Sulfa drugs']),
  ('52000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', '42000000-0000-4000-8000-000000000006', 'Pixel', 'cat', 'Domestic Shorthair', 'male', true, '2022-12-25', 5.3, '956000012350002', 'Tabby', '{}'),
  ('52000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', '42000000-0000-4000-8000-000000000007', 'Captain', 'dog', 'Staffordshire Terrier', 'male', true, '2018-03-17', 22.8, '956000012350003', 'Brindle', '{}'),
  ('52000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', '42000000-0000-4000-8000-000000000007', 'Noodle', 'reptile', 'Bearded Dragon', 'unknown', false, '2023-10-10', 0.4, NULL, 'Sandfire', '{}');
