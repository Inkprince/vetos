import type { ReactNode } from 'react';
import { StickerDefs } from '@/components/marketing/stickers';
import './marketing.css';

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mk">
      <StickerDefs />
      {children}
    </div>
  );
}
