import type { Metadata } from 'next';
import { PrivateWorkspaceShell } from '@/features/private-workspace/private-workspace-shell';
import { trMessages } from '@/lib/i18n/tr';
import './private-workspace.css';

export const metadata: Metadata = {
  title: trMessages.meta.privateTitle,
  robots: { index: false, follow: false },
};

export default function PrivateWorkspacePage() {
  return <PrivateWorkspaceShell />;
}
