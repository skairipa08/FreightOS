import { readFile } from 'node:fs/promises';
import path from 'node:path';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { compiler } from 'markdown-to-jsx';
import { policies } from '../catalog';
import { PrintButton } from '../print-button';

type Props = { params: Promise<{ policy: string }> };
export const dynamicParams = false;
export function generateStaticParams() {
  return policies.map(p => ({policy: p.slug}));
}
async function documentFor({params}: Props) {
  const {policy} = await params;
  return policies.find(p => p.slug === policy) ?? notFound();
}
export async function generateMetadata(props: Props) {
  return {title: (await documentFor(props)).title + ' · FreightOS'};
}

export default async function Policy(props: Props) {
  const item = await documentFor(props);
  const source = await readFile(path.resolve(process.cwd(), '../../docs/legal/policies/tr', item.file + '.md'), 'utf8');
  const body = source.replaceAll('\r','').replace(/^# .*?\n+> .*?\n/, '')
    .replace(/\]\(([^)]+)\.md\)/g, (_, file: string) => {
      const target = policies.find(p => p.file === file);
      if (!target) throw new Error('Unlisted legal link: ' + file);
      return '](/legal/' + target.slug + ')';
    });
  const sections = body.split(/^## /m);
  const lead = sections.shift()?.trim();
  const headings = sections.map(section => section.split('\n')[0]);
  const render = (text: string) => compiler(text, {disableParsingRawHTML: true, forceBlock: true,
    overrides: {table: {component: ({children}: {children: React.ReactNode}) =>
      <div className="law-scroll" role="region" aria-label="Veri tablosu" tabIndex={0}><table>{children}</table></div>}}});
  const next = policies[policies.indexOf(item) + 1];
  return <>
    <div className="law-banner law-detail"><div className="law-wrap">
      <Link href="/legal"><ArrowLeft size={16}/> Yasal belgeler</Link>
      <h1>{item.title}</h1>
      <div className="law-status"><strong>Yürürlükte olmayan taslak</strong> TR-0.2 · 16 Aralık 2026</div>
    </div></div>
    <div className="law-wrap law-reader">
      <aside><nav aria-label="Bu sayfada"><h2>Bu sayfada</h2>
        {headings.map((h,i) => <a key={h} href={'#bolum-'+(i+1)}>{h}</a>)}
      </nav><PrintButton /></aside>
      <article>
        {lead && render(lead)}
        {sections.map((section,i) => <section id={'bolum-'+(i+1)} key={headings[i]}>
          <h2>{headings[i]}</h2>{render(section.slice(headings[i].length).trim())}
        </section>)}
        <Link className="law-next" href={next ? '/legal/'+next.slug : '/legal'}>{next?.title ?? 'Tüm yasal belgeler'}<ArrowRight size={18}/></Link>
      </article>
    </div>
  </>;
}
