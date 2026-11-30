import { randomUUID } from 'node:crypto';
import { hmacSign, hmacVerify } from '@vetos/utils/server';
import Stripe from 'stripe';

export interface CheckoutRequest {
  tenantId: string;
  invoiceId: string;
  invoiceNumber: string;
  amountCents: number;
  currency: string;
  returnUrl: string;
}

export interface PaymentEvent {
  id: string;
  tenantId: string;
  invoiceId: string;
  amountCents: number;
  reference: string;
}

export interface PaymentGatewayPort {
  readonly provider: string;
  createCheckout(request: CheckoutRequest): Promise<{ url: string }>;
  /** Verifies the signature. Throws when invalid; returns null for events that are not payments. */
  parseWebhook(rawBody: Buffer, signature: string): PaymentEvent | null;
}

export class StripePaymentAdapter implements PaymentGatewayPort {
  readonly provider = 'stripe';
  private readonly stripe: Stripe;

  constructor(
    secretKey: string,
    private readonly webhookSecret: string,
  ) {
    this.stripe = new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 10_000 });
  }

  async createCheckout(r: CheckoutRequest): Promise<{ url: string }> {
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: 'payment',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: r.currency.toLowerCase(),
              unit_amount: r.amountCents,
              product_data: { name: `Invoice ${r.invoiceNumber}` },
            },
          },
        ],
        // Metadata carries ids only, no personal data.
        metadata: { tenantId: r.tenantId, invoiceId: r.invoiceId },
        success_url: `${r.returnUrl}?paid=1`,
        cancel_url: r.returnUrl,
      },
      {
        idempotencyKey: `checkout-${r.invoiceId}-${r.amountCents}-${Math.floor(Date.now() / 300_000)}`,
      },
    );
    if (!session.url) throw new Error('Stripe returned no checkout URL');
    return { url: session.url };
  }

  parseWebhook(rawBody: Buffer, signature: string): PaymentEvent | null {
    const event = this.stripe.webhooks.constructEvent(rawBody, signature, this.webhookSecret);
    if (
      event.type !== 'checkout.session.completed' &&
      event.type !== 'checkout.session.async_payment_succeeded'
    ) {
      return null;
    }
    const session = event.data.object;
    const { tenantId, invoiceId } = session.metadata ?? {};
    if (session.payment_status !== 'paid' || !tenantId || !invoiceId || !session.amount_total)
      return null;
    return {
      id: event.id,
      tenantId,
      invoiceId,
      amountCents: session.amount_total,
      reference: session.id,
    };
  }
}

/** Development gateway: its checkout page lives in the portal and posts a signed webhook back. */
export class FakePaymentAdapter implements PaymentGatewayPort {
  readonly provider = 'fake';

  constructor(
    private readonly portalUrl: string,
    private readonly secret: string,
  ) {}

  async createCheckout(r: CheckoutRequest): Promise<{ url: string }> {
    const body = JSON.stringify({
      id: `fake_${randomUUID()}`,
      tenantId: r.tenantId,
      invoiceId: r.invoiceId,
      amountCents: r.amountCents,
      reference: `fake-${r.invoiceNumber}`,
    });
    const query = new URLSearchParams({
      body,
      signature: hmacSign(this.secret, body),
      returnUrl: r.returnUrl,
    });
    return { url: `${this.portalUrl}/pay/test?${query}` };
  }

  parseWebhook(rawBody: Buffer, signature: string): PaymentEvent | null {
    const body = rawBody.toString('utf8');
    if (!hmacVerify(this.secret, body, signature)) throw new Error('Invalid signature');
    return JSON.parse(body) as PaymentEvent;
  }
}
