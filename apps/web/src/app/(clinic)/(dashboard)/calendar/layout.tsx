import type { ReactNode } from 'react';

/** The panel slot shows an appointment over the calendar without losing the calendar's place. */
export default function CalendarLayout({
  children,
  panel,
}: {
  children: ReactNode;
  panel: ReactNode;
}) {
  return (
    <>
      {children}
      {panel}
    </>
  );
}
