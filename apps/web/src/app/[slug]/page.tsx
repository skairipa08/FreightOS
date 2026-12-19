import { notFound } from 'next/navigation';
import { InteriorPageContent } from '@/components/interior-page-content';
import { trMessages } from '@/lib/i18n/tr';
import '../sprint-02.css';
import './interior.css';

export function generateStaticParams() {
  return Object.keys(trMessages.interior.pages).map((slug) => ({ slug }));
}

export default async function Content({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!(slug in trMessages.interior.pages)) notFound();
  return <InteriorPageContent slug={slug} />;
}
