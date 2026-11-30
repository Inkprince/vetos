import '../../../libs/ui/test/setup';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { resetNavigation } from './navigation';
import { server } from './server';

vi.mock('next/navigation', async () => (await import('./navigation')).navigationMock);

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  server.resetHandlers();
  resetNavigation();
  vi.useRealTimers();
});
afterAll(() => server.close());
