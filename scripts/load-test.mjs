/**
 * Measures core query latency against a running, seeded stack.
 * Usage: node scripts/load-test.mjs [requestsPerQuery] [concurrency]
 * Signs in through the development IdP, then calls the API directly.
 */
import { createHash, randomBytes } from 'node:crypto';

const [total = 400, concurrency = 20] = process.argv.slice(2).map(Number);
const IDP = process.env.OIDC_ISSUER ?? 'http://localhost:4400';
const API = process.env.API_URL ?? 'http://localhost:4000';
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const BONDI = '20000000-0000-4000-8000-000000000001';

async function signIn(sub) {
  const verifier = randomBytes(32).toString('base64url');
  const redirect_uri = `${WEB}/api/auth/callback`;
  const authorised = await fetch(`${IDP}/authorize`, {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({
      sub,
      redirect_uri,
      state: 's',
      nonce: 'n',
      client_id: 'load',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }),
  });
  const code = new URL(authorised.headers.get('location')).searchParams.get('code');
  const tokens = await fetch(`${IDP}/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri,
    }),
  });
  return (await tokens.json()).access_token;
}

const today = new Date().toISOString().slice(0, 10);
const QUERIES = {
  'appointments, one day': `{ appointments(clinicId: "${BONDI}", dateRange: { from: "${today}", to: "${today}" }, pagination: { first: 100 }) { edges { node { id status patient { name allergies owner { fullName } } vet { fullName } } } } }`,
  'patients, first page':
    '{ patients(pagination: { first: 25 }) { totalCount edges { node { name owner { fullName phone } } } } }',
  'patient record':
    '{ patient(id: "51000000-0000-4000-8000-000000000001") { name owner { email } vaccinations { vaccine } labResults { testName } attachments { fileName } } }',
  'medical history':
    '{ medicalHistory(patientId: "51000000-0000-4000-8000-000000000001", pagination: { first: 10 }) { edges { node { notes diagnosis vet { fullName } treatments { name } } } } }',
  'invoices, first page':
    '{ invoices(pagination: { first: 25 }) { totalCount edges { node { number owner { fullName } } } } }',
  'clinic dashboard, 30 days': `{ clinicDashboard(clinicId: "${BONDI}", dateRange: { from: "${new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10)}", to: "${today}" }) { revenueCents daily { date revenueCents } staff { utilisation } } }`,
};

// The API limits each person to 600 requests a minute, so the load is spread over several.
const tokens = await Promise.all(['dev|sarah', 'dev|sarah', 'dev|sarah'].map(signIn));
const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

for (const [name, query] of Object.entries(QUERIES)) {
  const times = [];
  let failures = 0;
  let next = 0;
  const worker = async () => {
    while (next < total) {
      const n = next++;
      const started = performance.now();
      const response = await fetch(`${API}/graphql`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${tokens[n % tokens.length]}`,
        },
        body: JSON.stringify({ query }),
      });
      const body = await response.json();
      if (body.errors) failures += 1;
      times.push(performance.now() - started);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  times.sort((a, b) => a - b);
  const ms = (p) => `${percentile(times, p).toFixed(0)} ms`.padStart(7);
  console.log(
    `${name.padEnd(28)} p50 ${ms(50)}  p95 ${ms(95)}  p99 ${ms(99)}  failures ${failures}`,
  );
}
