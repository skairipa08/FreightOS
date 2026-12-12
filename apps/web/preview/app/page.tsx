'use client';
import { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import {
  Bookmark,
  Sun,
  Moon,
  X,
  Search,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Boxes,
  BadgeCheck,
  ArrowRight,
  Building2,
  ArrowDown,
  ArrowUp,
} from 'lucide-react';
import { labels, loads, type Lang, type Freight } from './data';
import { Vehicle } from './vehicle';
import { Shell } from './shell';
const narrow = '(max-width: 1359px)';
function subscribe(fn: () => void) {
  const media = matchMedia(narrow);
  media.addEventListener('change', fn);
  return () => media.removeEventListener('change', fn);
}
function Flag({ code }: { code: string }) {
  return <i className={'flag ' + code} aria-hidden="true" />;
}
export default function Page() {
  const [lang, language] = useState<Lang>('tr');
  const [light, theme] = useState(false);
  const [query, search] = useState('');
  const [expanded, expand] = useState(false);
  const [mode, setMode] = useState('');
  const [status, setStatus] = useState('');
  const [only, tab] = useState(false);
  const [saved, save] = useState(() =>
    loads('tr')
      .filter((x) => x.saved)
      .map((x) => x.id),
  );
  const [sort, order] = useState(0);
  const [id, select] = useState('FR-8419');
  const [drawer, open] = useState(false);
  const small = useSyncExternalStore(
    subscribe,
    () => matchMedia(narrow).matches,
    () => true,
  );
  const modal = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);
  const t = labels[lang];
  const data = loads(lang);
  const filtered = data.filter(
    ({ id, owner, status: s, terms: a }) =>
      (!status || s === status) &&
      (!mode || mode === a.mode) &&
      [
        id,
        owner.name,
        a.originCity,
        a.destinationCity,
        a.category,
        a.equipment,
        a.originCountry,
        a.destinationCountry,
      ]
        .join(' ')
        .toLocaleLowerCase(lang)
        .includes(query.trim().toLocaleLowerCase(lang)),
  );
  const marked = filtered.filter((x) => saved.includes(x.id));
  const rows = only ? marked : filtered;
  if (sort) rows.sort((a, b) => sort * (Number(a.terms.price) - Number(b.terms.price)));
  const current = rows.find((x) => x.id === id);
  const shown = !!current && (!small || drawer);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    const d = modal.current;
    if (small && shown) d?.showModal();
    else d?.close();
  }, [shown, small]);
  function close() {
    modal.current?.close();
    open(false);
    select('');
    (
      document.querySelector<HTMLButtonElement>('.selected .route') ??
      document.querySelector<HTMLButtonElement>('.tabs [aria-pressed=true]')
    )?.focus();
  }
  function reset() {
    setMode('');
    setStatus('');
    search('');
    tab(false);
  }
  function price(x: Freight) {
    return Number(x.terms.price).toLocaleString(lang, {
      style: 'currency',
      currency: x.terms.currency,
      maximumFractionDigits: 0,
    });
  }
  function weight(x: Freight) {
    return (x.terms.weightKg / 1000).toLocaleString(lang) + ' t';
  }
  function state(x: Freight) {
    return <span className={'state ' + x.status}>{t[x.status]}</span>;
  }
  function bookmark(x: Freight) {
    const on = saved.includes(x.id);
    return (
      <button
        className="mark"
        aria-label={(on ? t.remove : t.save) + ' ' + x.id}
        aria-pressed={on}
        title={on ? t.remove : t.save}
        onClick={() => {
          if (only && on) {
            if (id === x.id) close();
            document.querySelector<HTMLButtonElement>('.tabs [aria-pressed=true]')?.focus();
          }
          save(on ? saved.filter((i) => i !== x.id) : [...saved, x.id]);
        }}
      >
        <Bookmark fill={on ? 'currentColor' : 'none'} />
      </button>
    );
  }
  function date(w: Freight['terms']['pickup'], full = false) {
    const start = new Date(w.start),
      end = new Date(w.end);
    // Node and Chromium can use different spaces around the range separator.
    const fmt = new Intl.DateTimeFormat(lang, {
      day: 'numeric',
      month: full ? 'long' : 'short',
      ...(full ? { year: 'numeric' } : {}),
    });
    const multi = w.start.slice(0, 10) !== w.end.slice(0, 10);
    const times = w.start.slice(11, 16) + '–' + w.end.slice(11, 16);
    if (full)
      return multi
        ? fmt.format(start) +
            ' ' +
            w.start.slice(11, 16) +
            ' – ' +
            fmt.format(end) +
            ' ' +
            w.end.slice(11, 16)
        : fmt.format(start) + ' · ' + times;
    return (
      <>
        {multi ? fmt.formatRange(start, end).replace(/\s+/g, ' ') : fmt.format(start)}
        <small>{times}</small>
      </>
    );
  }
  function details(x: Freight) {
    const a = x.terms,
      index = rows.indexOf(x);
    return (
      <section
        ref={panel}
        tabIndex={-1}
        className="panel"
        aria-label={t.details}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      >
        <div className="bar">
          <h2>{t.details}</h2>
          <button title={t.prev} disabled={!index} onClick={() => select(rows[index - 1].id)}>
            <ChevronLeft />
          </button>
          <button
            title={t.next}
            disabled={index === rows.length - 1}
            onClick={() => select(rows[index + 1].id)}
          >
            <ChevronRight />
          </button>
          <button title={t.close} onClick={close}>
            <X />
          </button>
        </div>
        <div className="body">
          <div className="ref" aria-live="polite">
            {x.id}
            {state(x)}
            {bookmark(x)}
          </div>
          <div className="money">
            {price(x)}
            <small>{t.net}</small>
          </div>
          <div className="stops">
            {[a.originCity, a.destinationCity].map((city, i) => {
              const country = i ? a.destinationCountry : a.originCountry;
              return (
                <div key={i}>
                  <small>{i ? t.delivery : t.pickup}</small>
                  <b>
                    <Flag code={country} />
                    {city}, {country}
                  </b>
                  <span>{date(i ? a.delivery : a.pickup, true)}</span>
                </div>
              );
            })}
          </div>
          <Vehicle type={a.mode + ' · ' + weight(x)} />
          <dl>
            {[
              [t.cargo, a.category],
              [t.equipment, a.equipment],
              [t.weight, weight(x)],
              [t.payment, a.paymentDays + ' ' + t.days],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <div className="owner">
            <Building2 />
            <div>
              {x.owner.name}
              <small>
                {x.owner.verified && <BadgeCheck />}
                {x.owner.verified ? t.verified : t.unverified}
              </small>
            </div>
          </div>
        </div>
        <div className="bid">
          <button disabled>
            {t.bid} <ArrowRight />
          </button>
          <small>{t.preview}</small>
        </div>
      </section>
    );
  }
  function filter(
    title: string,
    value: string,
    set: (s: string) => void,
    items: string[],
    translations?: string[],
  ) {
    return (
      <label>
        {title}
        <select value={value} onChange={(e) => set(e.target.value)}>
          <option value="">{t.all}</option>
          {items.map((s, j) => (
            <option key={s} value={s}>
              {translations?.[j] ?? s}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div className={light ? 'light' : 'dark'}>
      <Shell t={t}>
        <div className="tools">
          <select
            value={lang}
            aria-label={t.language}
            onChange={(e) => language(e.target.value as Lang)}
          >
            {['tr', 'en', 'de'].map((l) => (
              <option key={l} value={l}>
                {l.toUpperCase()}
              </option>
            ))}
          </select>
          <button title={t.theme} onClick={() => theme(!light)}>
            {light ? <Moon /> : <Sun />}
          </button>
        </div>
        <div className="workspace">
          <div className="board">
            <div className="tabs">
              {[false, true].map((v, i) => (
                <button key={i} aria-pressed={only === v} onClick={() => tab(v)}>
                  {i ? <Bookmark /> : <Boxes />}
                  {v ? t.saved : t.allLoads}
                  <span aria-live="polite">{v ? marked.length : filtered.length}</span>
                </button>
              ))}
            </div>
            <div className="toolbar">
              <label>
                <Search />
                <input
                  type="search"
                  value={query}
                  aria-label={t.search}
                  placeholder={small ? t.shortSearch : t.search}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
                <SlidersHorizontal />
                {t.filters}
                {(status || mode) && ' (' + [status, mode].filter(Boolean).length + ')'}
                {expanded ? <ChevronUp /> : <ChevronDown />}
              </button>
            </div>
            {expanded && (
              <div className="filters">
                {filter(t.mode, mode, setMode, ['FTL', 'LTL'])}
                {filter(
                  t.status,
                  status,
                  setStatus,
                  ['PUBLISHED', 'RESERVED', 'PAUSED'],
                  [t.PUBLISHED, t.RESERVED, t.PAUSED],
                )}
                <button onClick={reset}>{t.reset}</button>
              </div>
            )}
            <div className="list">
              <table>
                <thead>
                  <tr>
                    {[t.route, t.equipment, t.pickup, t.delivery, t.shipper, t.rate].map((k) => (
                      <th
                        key={k}
                        aria-sort={
                          k === t.rate
                            ? sort === 1
                              ? 'ascending'
                              : sort
                                ? 'descending'
                                : 'none'
                            : undefined
                        }
                      >
                        {k === t.rate ? (
                          <button onClick={() => order(sort === -1 ? 1 : -1)}>
                            {k}
                            {sort === 1 ? <ArrowUp /> : <ArrowDown />}
                          </button>
                        ) : (
                          k
                        )}
                      </th>
                    ))}
                    <th aria-label={t.save} />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => {
                    const a = x.terms;
                    return (
                      <tr
                        key={x.id}
                        className={shown && id === x.id ? 'selected' : ''}
                        onClick={(e) => {
                          if ((e.target as Element).closest('.mark')) return;
                          select(x.id);
                          open(true);
                          if (!small && e.detail === 0)
                            requestAnimationFrame(() => panel.current?.focus());
                        }}
                      >
                        <td>
                          <button className="route" aria-pressed={shown && id === x.id}>
                            {[a.originCity, a.destinationCity].map((city, i) => {
                              const c = i ? a.destinationCountry : a.originCountry;
                              return (
                                <span key={i}>
                                  <Flag code={c} />
                                  {city}
                                  <em>{c}</em>
                                </span>
                              );
                            })}
                          </button>
                        </td>
                        <td>
                          <small className="when">{t.equipment}</small>
                          {a.equipment}
                          <small>
                            {a.mode} · {weight(x)}
                          </small>
                        </td>
                        <td>
                          <small className="when">{t.pickup}</small>
                          {date(a.pickup)}
                        </td>
                        <td>
                          <small className="when">{t.delivery}</small>
                          {date(a.delivery)}
                        </td>
                        <td>
                          <span className="company" title={x.owner.name}>
                            {x.owner.name}
                          </span>
                          {state(x)}
                        </td>
                        <td>{price(x)}</td>
                        <td>{bookmark(x)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!rows.length && (
                <div className="empty">
                  {t.empty}
                  <button onClick={reset}>{t.reset}</button>
                </div>
              )}
            </div>
            <div className="summary">
              {t.loads} · {rows.length}
              <span>{t.local}</span>
            </div>
          </div>
          {current && !small && details(current)}
          <dialog className="drawer" ref={modal} aria-label={t.details} onCancel={close}>
            {current && small && details(current)}
          </dialog>
        </div>
      </Shell>
    </div>
  );
}
