'use client';
import { Menu } from 'lucide-react';
import {
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
  useId,
  useRef,
  useState,
} from 'react';
import { cn } from '../cn';
import { Button } from '../primitives/button';
import { Sheet } from './overlays';

export function PageHeader({
  title,
  description,
  actions,
  back,
  className,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn('mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3', className)}
    >
      <div className="min-w-0">
        {back && <div className="mb-1">{back}</div>}
        <h1 className="display text-3xl break-words sm:text-4xl">{title}</h1>
        {description && <div className="mt-1 text-ink-2">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
    </header>
  );
}

export interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  badge?: number;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export type LinkComponent = ComponentType<{
  href: string;
  className?: string;
  children: ReactNode;
  'aria-current'?: 'page' | undefined;
  onClick?: () => void;
}>;

/** The longest matching href wins, so /settings/jobs does not also light up /settings. */
export function activeHref(pathname: string, sections: readonly NavSection[]): string | null {
  const matches = sections
    .flatMap((s) => s.items)
    .map((i) => i.href)
    .filter((h) => pathname === h || (h !== '/' && pathname.startsWith(`${h}/`)));
  return matches.sort((a, b) => b.length - a.length)[0] ?? null;
}

function NavList({
  sections,
  pathname,
  Link,
  onNavigate,
}: {
  sections: readonly NavSection[];
  pathname: string;
  Link: LinkComponent;
  onNavigate?: () => void;
}) {
  const current = activeHref(pathname, sections);
  return (
    <div className="flex flex-col gap-5">
      {sections.map((section, index) => (
        <div key={section.title ?? index}>
          {section.title && (
            <h2 className="px-4 pb-2 text-sm font-medium text-ink-2">{section.title}</h2>
          )}
          <ul className="flex flex-col gap-0.5">
            {section.items.map(({ href, label, icon: Icon, badge }) => {
              const active = href === current;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    {...(onNavigate ? { onClick: onNavigate } : {})}
                    className={cn(
                      'flex min-h-11 items-center gap-3 rounded-full px-4 transition duration-300 ease-out-soft',
                      active
                        ? 'bg-brand font-semibold text-on-brand'
                        : 'text-ink hover:translate-x-0.5 hover:bg-surface-2',
                    )}
                  >
                    <Icon className="size-5 shrink-0" />
                    <span className="flex-1">{label}</span>
                    {badge ? (
                      <span className="rounded-full bg-accent px-2 text-sm font-bold text-on-accent">
                        <span aria-hidden>{badge}</span>
                        <span className="sr-only">{`${badge} unread`}</span>
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Fixed on wide screens; behind a labelled Menu button on narrow ones. */
export function Sidebar({
  sections,
  pathname,
  Link,
  brand,
  footer,
  className,
}: {
  sections: readonly NavSection[];
  pathname: string;
  Link: LinkComponent;
  brand: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2 lg:hidden">
        {brand}
        <Button
          variant="secondary"
          size="sm"
          icon={<Menu aria-hidden className="size-5" />}
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          Menu
        </Button>
      </div>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Menu"
        className="w-[min(22rem,100vw)]"
      >
        <nav aria-label="Main">
          <NavList {...{ sections, pathname, Link }} onNavigate={() => setOpen(false)} />
        </nav>
        {footer && <div className="mt-6 border-t border-line pt-4">{footer}</div>}
      </Sheet>
      <aside
        className={cn(
          'sticky top-0 hidden h-dvh w-[16.5rem] shrink-0 flex-col border-r border-line bg-canvas lg:flex',
          className,
        )}
      >
        <div className="px-6 pt-7 pb-6">{brand}</div>
        <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
          <NavList {...{ sections, pathname, Link }} />
        </nav>
        {footer && <div className="border-t border-line p-5">{footer}</div>}
      </aside>
    </>
  );
}

export interface TabItem {
  id: string;
  label: string;
  content: ReactNode;
}

/** Arrow keys move between tabs, as the ARIA tabs pattern expects. */
export function TabGroup({
  tabs,
  label,
  value,
  onChange,
  className,
}: {
  tabs: readonly TabItem[];
  label: string;
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const id = useId();
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const current = tabs.find((t) => t.id === value) ?? tabs[0];

  const onKeyDown = (e: KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.id === current?.id);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    if (!next) return;
    onChange(next.id);
    refs.current.get(next.id)?.focus();
  };

  return (
    <div className={className}>
      <div className="-mx-1 overflow-x-auto px-1">
        <div
          role="tablist"
          tabIndex={-1}
          aria-label={label}
          onKeyDown={onKeyDown}
          className="flex min-w-max gap-1 border-b border-line"
        >
          {tabs.map((t) => {
            const selected = t.id === current?.id;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  if (el) refs.current.set(t.id, el);
                  else refs.current.delete(t.id);
                }}
                type="button"
                role="tab"
                id={`${id}-${t.id}-tab`}
                aria-selected={selected}
                aria-controls={`${id}-${t.id}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onChange(t.id)}
                className={cn(
                  '-mb-px min-h-11 border-b-2 px-3 font-semibold whitespace-nowrap',
                  selected
                    ? 'border-brand text-ink'
                    : 'border-transparent text-ink-2 hover:text-ink',
                )}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>
      {current && (
        <div
          role="tabpanel"
          id={`${id}-${current.id}-panel`}
          aria-labelledby={`${id}-${current.id}-tab`}
          tabIndex={0}
          className="pt-5"
        >
          {current.content}
        </div>
      )}
    </div>
  );
}

export function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only z-50 rounded-control bg-brand px-4 py-2 font-semibold text-on-brand focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
    >
      Skip to main content
    </a>
  );
}
