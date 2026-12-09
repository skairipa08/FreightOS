'use client';

import Link from 'next/link';
import { Moon, PanelLeftClose, PanelLeftOpen, Sun } from 'lucide-react';
import { appNav } from '@/lib/demo';
import { Sidebar } from './app-shell';
import { icons, navTranslations } from './navigation';

export function AppSidebar({ section, language, theme, collapsed, mobile, onCollapse, onNavigate, onTheme }: {
  section: string; language: string; theme: string; collapsed: boolean; mobile: boolean;
  onCollapse: () => void; onNavigate: () => void; onTheme: () => void;
}) {
  return <Sidebar label="Workspace navigation" collapsed={collapsed} mobile={mobile}
    brandAction={<button aria-label="Toggle sidebar" onClick={onCollapse}>{collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}</button>}
    context={!collapsed && <div className="workspace-switch"><span className="avatar">N</span><div><b>Northline Logistics</b><small>Demo workspace</small></div></div>}
    footer={<>
      {!collapsed && <p>DEMO ENVIRONMENT<br /><small>Data stored in this browser</small></p>}
      <button aria-label="Toggle theme" onClick={onTheme}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        {!collapsed && <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>}
      </button>
    </>}>
    {appNav.map(([key, label], index) => {
      const Icon = icons[index];
      return <Link key={key} href={`/app/${key}`} className={key === section ? 'active' : ''} aria-current={key === section ? 'page' : undefined}
        title={label} onClick={onNavigate}><Icon size={17} />{!collapsed && <span>{navTranslations[language]?.[label] || label}</span>}</Link>;
    })}
  </Sidebar>;
}
