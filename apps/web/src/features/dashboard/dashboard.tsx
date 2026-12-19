'use client';

import Link from 'next/link';
import { ArrowUpRight, Bell, Package, Truck, Wallet } from 'lucide-react';
import { FreightTable } from '@/features/marketplace/components/freight-table';
import { useI18n } from '@/components/i18n-provider';
import type { Freight } from '@/lib/demo';

export function Dashboard({
  freight,
  select,
}: {
  freight: Freight[];
  select: (item: Freight) => void;
}) {
  const { t, formatCurrency, interpolate } = useI18n();
  const open = freight.filter((item) => item.status === 'Open').length;
  const transit = freight.filter((item) => item.status === 'In transit').length;
  const matched = freight.filter((item) => item.status === 'Matched').length;
  const totalRate = freight.reduce((sum, item) => sum + item.price, 0);

  return (
    <div className="s2-dashboard">
      <div className="s2-dispatch-strip" aria-label={t.dashboard.summaryAria}>
        <div>
          <span>{t.dashboard.openRequests}</span>
          <strong>{open}</strong>
          <small>{t.dashboard.sampleListings}</small>
        </div>
        <div>
          <span>{t.dashboard.inTransit}</span>
          <strong>{transit}</strong>
          <small>{t.dashboard.localStatusOnly}</small>
        </div>
        <div>
          <span>{t.dashboard.matched}</span>
          <strong>{matched}</strong>
          <small>{t.dashboard.demoStatus}</small>
        </div>
        <div>
          <span>{t.dashboard.listedRates}</span>
          <strong>{formatCurrency(totalRate)}</strong>
          <small>{t.dashboard.sumOfSampleRates}</small>
        </div>
      </div>
      <div className="s2-dispatch-grid">
        <section className="panel s2-operation-panel">
          <div className="panel-heading">
            <div>
              <h2>{t.dashboard.corridorBoard}</h2>
              <p>{t.dashboard.corridorSubtitle}</p>
            </div>
            <span className="s2-panel-tag">{t.dashboard.demoDataTag}</span>
          </div>
          <div className="s2-corridor-rows">
            {freight.slice(0, 4).map((item, index) => (
              <div className="s2-corridor-row" key={item.id}>
                <span className="s2-corridor-index">{String(index + 1).padStart(2, '0')}</span>
                <div>
                  <strong>{item.origin}</strong>
                  <span>→</span>
                  <strong>{item.destination}</strong>
                </div>
                <span className={`status ${item.status.toLowerCase().replace(' ', '-')}`}>
                  {t.status[item.status]}
                </span>
              </div>
            ))}
          </div>
          <p className="s2-corridor-disclaimer">{t.dashboard.corridorDisclaimer}</p>
        </section>
        <section className="panel s2-signal-panel">
          <div className="panel-heading">
            <div>
              <h2>{t.dashboard.attentionQueue}</h2>
              <p>{t.dashboard.attentionSubtitle}</p>
            </div>
            <Bell size={17} />
          </div>
          <div className="s2-signal-item">
            <Package size={17} />
            <div>
              <strong>
                {interpolate(
                  open === 1 ? t.dashboard.openLoadSingular : t.dashboard.openLoadPlural,
                  { count: open },
                )}
              </strong>
              <small>{t.dashboard.reviewSampleListings}</small>
            </div>
          </div>
          <div className="s2-signal-item">
            <Truck size={17} />
            <div>
              <strong>{t.dashboard.fleetPlanned}</strong>
              <small>{t.dashboard.vehicleDataNotConnected}</small>
            </div>
          </div>
          <div className="s2-signal-item">
            <Wallet size={17} />
            <div>
              <strong>{t.dashboard.costPlanned}</strong>
              <small>{t.dashboard.ratesNotProfit}</small>
            </div>
          </div>
        </section>
      </div>
      <section className="panel activity-panel s2-listings-panel">
        <div className="panel-heading">
          <div>
            <h2>{t.dashboard.freightOnBoard}</h2>
            <p>{interpolate(t.dashboard.localDemoCount, { count: freight.length })}</p>
          </div>
          <Link href="/app/marketplace">
            {t.dashboard.viewMarketplace} <ArrowUpRight size={16} />
          </Link>
        </div>
        <FreightTable items={freight.slice(0, 4)} select={select} />
      </section>
    </div>
  );
}
