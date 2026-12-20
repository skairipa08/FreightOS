import type { Metadata } from 'next';
import { DriverPortalClient } from '../driver-client';

export const metadata: Metadata = {
  title: 'Sürücü Portalı | FreightOS',
  robots: { index: false, follow: false },
};

export default async function DriverPortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <DriverPortalClient token={token} />;
}
