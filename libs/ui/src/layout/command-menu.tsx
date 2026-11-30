'use client';
import { Search } from 'lucide-react';
import {
  type ComponentType,
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { cn } from '../cn';

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
}

const never = () => () => undefined;
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * One field for finding a record or jumping to a page, opened by its button or by Command-K (Ctrl-K).
 * The caller owns the query, so it decides what to search and when.
 */
export function CommandMenu({
  label,
  placeholder,
  query,
  onQuery,
  items,
  loading = false,
  onChoose,
  className,
}: {
  label: string;
  placeholder: string;
  query: string;
  onQuery: (query: string) => void;
  items: readonly CommandItem[];
  loading?: boolean;
  onChoose: (item: CommandItem) => void;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const mac = useSyncExternalStore(never, isMac, () => false);
  const at = Math.min(active, Math.max(items.length - 1, 0));
  const current = items[at];

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey)) return;
      // Another dialog is asking something; do not open on top of it.
      if (document.querySelector('dialog[open]') && !dialog.current?.open) return;
      e.preventDefault();
      setOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, at, id]);

  const close = () => {
    setOpen(false);
    setActive(0);
    onQuery('');
  };
  const choose = (item: CommandItem | undefined) => {
    if (!item) return;
    close();
    onChoose(item);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive(Math.max(0, Math.min(at + step, items.length - 1)));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(current);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-keyshortcuts="Meta+K Control+K"
        className={cn(
          'flex min-h-10 min-w-0 items-center gap-3 rounded-full border border-line-strong bg-surface pr-2 pl-4 text-left text-ink-2 transition duration-300 ease-out-soft hover:text-ink',
          className,
        )}
      >
        <Search aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <kbd
          aria-hidden
          className="rounded-full bg-surface-2 px-2.5 py-0.5 font-sans text-sm max-sm:hidden"
        >
          {mac ? '⌘ K' : 'Ctrl K'}
        </kbd>
      </button>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- clicking the backdrop; Escape is native */}
      <dialog
        ref={dialog}
        aria-label={label}
        onClose={close}
        onClick={(e) => {
          if (e.target === dialog.current) close();
        }}
        className="mx-auto mt-[12vh] w-[min(40rem,calc(100vw-2rem))] overflow-hidden rounded-card border border-line bg-surface p-0 text-ink shadow-overlay"
      >
        {open && (
          <div className="flex max-h-[70vh] flex-col">
            <div className="flex items-center gap-3 border-b border-line px-5">
              <Search aria-hidden className="size-5 shrink-0 text-ink-2" />
              <input
                type="search"
                role="combobox"
                aria-label={label}
                aria-expanded="true"
                aria-controls={`${id}-list`}
                aria-autocomplete="list"
                aria-activedescendant={current ? `${id}-${at}` : undefined}
                autoComplete="off"
                spellCheck={false}
                // eslint-disable-next-line jsx-a11y/no-autofocus -- the dialog exists to be typed into
                autoFocus
                value={query}
                placeholder={placeholder}
                onChange={(e) => {
                  setActive(0);
                  onQuery(e.target.value);
                }}
                onKeyDown={onKeyDown}
                className="min-h-15 w-full bg-transparent text-lg outline-none placeholder:text-ink-2"
              />
            </div>
            <div className="min-h-0 overflow-y-auto p-2">
              <p
                role="status"
                className={cn('px-3 py-4 text-ink-2', items.length > 0 && 'sr-only')}
              >
                {loading
                  ? 'Searching'
                  : items.length === 0
                    ? `Nothing matches “${query.trim()}”.`
                    : `${items.length} ${items.length === 1 ? 'result' : 'results'}`}
              </p>
              <div id={`${id}-list`} role="listbox" aria-label="Results">
                {items.map((item, i) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.id} role="presentation">
                      {items[i - 1]?.group !== item.group && (
                        <div
                          role="presentation"
                          className="px-3 pt-3 pb-1 text-sm font-medium text-ink-2"
                        >
                          {item.group}
                        </div>
                      )}
                      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- focus stays in the field; arrows and Enter work there */}
                      <div
                        id={`${id}-${i}`}
                        role="option"
                        aria-selected={i === at}
                        onMouseMove={() => setActive(i)}
                        onClick={() => choose(item)}
                        className={cn(
                          'flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-3',
                          i === at && 'bg-brand text-on-brand',
                        )}
                      >
                        <Icon className="size-5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                        {item.hint && (
                          <span
                            className={cn(
                              'truncate text-sm',
                              i === at ? 'opacity-90' : 'text-ink-2',
                            )}
                          >
                            {item.hint}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
