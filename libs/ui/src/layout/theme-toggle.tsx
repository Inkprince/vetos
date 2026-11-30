'use client';
import { Moon, Sun, SunMoon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../primitives/button';
import { THEME_KEY as KEY } from './theme-script';

export type Theme = 'light' | 'dark';
type Choice = Theme | 'system';

const NEXT: Record<Choice, Choice> = { light: 'dark', dark: 'system', system: 'light' };
const LABEL: Record<Choice, string> = {
  light: 'Light mode',
  dark: 'Dark mode',
  system: 'Match device',
};
const ICON = { light: Sun, dark: Moon, system: SunMoon };
const DARK = '(prefers-color-scheme: dark)';

const deviceTheme = (): Theme => (window.matchMedia(DARK).matches ? 'dark' : 'light');
const resolve = (choice: Choice): Theme => (choice === 'system' ? deviceTheme() : choice);

const paint = (choice: Choice) => {
  document.documentElement.dataset['theme'] = resolve(choice);
};

const read = (): Choice => {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === 'dark' || stored === 'system' ? stored : 'light';
  } catch {
    return 'light';
  }
};

/** Light unless the person chooses dark, or to match the device. The page repaints in a circle grown from the button. */
export function ThemeToggle({ className }: { className?: string }) {
  const [choice, setChoice] = useState<Choice>('light');
  const button = useRef<HTMLSpanElement>(null);
  useEffect(() => setChoice(read()), []);
  useEffect(() => {
    if (choice !== 'system') return;
    const query = window.matchMedia(DARK);
    const follow = () => paint('system');
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, [choice]);

  const next = NEXT[choice];
  const Icon = ICON[next];

  const choose = () => {
    const changes = resolve(next) !== document.documentElement.dataset['theme'];
    const commit = () => {
      paint(next);
      flushSync(() => setChoice(next));
    };
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Private browsing: the choice lasts for this page only.
    }
    const box = button.current?.getBoundingClientRect();
    if (
      !changes ||
      !box ||
      !('startViewTransition' in document) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      commit();
      return;
    }
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const root = document.documentElement;
    root.classList.add('theme-reveal');
    const transition = document.startViewTransition(commit);
    transition.ready
      .then(() =>
        root.animate(
          {
            clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`],
          },
          {
            duration: 600,
            easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        ),
      )
      // The theme has changed either way; only the animation was skipped.
      .catch(() => undefined);
    void transition.finished.finally(() => root.classList.remove('theme-reveal'));
  };

  return (
    <span ref={button} className={className}>
      <Button
        variant="ghost"
        size="sm"
        icon={<Icon aria-hidden className="size-4" />}
        onClick={choose}
      >
        {LABEL[next]}
      </Button>
    </span>
  );
}
