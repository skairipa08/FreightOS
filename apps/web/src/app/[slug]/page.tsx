import { notFound } from 'next/navigation';
import { InteriorPage } from '@/features/marketing/interior-page';
import '../sprint-02.css';
import './interior.css';

const INTERIOR_SLUGS = [
  'platform',
  'solutions',
  'marketplace',
  'fleet-management',
  'route-intelligence',
  'financial-intelligence',
  'live-tracking',
  'about',
  'contact',
] as const;

export function generateStaticParams() {
  return INTERIOR_SLUGS.map(slug => ({ slug }));
}

export default async function Content({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!(INTERIOR_SLUGS as readonly string[]).includes(slug)) notFound();
  return <InteriorPage slug={slug} />;
}
