'use client';
import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../primitives/button';
import { THEME_KEY as KEY } from './theme-script';

export type Theme = 'light' | 'dark';

export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => {
    setTheme(document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light');
  }, []);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <Button
      variant="ghost"
      size="sm"
      className={className}
      icon={
        next === 'dark' ? (
          <Moon aria-hidden className="size-4" />
        ) : (
          <Sun aria-hidden className="size-4" />
        )
      }
      onClick={() => {
        document.documentElement.dataset['theme'] = next;
        try {
          localStorage.setItem(KEY, next);
        } catch {
          // Private browsing: the choice lasts for this page only.
        }
        setTheme(next);
      }}
    >
      {next === 'dark' ? 'Dark mode' : 'Light mode'}
    </Button>
  );
}
