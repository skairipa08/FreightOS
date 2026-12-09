import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PrivateWorkspace } from '@/features/private-workspace/private-workspace';
import '@/components/workspace-sprint-02.css';
import './private-workspace.css';

export const metadata: Metadata = {
  title: 'Özel çalışma alanı | FreightOS',
  robots: { index: false, follow: false },
};

export default function PrivateWorkspacePage() {
  return <Suspense><PrivateWorkspace /></Suspense>;
}
