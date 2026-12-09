'use client';

import { Bell, Menu, Search } from 'lucide-react';
import { Breadcrumbs, HeaderBar } from './app-shell';

export function AppHeader({ heading, language, mobile, notifications, onMobile, onSearch, onNotifications, onLanguage }: {
  heading: string; language: string; mobile: boolean; notifications: boolean;
  onMobile: () => void; onSearch: () => void; onNotifications: () => void; onLanguage: (value: string) => void;
}) {
  return <>
    <HeaderBar leading={<button className="mobile-menu" aria-label={mobile ? 'Close navigation' : 'Open navigation'} aria-expanded={mobile} onClick={onMobile}><Menu size={20} /></button>}
      actions={<>
        <button className="global-search" aria-label="Search pages" onClick={onSearch}><Search size={16} /><span>Search pages...</span><kbd>⌘ K</kbd></button>
        <button aria-label="Notifications" aria-expanded={notifications} onClick={onNotifications}><Bell size={19} /></button>
        <select aria-label="Language" value={language} onChange={event => onLanguage(event.target.value)}>
          <option value="en">English</option><option value="tr">Türkçe</option><option value="de">Deutsch</option>
        </select>
        <span className="user-avatar" title="Demo user">JD</span>
      </>}>
      <Breadcrumbs workspace="Workspace" page={heading} />
    </HeaderBar>
    {notifications && <div className="notification-pop"><b>Notifications</b><p>No live notifications. This is a demo workspace.</p></div>}
  </>;
}
