'use client';
import { useEffect, useState } from 'react';

const RETRY_MS = 3_000;
const SLOW_MS = 1_500;

/**
 * Says that this is a demonstration, and wakes a host that sleeps when idle. `onAwake` runs if the page was
 * first drawn while it was still asleep.
 */
export function DemoNotice({ healthUrl, onAwake }: { healthUrl: string; onAwake: () => void }) {
  const [state, setState] = useState<'checking' | 'waking' | 'ready'>('checking');
  useEffect(() => {
    let stopped = false;
    let slow = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const showWaking = setTimeout(() => {
      slow = true;
      setState('waking');
    }, SLOW_MS);
    const check = async () => {
      const ready = await fetch(healthUrl, { cache: 'no-store' }).then(
        (r) => r.ok,
        () => false,
      );
      if (stopped) return;
      if (!ready) {
        retry = setTimeout(() => void check(), RETRY_MS);
        return;
      }
      clearTimeout(showWaking);
      setState('ready');
      if (slow) onAwake();
    };
    void check();
    return () => {
      stopped = true;
      clearTimeout(showWaking);
      clearTimeout(retry);
    };
    // Once per page load; a new callback must not start a second check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [healthUrl]);

  return (
    <div className="bg-[#0c1c15] px-4 py-2 text-center text-sm text-[#f0ebe6]">
      <p>
        Demo with made-up data. Anyone can change it, and it resets every day. Please do not enter
        real details.
      </p>
      <p role="status" className={state === 'waking' ? 'mt-1 font-bold text-[#a8e86b]' : 'sr-only'}>
        {state === 'waking'
          ? 'The demo was asleep and is starting. This takes about a minute.'
          : ''}
      </p>
    </div>
  );
}
