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
  cn,
  useToast,
} from '@vetos/ui';
import { formatTime, localDate, titleCase } from '@vetos/utils';
import {
  Armchair,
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
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Tags,
  Users,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { nextVisit, type Visit, useClinicDay } from '@/features/today/waiting-room';
import { Command } from './command';
import { Logo } from './logo';

const POLL_MS = 60_000;

type Item = NavItem & { permission?: Permission; clinic?: boolean };

const SECTIONS: { title?: string; folded?: boolean; items: Item[] }[] = [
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
        href: '/queue',
        label: 'Waiting room',
        icon: Armchair,
        permission: 'appointments:read',
        clinic: true,
      },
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
    folded: true,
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
  counts: { unread: number; waiting: number; emergencies: number },
): NavSection[] {
  return SECTIONS.map(({ title, folded, items }) => ({
    ...(title ? { title } : {}),
    // With nothing else to show, a closed group would leave an empty menu.
    ...(folded && hasClinic ? { folded } : {}),
    items: items
      .filter((i) => (!i.permission || can(i.permission)) && (!i.clinic || hasClinic))
      .filter(
        (i) => i.href !== '/settings/templates' || can('records:write') || can('clinic:manage'),
      )
      .map(({ href, label, icon }) => ({
        href,
        label,
        icon,
        ...(href === '/messages' && counts.unread ? { badge: counts.unread } : {}),
        ...(href === '/queue' && counts.waiting
          ? { badge: counts.waiting, badgeLabel: 'waiting', urgent: counts.emergencies > 0 }
          : {}),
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

/** The next visit, on every page. A vet sees their own; everyone else sees the clinic's. */
function NextUp({ visit }: { visit: Visit | null }) {
  const { timezone, role } = useSession();
  if (!visit) return null;
  const late = new Date(visit.startTime) < new Date();
  return (
    <Link
      href={`/patients/${visit.patient?.id ?? ''}`}
      className="group block rounded-card bg-accent p-4 text-on-accent transition duration-300 ease-out-soft hover:-translate-y-0.5"
    >
      <span className="block text-sm">
        {late ? 'Due' : role === 'vet' ? 'Your next visit' : 'Next visit'}
        <span className="tabular-nums">, {formatTime(visit.startTime, timezone)}</span>
      </span>
      <span className="heading mt-0.5 block text-xl">{visit.patient?.name}</span>
      <span className="block text-sm">
        {[titleCase(visit.type), role === 'vet' ? visit.reason : visit.vet?.fullName]
          .filter(Boolean)
          .join(', ')}
      </span>
    </Link>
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
  const day = useClinicDay(localDate(new Date(), session.timezone));
  const sections = navFor(can, hasClinic, {
    unread: unreadMessages,
    waiting: day.waiting,
    emergencies: day.emergencies,
  });

  return (
    <div className="min-h-dvh lg:flex">
      <Sidebar
        sections={sections}
        pathname={pathname}
        Link={Link}
        brand={
          <Link href="/">
            <Logo />
            <span className="sr-only">, go to Today</span>
          </Link>
        }
        feature={
          <NextUp visit={nextVisit(day.visits, session.role === 'vet' ? session.userId : null)} />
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
        <div className="sticky top-0 z-20 border-b border-line bg-canvas/90 backdrop-blur-md">
          <div className="mx-auto flex min-h-16 max-w-[90rem] items-center gap-3 px-4 sm:px-8">
            <Command sections={sections} />
            {hasClinic && (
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
            )}
            <Avatar name={session.name} className={cn('max-sm:hidden', !hasClinic && 'ml-auto')} />
          </div>
        </div>
        <main id="main" className="mx-auto max-w-[90rem] px-4 pt-8 pb-16 sm:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
