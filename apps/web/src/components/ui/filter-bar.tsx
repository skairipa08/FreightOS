import type { ReactNode } from 'react';

export function FilterBar({ children, className = 'filter-bar' }: { children: ReactNode; className?: string }) {
  return <div className={className}>{children}</div>;
}
