import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Button,
  CommandMenu,
  DemoNotice,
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
  const store = new Map<string, string>();
  let deviceDark = false;
  let reduced = false;
  let changed: () => void = () => undefined;
  beforeEach(() => {
    store.clear();
    deviceDark = false;
    reduced = false;
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches: media.includes('reduced-motion') ? reduced : deviceDark,
      addEventListener: (_: string, f: () => void) => (changed = f),
      removeEventListener: () => undefined,
    }));
    document.documentElement.dataset['theme'] = 'light';
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.documentElement.dataset['theme'];
    Reflect.deleteProperty(document, 'startViewTransition');
  });
  const theme = () => document.documentElement.dataset['theme'];

  it('goes dark, then follows the device, then light, and remembers', async () => {
    render(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
    expect([theme(), store.get('vetos-theme')]).toEqual(['dark', 'dark']);
    await userEvent.click(screen.getByRole('button', { name: 'Match device' }));
    expect([theme(), store.get('vetos-theme')]).toEqual(['light', 'system']);
    deviceDark = true;
    act(() => changed());
    expect(theme()).toBe('dark');
    await userEvent.click(screen.getByRole('button', { name: 'Light mode' }));
    expect([theme(), store.get('vetos-theme')]).toEqual(['light', 'light']);
  });

  it('is light before paint unless the person chose otherwise', () => {
    const before = (stored?: string) => {
      store.clear();
      if (stored) store.set('vetos-theme', stored);
      new Function(themeScript)();
      return theme();
    };
    deviceDark = true;
    expect([before(), before('light'), before('dark'), before('system')]).toEqual([
      'light',
      'light',
      'dark',
      'dark',
    ]);
    deviceDark = false;
    expect(before('system')).toBe('light');
  });

  it('grows the new theme from the button, unless motion is reduced', async () => {
    const animate = vi.fn();
    document.documentElement.animate = animate;
    const start = vi.fn((f: () => void) => {
      f();
      return { ready: Promise.resolve(), finished: Promise.resolve() };
    });
    Object.assign(document, { startViewTransition: start });
    render(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
    expect(theme()).toBe('dark');
    expect(animate).toHaveBeenCalledOnce();
    expect(document.documentElement).not.toHaveClass('theme-reveal');
    reduced = true;
    await userEvent.click(screen.getByRole('button', { name: 'Match device' }));
    expect(theme()).toBe('light');
    expect(start).toHaveBeenCalledOnce();
  });

  it('still switches when storage is blocked', async () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    render(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
    expect(theme()).toBe('dark');
  });
});

describe('DemoNotice', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it('wakes a sleeping host, says so, and tells the page when it is up', async () => {
    vi.useFakeTimers();
    const awake = vi.fn();
    const answers = [Promise.reject(new Error('asleep')), Promise.resolve({ ok: false })];
    vi.stubGlobal('fetch', () => answers.shift() ?? Promise.resolve({ ok: true }));
    render(<DemoNotice healthUrl="http://api.test/health" onAwake={awake} />);
    expect(screen.getByText(/made-up data/)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1_600));
    expect(screen.getByRole('status')).toHaveTextContent('starting');
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(awake).toHaveBeenCalledOnce();
  });
  it('stays quiet when the host is already up', async () => {
    const awake = vi.fn();
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true }));
    const { unmount } = render(<DemoNotice healthUrl="x" onAwake={awake} />);
    await act(async () => undefined);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(awake).not.toHaveBeenCalled();
    unmount();
  });
});

describe('CommandMenu', () => {
  const items = ['Today', 'Roster', 'Reports'].map((label) => ({
    id: label,
    group: 'Go to',
    label,
    href: `/${label}`,
    icon: Icon,
  }));
  const setup = (over: Partial<Parameters<typeof CommandMenu>[0]> = {}) => {
    const props = {
      label: 'Find',
      placeholder: 'x',
      query: '',
      onQuery: vi.fn(),
      onChoose: vi.fn(),
      items,
      ...over,
    };
    render(<CommandMenu {...props} />);
    return props;
  };

  it('opens, moves and chooses from the keyboard', async () => {
    const props = setup();
    await userEvent.keyboard('{Meta>}k{/Meta}');
    const field = screen.getByRole('combobox', { name: 'Find' });
    await userEvent.type(field, '{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}');
    const option = screen.getByRole('option', { name: 'Roster' });
    expect(option).toHaveAttribute('aria-selected', 'true');
    expect(field).toHaveAttribute('aria-activedescendant', option.id);
    await userEvent.keyboard('{Enter}');
    expect(props.onChoose).toHaveBeenCalledWith(items[1]);
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('closes on its shortcut and on the backdrop, clearing the query', async () => {
    const props = setup();
    await userEvent.keyboard('{Control>}k{/Control}');
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(screen.queryByRole('combobox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Find/ }));
    await userEvent.click(screen.getByRole('dialog', { name: 'Find' }));
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(props.onQuery).toHaveBeenCalledWith('');
  });

  it('follows the pointer, and says when it is searching or finds nothing', async () => {
    const props = setup({ items: [], query: ' zz ' });
    await userEvent.click(screen.getByRole('button', { name: /Find/ }));
    expect(screen.getByRole('status')).toHaveTextContent('Nothing matches “zz”.');
    await userEvent.keyboard('{Enter}');
    expect(props.onChoose).not.toHaveBeenCalled();
    cleanup();
    setup({ loading: true });
    await userEvent.click(screen.getByRole('button', { name: /Find/ }));
    expect(screen.getByRole('status')).toHaveTextContent('Searching');
    await userEvent.hover(screen.getByRole('option', { name: 'Reports' }));
    expect(screen.getByRole('option', { name: 'Reports' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('never opens on top of another dialog', async () => {
    render(
      <Modal open onClose={() => undefined} title="Busy">
        x
      </Modal>,
    );
    setup();
    await userEvent.keyboard('{Control>}k{/Control}');
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
