import {
  handleCallback,
  handleLogin,
  handleLogout,
  handleSelectClinic,
  loadWebAuthConfig,
} from '@vetos/auth/next';
import { type NextRequest, NextResponse } from 'next/server';

type Context = { params: Promise<{ action: string }> };
const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

export async function GET(request: NextRequest, { params }: Context) {
  const config = loadWebAuthConfig('web');
  switch ((await params).action) {
    case 'login':
      return handleLogin(request, config);
    case 'callback':
      return handleCallback(request, config);
    default:
      return notFound();
  }
}

export async function POST(request: NextRequest, { params }: Context) {
  const config = loadWebAuthConfig('web');
  switch ((await params).action) {
    case 'logout':
      return handleLogout(request, config);
    case 'clinic':
      return handleSelectClinic(request, config);
    default:
      return notFound();
  }
}
