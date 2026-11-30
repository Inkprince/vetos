import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Button,
  ConfirmDialog,
  Modal,
  PageHeader,
  Sheet,
  Sidebar,
  SkipLink,
  TabGroup,
  ThemeToggle,
  ToastProvider,
  activeHref,
  themeScript,
  useToast,
} from '../index';

const Icon = () => <svg />;
const sections = [
  {
    items: [
      { href: '/', label: 'Today', icon: Icon },
      { href: '/messages', label: 'Messages', icon: Icon, badge: 3 },
    ],
  },
  {
    title: 'Settings',
    items: [
      { href: '/settings', label: 'Clinic', icon: Icon },
      { href: '/settings/jobs', label: 'Jobs', icon: Icon },
    ],
  },
];
const Link = ({ href, children, ...rest }: any) => (
  <a
    href={href}
    {...rest}
    onClick={(e) => {
      e.preventDefault();
      rest.onClick?.();
    }}
  >
    {children}
  </a>
);

describe('navigation', () => {
  it('marks only the most specific page', () => {
    expect(activeHref('/settings/jobs', sections)).toBe('/settings/jobs');
    expect(activeHref('/settings/staff', sections)).toBe('/settings');
    expect(activeHref('/elsewhere', sections)).toBeNull();
    render(
      <Sidebar
        sections={sections}
        pathname="/settings/jobs"
        Link={Link}
        brand="VetOS"
        footer="Sam"
      />,
    );
    const current = screen.getAllByRole('link', { current: 'page' });
    expect(current.map((l) => l.textContent)).toEqual(['Jobs']);
    expect(screen.getByRole('link', { name: /Messages\s*3 unread/ })).toBeInTheDocument();
  });

  it('opens the same menu on small screens and closes it on navigation', async () => {
    render(<Sidebar sections={sections} pathname="/" Link={Link} brand="VetOS" />);
    await userEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const dialog = screen.getByRole('dialog', { name: 'Menu' });
    await userEvent.click(within(dialog).getByRole('link', { name: 'Clinic' }));
    expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull();
  });

  it('gives a page one heading and a skip link', () => {
    render(
      <>
        <SkipLink />
        <PageHeader
          title="Patients"
          description="All animals"
          back={<a href="/">Back</a>}
          actions={<Button>Add</Button>}
        />
      </>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Patients' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute(
      'href',
      '#main',
    );
  });
});

describe('tabs', () => {
  const Tabs = () => {
    const [v, set] = useState('a');
    return (
      <TabGroup
        label="Patient"
        value={v}
        onChange={set}
        tabs={[
          { id: 'a', label: 'History', content: 'one' },
          { id: 'b', label: 'Files', content: 'two' },
          { id: 'c', label: 'Labs', content: 'three' },
        ]}
      />
    );
  };

  it('moves with the arrow keys, Home and End, and wraps', async () => {
    render(<Tabs />);
    await userEvent.click(screen.getByRole('tab', { name: 'History' }));
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Labs' })).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Labs' })).toHaveTextContent('three');
    await userEvent.keyboard('{Home}{ArrowRight}x');
    expect(screen.getByRole('tab', { name: 'Files', selected: true })).toBeInTheDocument();
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Labs', selected: true })).toBeInTheDocument();
  });
});

describe('overlays', () => {
  it('opens, closes from the button, Escape and backdrop', async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal open onClose={onClose} title="Book" description="Choose a time" footer="foot">
        Body
      </Modal>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Book' });
    expect(dialog).toHaveAccessibleDescription('Choose a time');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    act(() => void dialog.dispatchEvent(new Event('cancel', { cancelable: true })));
    await userEvent.click(dialog);
    await userEvent.click(screen.getByText('Body'));
    expect(onClose).toHaveBeenCalledTimes(3);
    rerender(
      <Modal open={false} onClose={onClose} title="Book">
        Body
      </Modal>,
    );
    expect(screen.queryByText('Body')).toBeNull();
  });

  it('confirms before acting', async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Void invoice?"
        message="This cannot be undone."
        confirmLabel="Void invoice"
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Go back' }));
    await userEvent.click(screen.getByRole('button', { name: 'Void invoice' }));
    expect([onConfirm.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
  });

  it('renders a sheet', () => {
    render(
      <Sheet open onClose={() => undefined} title="Details">
        Hello
      </Sheet>,
    );
    expect(screen.getByRole('dialog', { name: 'Details' })).toHaveTextContent('Hello');
  });
});

describe('toasts', () => {
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => void vi.useRealTimers());
  const Trigger = () => {
    const toast = useToast();
    return (
      <>
        <Button onClick={() => toast.success('Saved')}>ok</Button>
        <Button onClick={() => toast.error('Failed')}>no</Button>
      </>
    );
  };

  it('clears success by itself and keeps errors until dismissed', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(
      <ToastProvider durationMs={1000}>
        <Trigger />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'ok' }));
    await user.click(screen.getByRole('button', { name: 'no' }));
    expect(screen.getByText('Saved')).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(1500));
    expect(screen.queryByText('Saved')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Failed')).toBeNull();
  });

  it('needs its provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Trigger />)).toThrow('ToastProvider');
  });
});

describe('theme', () => {
  it('switches, remembers, and applies before paint', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(store.get('vetos-theme')).toBe('dark');
    delete document.documentElement.dataset['theme'];
    store.clear();
    new Function(themeScript)();
    expect(document.documentElement.dataset['theme']).toBe('dark');
    vi.unstubAllGlobals();
  });
});
