// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Can, type ClientSession, SessionProvider, useSession } from './index';

afterEach(cleanup);
const session: ClientSession = {
  userId: 'u',
  name: 'Dr James',
  role: 'vet',
  permissions: ['records:write'],
  tenantId: 't',
  tenantName: 'Bondi',
  timezone: 'Australia/Sydney',
  orgId: 'o',
};

describe('session context', () => {
  it('shows only permitted controls', () => {
    render(
      <SessionProvider session={session}>
        <Can permission="records:write">write</Can>
        <Can permission="billing:read" fallback="hidden">
          billing
        </Can>
      </SessionProvider>,
    );
    expect(screen.getByText(/write/)).toBeTruthy();
    expect(screen.queryByText(/billing/)).toBeNull();
    expect(screen.getByText(/hidden/)).toBeTruthy();
  });

  it('fails loudly outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Bare = () => <p>{useSession().name}</p>;
    expect(() => render(<Bare />)).toThrow('SessionProvider');
  });
});
