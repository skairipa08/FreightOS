import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import DemoWorkspace from '@/features/demo-workspace/demo-workspace';
import { demoSections, type DemoSection } from '@/features/demo-workspace/routes';
import '@/components/workspace-sprint-02.css';
import '../../private-workspace/private-workspace.css';

export function generateStaticParams() {
  return Object.keys(demoSections).map(section => ({ section }));
}

export default async function AppPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!Object.hasOwn(demoSections, section)) notFound();
  return <Suspense><DemoWorkspace section={section as DemoSection} /></Suspense>;
}
