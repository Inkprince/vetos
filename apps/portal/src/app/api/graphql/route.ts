import { handleGraphQL, loadWebAuthConfig } from '@vetos/auth/next';
import type { NextRequest } from 'next/server';

export const POST = (request: NextRequest) => handleGraphQL(request, loadWebAuthConfig('portal'));
