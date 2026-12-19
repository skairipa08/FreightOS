'use client';

import { Bell, Menu, Search } from 'lucide-react';
import { useI18n } from '@/components/i18n-provider';
import { LanguageSwitcher } from '@/components/language-switcher';

export function AppHeader({
  heading,
  mobile,
  notifications,
  onMobile,
  onSearch,
  onNotifications,
}: {
  heading: string;
  mobile: boolean;
  notifications: boolean;
  onMobile: () => void;
  onSearch: () => void;
  onNotifications: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <header className="app-header">
        <button
          className="mobile-menu"
          aria-label={mobile ? t.workspace.closeNavigation : t.workspace.openNavigation}
          aria-expanded={mobile}
          onClick={onMobile}
        >
          <Menu size={20} />
        </button>
        <div className="breadcrumbs">
          {t.workspace.breadcrumbRoot} <span>/</span> <strong>{heading}</strong>
        </div>
        <div className="app-tools">
          <button
            className="global-search"
            aria-label={t.workspace.searchPagesAria}
            onClick={onSearch}
          >
            <Search size={16} />
            <span>{t.workspace.searchPagesPlaceholder}</span>
            <kbd>⌘ K</kbd>
          </button>
          <button
            className="notifications-btn"
            aria-label={t.workspace.notificationsAria}
            aria-expanded={notifications}
            onClick={onNotifications}
          >
            <Bell size={19} />
          </button>
          <LanguageSwitcher />
          <span className="user-avatar" title={t.workspace.demoUserTitle}>JD</span>
        </div>
      </header>
      {notifications && (
        <div className="notification-pop">
          <b>{t.workspace.notificationsTitle}</b>
          <p>{t.workspace.noLiveNotifications}</p>
        </div>
      )}
    </>
  );
}
