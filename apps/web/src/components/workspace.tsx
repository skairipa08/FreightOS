'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { appNav, initialFreight, type Freight } from '@/lib/demo';
import { browserDemoFreight } from '@/features/marketplace/services/demo-freight';
import { Dashboard } from '@/features/dashboard/dashboard';
import { Marketplace } from '@/features/marketplace/marketplace';
import { ListingForm } from '@/features/marketplace/components/listing-form';
import { DetailPanel } from '@/features/marketplace/components/detail-panel';
import { AppSidebar } from '@/components/shell/app-sidebar';
import { AppHeader } from '@/components/shell/app-header';
import { CommandPalette } from '@/components/shell/command-palette';
import { useI18n } from '@/components/i18n-provider';
import { Button } from '@/components/ui/button';
import './workspace-sprint-02.css';

export default function Workspace({ section }: { section: string }) {
  const reduce = useReducedMotion();
  const { t, interpolate } = useI18n();
  const [freight, setFreight] = useState<Freight[]>(initialFreight);
  const [ready, setReady] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [theme, setTheme] = useState('dark');
  const [selected, setSelected] = useState<Freight | null>(null);
  const [form, setForm] = useState(false);
  const [palette, setPalette] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFreight(browserDemoFreight.read());
      try {
        setTheme(localStorage.getItem('freightos-theme') || 'dark');
      } catch {
        // ignore storage access errors
      }
      setReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPalette((value) => !value);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const persist = (items: Freight[]) => {
    setFreight(items);
    setSaveError(!browserDemoFreight.save(items));
  };

  const navLabels = t.nav as Record<string, string>;
  const fallbackTitle = appNav.find(([key]) => key === section)?.[1] || section;
  const heading = navLabels[section] || fallbackTitle;
  const market = section === 'marketplace';
  const overview = section === 'overview';
  const shipments = section === 'shipments';
  const description = overview
    ? t.workspace.descriptions.overview
    : market
      ? t.workspace.descriptions.marketplace
      : shipments
        ? t.workspace.descriptions.shipments
        : t.workspace.descriptions.planned;

  return (
    <div className={`workspace ${theme} s2-workspace`} data-ready={ready ? 'true' : 'false'}>
      {mobile && (
        <button
          className="mobile-scrim"
          aria-label={t.workspace.closeNavigation}
          onClick={() => setMobile(false)}
        />
      )}
      <AppSidebar
        section={section}
        theme={theme}
        collapsed={collapsed}
        mobile={mobile}
        onCollapse={() => setCollapsed(!collapsed)}
        onNavigate={() => setMobile(false)}
        onTheme={() => {
          const next = theme === 'dark' ? 'light' : 'dark';
          setTheme(next);
          try {
            localStorage.setItem('freightos-theme', next);
          } catch {
            // ignore storage access errors
          }
        }}
      />
      <div className="main-area">
        <AppHeader
          heading={heading}
          mobile={mobile}
          notifications={notifications}
          onMobile={() => setMobile(!mobile)}
          onSearch={() => setPalette(true)}
          onNotifications={() => setNotifications(!notifications)}
        />
        <motion.main
          className="app-content"
          key={section}
          initial={reduce ? false : { opacity: 0.7, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduce ? 0 : 0.18 }}
        >
          {saveError && (
            <div role="alert" className="save-error">
              {t.workspace.saveError}
            </div>
          )}
          <div className="content-heading">
            <div>
              <div className="section-index">
                {interpolate(t.workspace.sectionIndexPrefix, {
                  section: heading.toLocaleUpperCase('tr-TR'),
                })}
              </div>
              <h1>{heading}</h1>
              <p>{description}</p>
            </div>
            {market && (
              <Button
                onClick={() => {
                  setSelected(null);
                  setForm(true);
                }}
              >
                <Plus size={17} /> {t.workspace.newListing}
              </Button>
            )}
          </div>
          {overview ? (
            <Dashboard freight={freight} select={setSelected} />
          ) : market || shipments ? (
            <Marketplace freight={freight} select={setSelected} />
          ) : (
            <div className="panel planned-panel">
              <div className="section-index">{t.workspace.plannedCapability}</div>
              <h2>{interpolate(t.workspace.roadmapTitle, { section: heading })}</h2>
              <p>{t.workspace.roadmapBody}</p>
              <Link href="/app/overview">{t.workspace.returnToOverview}</Link>
            </div>
          )}
        </motion.main>
      </div>
      {selected && !form && (
        <DetailPanel
          item={selected}
          close={() => setSelected(null)}
          changeStatus={(status) => {
            const next = { ...selected, status };
            persist(freight.map((item) => (item.id === selected.id ? next : item)));
            setSelected(next);
          }}
          edit={() => setForm(true)}
          canEdit={market}
        />
      )}
      {form && (
        <ListingForm
          initial={selected}
          close={() => setForm(false)}
          save={(item) => {
            persist(
              selected
                ? freight.map((value) => (value.id === selected.id ? item : value))
                : [item, ...freight],
            );
            setForm(false);
            setSelected(null);
          }}
        />
      )}
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </div>
  );
}
