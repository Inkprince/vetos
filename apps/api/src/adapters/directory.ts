import type { CrmPort } from '@vetos/jobs';
import { ProviderClient, expectOk } from './http';

interface CachedToken {
  value: string;
  expiresAt: number;
}

/** Client-credentials token, reused until shortly before it expires. */
class ClientCredentials {
  private token: CachedToken | null = null;

  constructor(
    private readonly client: ProviderClient,
    private readonly url: string,
    private readonly body: Record<string, string>,
  ) {}

  async get(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now()) return this.token.value;
    const response = await expectOk(
      await this.client.request(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(this.body),
      }),
      'Token endpoint',
    );
    const json = (await response.json()) as { access_token: string; expires_in?: number };
    this.token = {
      value: json.access_token,
      expiresAt: Date.now() + ((json.expires_in ?? 600) - 60) * 1000,
    };
    return this.token.value;
  }
}

/** Upserts by external id, so a retried sync never creates a second contact. */
export class SalesforceCrmAdapter implements CrmPort {
  private readonly client = new ProviderClient('salesforce');
  private readonly auth: ClientCredentials;

  constructor(
    private readonly instanceUrl: string,
    clientId: string,
    clientSecret: string,
  ) {
    this.auth = new ClientCredentials(this.client, `${instanceUrl}/services/oauth2/token`, {
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    });
  }

  async upsertContact(c: { externalId: string; name: string; clinic: string }): Promise<string> {
    const [first = '', ...rest] = c.name.split(' ');
    const response = await expectOk(
      await this.client.request(
        `${this.instanceUrl}/services/data/v62.0/sobjects/Contact/VetOS_Id__c/${encodeURIComponent(c.externalId)}`,
        {
          method: 'PATCH',
          headers: {
            authorization: `Bearer ${await this.auth.get()}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            FirstName: first,
            LastName: rest.join(' ') || first,
            Department: c.clinic,
          }),
        },
      ),
      'Salesforce',
    );
    if (response.status === 204) return c.externalId;
    return ((await response.json()) as { id: string }).id;
  }
}

export interface IdentityAccount {
  email: string;
  name: string;
  role: string;
  tenantId: string | null;
  orgId: string | null;
}

export interface IdentityProvisionerPort {
  /** Creates the sign-in account and returns the provider's subject, or null when not managed here. */
  provision(account: IdentityAccount): Promise<string | null>;
  deactivate(subject: string): Promise<void>;
}

export class UnmanagedIdentityAdapter implements IdentityProvisionerPort {
  async provision(): Promise<null> {
    return null;
  }
  async deactivate(): Promise<void> {
    // Access is revoked in VetOS itself: inactive users are refused whatever their token says.
  }
}

/** Auth0 Management API. The claims Action in docs/auth0 copies app_metadata into tokens. */
export class Auth0IdentityAdapter implements IdentityProvisionerPort {
  private readonly client = new ProviderClient('auth0');
  private readonly auth: ClientCredentials;

  constructor(
    private readonly domain: string,
    clientId: string,
    clientSecret: string,
  ) {
    this.auth = new ClientCredentials(this.client, `${domain}/oauth/token`, {
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
      audience: `${domain}/api/v2/`,
    });
  }

  private async call(path: string, method: string, body: object): Promise<Response> {
    const response = await this.client.request(`${this.domain}/api/v2/${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await this.auth.get()}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    return expectOk(response, 'Auth0');
  }

  async provision(a: IdentityAccount): Promise<string> {
    const response = await this.call('users', 'POST', {
      connection: 'email',
      email: a.email,
      name: a.name,
      email_verified: false,
      verify_email: true,
      app_metadata: { role: a.role, tenant_id: a.tenantId, org_id: a.orgId },
    });
    return ((await response.json()) as { user_id: string }).user_id;
  }

  async deactivate(subject: string): Promise<void> {
    await this.call(`users/${encodeURIComponent(subject)}`, 'PATCH', { blocked: true });
  }
}
