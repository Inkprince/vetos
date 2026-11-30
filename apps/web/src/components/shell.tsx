'use client';
import { type Permission, ROLE_LABELS } from '@vetos/auth';
import { useCan, useSession } from '@vetos/auth/react';
import { MessageThreadsDocument, NotificationsDocument, csrfToken } from '@vetos/graphql-schema';
import { useGqlQuery } from '@vetos/graphql-schema/react';
import {
  Avatar,
  Button,
  type NavItem,
  type NavSection,
  Select,
  Sidebar,
  ThemeToggle,
  useToast,
} from '@vetos/ui';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ClipboardList,
  Clock3,
  FileText,
  LogOut,
  MessageSquare,
  PawPrint,
  Receipt,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Tags,
  Users,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { Logo } from './logo';

const POLL_MS = 60_000;

type Item = NavItem & { permission?: Permission; clinic?: boolean };

const SECTIONS: { title?: string; items: Item[] }[] = [
  {
    title: 'Group',
    items: [
      { href: '/group', label: 'Group dashboard', icon: BarChart3, permission: 'reports:group' },
      { href: '/group/clinics', label: 'Clinics', icon: Building2, permission: 'org:manage' },
      {
        href: '/group/policies',
        label: 'Group policies',
        icon: SlidersHorizontal,
        permission: 'org:manage',
      },
      {
        href: '/platform',
        label: 'Organisations',
        icon: ShieldCheck,
        permission: 'platform:manage',
      },
    ],
  },
  {
    title: 'Clinic',
    items: [
      { href: '/', label: 'Today', icon: Sun, permission: 'appointments:read', clinic: true },
      {
        href: '/calendar',
        label: 'Calendar',
        icon: CalendarDays,
        permission: 'appointments:read',
        clinic: true,
      },
      {
        href: '/patients',
        label: 'Patients',
        icon: PawPrint,
        permission: 'patients:read',
        clinic: true,
      },
      {
        href: '/billing',
        label: 'Billing',
        icon: Receipt,
        permission: 'billing:read',
        clinic: true,
      },
      {
        href: '/messages',
        label: 'Messages',
        icon: MessageSquare,
        permission: 'messages:read',
        clinic: true,
      },
      { href: '/roster', label: 'Roster', icon: Clock3, permission: 'roster:read', clinic: true },
      {
        href: '/reports',
        label: 'Reports',
        icon: FileText,
        permission: 'reports:read',
        clinic: true,
      },
    ],
  },
  {
    title: 'Settings',
    items: [
      {
        href: '/settings',
        label: 'Clinic settings',
        icon: Settings,
        permission: 'clinic:manage',
        clinic: true,
      },
      {
        href: '/settings/staff',
        label: 'Staff',
        icon: Users,
        permission: 'staff:manage',
        clinic: true,
      },
      {
        href: '/settings/prices',
        label: 'Price list',
        icon: Tags,
        permission: 'catalogue:manage',
        clinic: true,
      },
      {
        href: '/settings/templates',
        label: 'Treatment templates',
        icon: ClipboardList,
        permission: 'records:read',
        clinic: true,
      },
      {
        href: '/settings/audit',
        label: 'Audit trail',
        icon: ScrollText,
        permission: 'audit:read',
        clinic: true,
      },
      {
        href: '/settings/jobs',
        label: 'Background jobs',
        icon: Wrench,
        permission: 'jobs:manage',
        clinic: true,
      },
      { href: '/settings/notifications', label: 'My notifications', icon: Bell, clinic: true },
      { href: '/settings/security', label: 'My sign-ins', icon: ShieldCheck },
    ],
  },
];

/** Only destinations this person can open. Nurses never see a link that ends in "no access". */
export function navFor(
  can: (p: Permission) => boolean,
  hasClinic: boolean,
  unread: number,
): NavSection[] {
  return SECTIONS.map(({ title, items }) => ({
    ...(title ? { title } : {}),
    items: items
      .filter((i) => (!i.permission || can(i.permission)) && (!i.clinic || hasClinic))
      .filter(
        (i) => i.href !== '/settings/templates' || can('records:write') || can('clinic:manage'),
      )
      .map(({ href, label, icon }) => ({
        href,
        label,
        icon,
        ...(href === '/messages' && unread ? { badge: unread } : {}),
      })),
  })).filter((s) => s.items.length > 0);
}

export function ClinicSwitcher({ clinics }: { clinics: readonly { id: string; name: string }[] }) {
  const { tenantId, role } = useSession();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const group = role === 'group_admin' || role === 'super_admin';
  if (clinics.length < 2 && !group) return null;

  const choose = async (clinicId: string) => {
    setPending(true);
    const response = await fetch('/api/auth/clinic', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken(document.cookie, 'web'),
      },
      body: JSON.stringify({ clinicId }),
    }).catch(() => null);
    if (response?.ok) {
      // A full load: nothing cached for one clinic may survive into another.
      window.location.assign(clinicId || !group ? '/' : '/group');
      return;
    }
    setPending(false);
    toast.error('The clinic could not be changed. Please try again.');
  };

  return (
    <Select
      label="Clinic"
      value={tenantId ?? ''}
      disabled={pending}
      onChange={(e) => void choose(e.target.value)}
      {...(group ? { placeholder: 'All clinics' } : {})}
      options={clinics.map((c) => ({ value: c.id, label: c.name }))}
    />
  );
}

/** Vets look up a patient more than they do anything else, so it is one field on every page. */
function PatientSearch() {
  const router = useRouter();
  return (
    <search className="min-w-0 max-w-md flex-1">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const q = new FormData(e.currentTarget).get('q');
          router.push(
            `/patients?${new URLSearchParams({ q: typeof q === 'string' ? q.trim() : '' })}`,
          );
        }}
        className="relative"
      >
        <label htmlFor="global-search" className="sr-only">
          Find a patient
        </label>
        <Search
          aria-hidden
          className="absolute top-1/2 left-4 size-4 -translate-y-1/2 text-ink-2"
        />
        <input
          id="global-search"
          name="q"
          type="search"
          placeholder="Find a patient"
          className="min-h-10 w-full rounded-full border border-line-strong bg-surface pr-4 pl-10 text-ink placeholder:text-ink-2"
        />
      </form>
    </search>
  );
}

function SignOut() {
  const [csrf, setCsrf] = useState('');
  useEffect(() => setCsrf(csrfToken(document.cookie, 'web')), []);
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

export function Shell({
  clinics,
  children,
}: {
  clinics: readonly { id: string; name: string }[];
  children: ReactNode;
}) {
  const session = useSession();
  const can = useCan();
  const pathname = usePathname();
  const hasClinic = session.tenantId !== null;
  const notifications = useGqlQuery(
    NotificationsDocument,
    { pagination: { first: 20 } },
    { enabled: hasClinic, refetchInterval: POLL_MS },
  );
  const threads = useGqlQuery(
    MessageThreadsDocument,
    { pagination: { first: 50 } },
    { enabled: hasClinic && can('messages:read'), refetchInterval: POLL_MS },
  );
  const unreadMessages =
    threads.data?.messageThreads.edges.reduce((n, e) => n + e.node.unreadCount, 0) ?? 0;
  const unread = notifications.data?.unreadNotificationCount ?? 0;

  return (
    <div className="min-h-dvh lg:flex">
      <Sidebar
        sections={navFor(can, hasClinic, unreadMessages)}
        pathname={pathname}
        Link={Link}
        brand={
          <Link href="/">
            <Logo />
            <span className="sr-only">, go to Today</span>
          </Link>
        }
        footer={
          <div className="flex flex-col gap-3">
            <ClinicSwitcher clinics={clinics} />
            <div>
              <p className="font-semibold">{session.name}</p>
              <p className="text-sm text-ink-2">
                {ROLE_LABELS[session.role]}
                {session.tenantName ? `, ${session.tenantName}` : ''}
              </p>
            </div>
            <div className="-ml-3 flex flex-wrap">
              <ThemeToggle />
              <SignOut />
            </div>
          </div>
        }
      />
      <div className="min-w-0 flex-1">
        {hasClinic && (
          <div className="sticky top-0 z-20 border-b border-line bg-canvas/90 backdrop-blur-md">
            <div className="mx-auto flex min-h-16 max-w-[90rem] items-center gap-3 px-4 sm:px-8">
              {can('patients:read') && <PatientSearch />}
              <Link
                href="/notifications"
                className="ml-auto inline-flex min-h-10 items-center gap-2 rounded-full bg-surface-2 px-4 text-sm font-semibold transition duration-300 ease-out-soft hover:bg-line"
              >
                <Bell aria-hidden className="size-4" />
                <span className="max-sm:sr-only">Notifications</span>
                {unread > 0 && (
                  <span className="rounded-full bg-accent px-2 font-bold text-on-accent">
                    <span aria-hidden>{unread}</span>
                    <span className="sr-only">{`${unread} unread`}</span>
                  </span>
                )}
              </Link>
              <Avatar name={session.name} className="max-sm:hidden" />
            </div>
          </div>
        )}
        <main id="main" className="mx-auto max-w-[90rem] px-4 pt-8 pb-16 sm:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
