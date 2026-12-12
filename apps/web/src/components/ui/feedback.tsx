import type { ReactNode } from 'react';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export function StatusBadge({ children, muted = false, tone, className = 'private-status' }: {
  children: ReactNode; muted?: boolean; tone?: StatusTone; className?: string;
}) {
  return (
    <span
      className={className}
      data-muted={muted || undefined}
      data-tone={tone ?? (muted ? 'neutral' : undefined)}
    >
      {children}
    </span>
  );
}

export function SourceTag({ kind, children }: {
  kind: 'actual' | 'estimate' | 'scenario' | 'fixture';
  children: ReactNode;
}) {
  return <span className="fos-source-tag" data-kind={kind}>{children}</span>;
}

export function Toast({ children }: { children: ReactNode }) {
  return <p className="private-toast" role="status">{children}</p>;
}
