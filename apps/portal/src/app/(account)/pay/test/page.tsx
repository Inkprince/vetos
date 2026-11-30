import { Alert, Button, Card, PageHeader } from '@vetos/ui';
import { formatMoney } from '@vetos/utils';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { cookieNames, loadWebAuthConfig } from '@vetos/auth/next';

export const metadata = { title: 'Test payment' };

/** Stands in for Stripe Checkout in development. It does not exist when a real provider is set. */
export default async function TestPaymentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  if (process.env['PAYMENTS_PROVIDER'] !== 'fake') notFound();
  const { body = '', signature = '', returnUrl = '' } = await searchParams;
  let amount = 0;
  try {
    amount = Number((JSON.parse(body) as { amountCents?: unknown }).amountCents) || 0;
  } catch {
    notFound();
  }
  const csrf = (await cookies()).get(cookieNames(loadWebAuthConfig('portal')).csrf)?.value ?? '';
  return (
    <div className="max-w-md">
      <PageHeader title="Test payment" />
      <Alert tone="warn" className="mb-6">
        No money moves. This page replaces the card form on this computer only.
      </Alert>
      <Card>
        <p className="mb-5 text-3xl font-bold">{formatMoney(amount)}</p>
        <form method="post" action="/api/test-payment">
          <input type="hidden" name="csrf" value={csrf} />
          <input type="hidden" name="body" value={body} />
          <input type="hidden" name="signature" value={signature} />
          <input type="hidden" name="returnUrl" value={returnUrl} />
          <Button type="submit">Pay now</Button>
        </form>
      </Card>
    </div>
  );
}
