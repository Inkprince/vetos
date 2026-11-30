import { cookieNames, loadWebAuthConfig, safeReturnTo, verifyCsrf } from '@vetos/auth/next';
import { type NextRequest, NextResponse } from 'next/server';

/** Delivers the development gateway's signed event to the API, as Stripe would. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (process.env['PAYMENTS_PROVIDER'] !== 'fake' || process.env['APP_ENV'] === 'production') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const config = loadWebAuthConfig('portal');
  const form = await request.formData();
  const field = (name: string): string => {
    const value = form.get(name);
    return typeof value === 'string' ? value : '';
  };
  if (
    !verifyCsrf(
      config.sessionSecret,
      request.cookies.get(cookieNames(config).csrf)?.value,
      field('csrf'),
    )
  ) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 403 });
  }
  const response = await fetch(`${config.apiUrl}/webhooks/payments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': field('signature') },
    body: field('body'),
  });
  const url = URL.parse(field('returnUrl'));
  const path = url && url.origin === config.baseUrl ? safeReturnTo(url.pathname) : '/invoices';
  return NextResponse.redirect(`${config.baseUrl}${path}${response.ok ? '?paid=1' : ''}`, 303);
}
