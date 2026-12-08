import type { ReactNode } from 'react';

export function StatusBadge({ children, muted = false, className = 'private-status' }: {
  children: ReactNode; muted?: boolean; className?: string;
}) {
  return <span className={className} data-muted={muted || undefined}>{children}</span>;
}

export function Toast({ children }: { children: ReactNode }) {
  return <p className="private-toast" role="status">{children}</p>;
}
