'use client';
import { useSession } from '@vetos/auth/react';
import { MessageThreadsDocument, csrfToken } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import {
  Button,
  type NavSection,
  Sheet,
  ThemeToggle,
  activeHref,
  buttonClass,
  cn,
} from '@vetos/ui';
import {
  CalendarCheck,
  CalendarPlus,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  PawPrint,
  Receipt,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { Logo } from './logo';

const ITEMS = [
  { href: '/home', label: 'Home', icon: Home },
  { href: '/pets', label: 'Pets', icon: PawPrint },
  { href: '/appointments', label: 'Appointments', icon: CalendarCheck },
  { href: '/invoices', label: 'Invoices', icon: Receipt },
  { href: '/messages', label: 'Messages', icon: MessageSquare },
  { href: '/profile', label: 'My details', icon: UserRound },
];

function SignOut() {
  const [csrf, setCsrf] = useState('');
  useEffect(() => setCsrf(csrfToken(document.cookie, 'portal')), []);
  return (
    <form method="post" action="/api/auth/logout">
      <input type="hidden" name="csrf" value={csrf} />
      <Button
        type="submit"
        variant="ghost"
        size="sm"
        icon={<LogOut aria-hidden className="size-4" />}
      >
        Sign out
      </Button>
    </form>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { name, tenantName } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const threads = useGqlQuery(
    MessageThreadsDocument,
    { pagination: { first: 50 } },
    { refetchInterval: 60_000 },
  );
  const unread =
    threads.data?.messageThreads.edges.reduce((n, e) => n + e.node.unreadCount, 0) ?? 0;
  const sections: NavSection[] = [{ items: ITEMS }];
  const current = activeHref(pathname, sections);

  const links = (onNavigate?: () => void, stacked = false) =>
    ITEMS.map(({ href, label, icon: Icon }) => (
      <li key={href}>
        <Link
          href={href}
          aria-current={href === current ? 'page' : undefined}
          {...(onNavigate ? { onClick: onNavigate } : {})}
          className={cn(
            'inline-flex min-h-10 items-center gap-2 rounded-full px-4 transition duration-300 ease-out-soft',
            stacked && 'flex w-full gap-3',
            href === current ? 'bg-brand font-semibold text-on-brand' : 'hover:bg-surface-2',
          )}
        >
          {stacked && <Icon aria-hidden className="size-5" />}
          {label}
          {href === '/messages' && unread > 0 && (
            <span className="rounded-full bg-accent px-2 text-sm font-bold text-on-accent">
              <span aria-hidden>{unread}</span>
              <span className="sr-only">{`${unread} unread`}</span>
            </span>
          )}
        </Link>
      </li>
    ));

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-line bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/home" className="flex min-w-0 items-center">
            <Logo compact />
            <span className="ml-3 hidden text-ink-2 sm:inline">{tenantName}</span>
          </Link>
          <div className="flex items-center gap-2">
            <Link href="/book" className={buttonClass('primary', 'sm', 'whitespace-nowrap')}>
              <CalendarPlus aria-hidden className="size-4" />
              Book a visit
            </Link>
            <Button
              variant="secondary"
              size="sm"
              className="lg:hidden"
              icon={<Menu aria-hidden className="size-5" />}
              aria-expanded={open}
              onClick={() => setOpen(true)}
            >
              Menu
            </Button>
          </div>
        </div>
        <nav aria-label="Main" className="mx-auto hidden max-w-6xl px-2 pb-3 lg:block">
          <ul className="flex flex-wrap items-center gap-1">
            {links()}
            <li className="ml-auto flex">
              <ThemeToggle />
              <SignOut />
            </li>
          </ul>
        </nav>
      </header>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Menu"
        className="w-[min(22rem,100vw)]"
      >
        <nav aria-label="Main">
          <ul className="flex flex-col gap-1">{links(() => setOpen(false), true)}</ul>
        </nav>
        <div className="mt-6 border-t border-line pt-4">
          <p className="mb-2 font-semibold">{name}</p>
          <div className="-ml-3 flex flex-wrap">
            <ThemeToggle />
            <SignOut />
          </div>
        </div>
      </Sheet>
      <main id="main" className="mx-auto max-w-6xl px-4 py-8">
        {children}
      </main>
    </>
  );
}
