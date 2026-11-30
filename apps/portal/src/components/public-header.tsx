import { buttonClass } from '@vetos/ui';
import Link from 'next/link';
import { Logo } from './logo';

export function PublicHeader() {
  return (
    <header className="bg-canvas">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-5">
        <Link href="/">
          <Logo />
          <span className="sr-only">, home</span>
        </Link>
        <Link href="/login" className={buttonClass('secondary', 'sm')}>
          Sign in
        </Link>
      </div>
    </header>
  );
}
