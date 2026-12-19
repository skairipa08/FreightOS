'use client';

import Link from 'next/link';
import { Moon, PanelLeftClose, PanelLeftOpen, Sun } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { appNav } from '@/lib/demo';
import { useI18n } from '@/components/i18n-provider';
import { icons } from './navigation';

export function AppSidebar({
  section,
  theme,
  collapsed,
  mobile,
  onCollapse,
  onNavigate,
  onTheme,
}: {
  section: string;
  theme: string;
  collapsed: boolean;
  mobile: boolean;
  onCollapse: () => void;
  onNavigate: () => void;
  onTheme: () => void;
}) {
  const reduce = useReducedMotion();
  const { t } = useI18n();
  const navLabels = t.nav as Record<string, string>;

  return (
    <motion.aside
      className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobile ? 'mobile-open' : ''}`}
      aria-label={t.workspace.workspaceNavAria}
      animate={reduce ? undefined : { width: collapsed ? 66 : 244 }}
      transition={{ duration: 0.2 }}
    >
      <div className="side-head">
        <Link className="side-brand" href="/">
          <span>F<span>.</span></span>
          {!collapsed && <b>{t.common.brandName}</b>}
        </Link>
        <button aria-label={t.workspace.toggleSidebar} onClick={onCollapse}>
          {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>
      {!collapsed && (
        <div className="workspace-switch">
          <span className="avatar">N</span>
          <div>
            <b>Northline Logistics</b>
            <small>{t.workspace.workspaceSwitchSubtitle}</small>
          </div>
        </div>
      )}
      <div className="nav-label">{t.workspace.navSectionLabel}</div>
      <nav className="side-nav">
        {appNav.map(([key, fallbackLabel], index) => {
          const Icon = icons[index];
          const label = navLabels[key] || fallbackLabel;
          return (
            <Link
              key={key}
              href={`/app/${key}`}
              className={key === section ? 'active' : ''}
              aria-current={key === section ? 'page' : undefined}
              title={label}
              onClick={onNavigate}
            >
              <Icon size={17} />
              {!collapsed && <span>{label}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="side-bottom">
        {!collapsed && (
          <p>
            {t.workspace.demoEnvLabel}
            <br />
            <small>{t.workspace.demoEnvNote}</small>
          </p>
        )}
        <button aria-label={t.workspace.toggleTheme} onClick={onTheme}>
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}{' '}
          {!collapsed && (
            <span>{theme === 'dark' ? t.workspace.lightMode : t.workspace.darkMode}</span>
          )}
        </button>
      </div>
    </motion.aside>
  );
}
