'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { policies } from './catalog';

export function Library() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('Tümü');
  const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı','i');
  const visible = policies.filter(p => (filter === 'Tümü' || p.group === filter) &&
    fold(p.title + ' ' + p.summary).includes(fold(query.trim())));
  return <div className="law-wrap law-index">
    <div className="law-tools">
      <div className="law-filters" role="group" aria-label="Belge kategorileri">
        {['Tümü', ...new Set(policies.map(p => p.group))].map(group =>
          <button key={group} aria-pressed={group === filter} onClick={() => setFilter(group)}>{group}</button>)}
      </div>
      <label className="law-search"><Search size={18}/><input type="search" placeholder="Belge ara" aria-label="Başlık ve özette ara" value={query} onChange={e => setQuery(e.target.value)}/></label>
    </div>
    <div className="law-count" role="status">{visible.length} belge</div>
    <ul>{visible.map(({slug, icon: Icon, title, summary}) =>
      <li key={slug}><Link href={'/legal/' + slug}>
        <span className="law-symbol"><Icon size={23} strokeWidth={1.7}/></span>
        <div><h2>{title}</h2><p>{summary}</p></div>
        <ArrowUpRight className="law-arrow" size={21}/>
      </Link></li>)}</ul>
    {!visible.length && <div className="law-empty"><h2>Eşleşen belge bulunamadı.</h2>
      <button onClick={() => {setQuery('');setFilter('Tümü');}}><X size={16}/> Filtreleri temizle</button></div>}
  </div>;
}
