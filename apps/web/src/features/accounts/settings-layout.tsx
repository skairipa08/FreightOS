import type { ReactNode } from 'react';

export function SettingsLayout({ children, split = false }: { children: ReactNode; split?: boolean }) {
  return <div className={split ? 'settings-layout settings-layout-split' : 'settings-layout'}>{children}</div>;
}
