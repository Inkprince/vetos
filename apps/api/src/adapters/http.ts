import { CircuitBreaker } from '@vetos/utils/server';

/** Allowlisted outbound hosts. Nothing a user types can become a server-side request (SSRF). */
const ALLOWED_HOSTS = [
  /^api\.sendgrid\.com$/,
  /^api\.twilio\.com$/,
  /\.salesforce\.com$/,
  /\.auth0\.com$/,
];

export class ProviderClient {
  private readonly circuit: CircuitBreaker;

  constructor(name: string) {
    this.circuit = new CircuitBreaker({ name });
  }

  request(url: string, init: RequestInit): Promise<Response> {
    const { hostname, protocol } = new URL(url);
    if (protocol !== 'https:' || !ALLOWED_HOSTS.some((h) => h.test(hostname))) {
      return Promise.reject(new Error(`Outbound host not allowed: ${hostname}`));
    }
    return this.circuit.run(async () => {
      const response = await fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      // A 4xx is our mistake, not an outage, so it must not open the circuit.
      if (response.status >= 500 || response.status === 429) {
        throw new Error(`${hostname} returned ${response.status}`);
      }
      return response;
    });
  }
}

export async function expectOk(response: Response, provider: string): Promise<Response> {
  if (!response.ok) throw new Error(`${provider} rejected the request: ${response.status}`);
  return response;
}
