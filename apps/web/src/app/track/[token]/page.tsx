import type { Metadata } from 'next';
import '@/components/workspace-sprint-02.css';
import '@/app/private-workspace/private-workspace.css';
import { TrackingClient } from '../tracking-client';

export const metadata: Metadata = {
  title: 'Tracking | FreightOS',
  robots: { index: false, follow: false },
};

export default async function PublicTrackingTokenPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <TrackingClient token={token} />;
}
