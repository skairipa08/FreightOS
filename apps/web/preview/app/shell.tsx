import type { labels } from './data';
import { useState, useRef } from 'react';
import {
  PanelLeft,
  Menu,
  X,
  LayoutGrid,
  Truck,
  Route,
  CalendarDays,
  Users,
  FileText,
  Wallet,
  MapPin,
  Store,
  FlaskConical,
} from 'lucide-react';
export function Shell({ t, children }: { t: typeof labels.tr; children: React.ReactNode }) {
  const [compact, setCompact] = useState(false);
  const menu = useRef<HTMLDialogElement>(null);
  const nav = (
    <>
      <div className="logo">
        <strong>
          F<span>.</span>
        </strong>
        <b>FREIGHTOS</b>
        <button className="mobile" aria-label={t.close} onClick={() => menu.current?.close()}>
          <X />
        </button>
      </div>
      <nav aria-label={t.menu}>
        {(
          [
            [
              [t.overview, LayoutGrid],
              [t.market, Store],
              [t.trips, Truck],
              [t.plan, CalendarDays],
              [t.routes, Route],
            ],
            [
              [t.fleet, MapPin],
              [t.drivers, Users],
              [t.docs, FileText],
              [t.finance, Wallet],
            ],
          ] as const
        ).map((group, i) => (
          <div key={i}>
            <small>{i ? t.management : t.operations}</small>
            {group.map(([k, Icon]) => {
              return (
                <div
                  className="item"
                  key={k}
                  aria-current={k === t.market ? 'page' : undefined}
                  title={k}
                >
                  <Icon />
                  <span>{k}</span>
                </div>
              );
            })}
          </div>
        ))}
      </nav>
      <footer>
        <strong>AD</strong>
        <div>
          Atlas Demo<small>{t.carrier}</small>
        </div>
      </footer>
    </>
  );
  return (
    <div className={compact ? 'shell compact' : 'shell'}>
      <aside>{nav}</aside>
      <dialog className="menu" aria-label={t.menu} ref={menu}>
        {nav}
      </dialog>
      <main>
        <div className="top">
          <button
            className="desktop"
            aria-expanded={!compact}
            aria-label={t.menu}
            onClick={() => setCompact(!compact)}
          >
            <PanelLeft />
          </button>
          <button className="mobile" aria-label={t.menu} onClick={() => menu.current?.showModal()}>
            <Menu />
          </button>
          <h1>{t.market}</h1>
          <span className="demo">
            <FlaskConical />
            {t.demo}
          </span>
        </div>
        {children}
      </main>
    </div>
  );
}
