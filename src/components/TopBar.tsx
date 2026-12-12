import { useState } from 'react';
import { Archive, Bell, ChevronDown, Github, Layers, Menu, Settings, X } from 'lucide-react';
import { AuthUser, MainSection, NotificationItem } from '../types';

interface TopBarProps {
  user: AuthUser;
  activeSection: MainSection;
  onSelectSection: (section: MainSection) => void;
  notifications: NotificationItem[];
  onMarkNotificationsRead: () => void;
}

export function TopBar({
  user,
  activeSection,
  onSelectSection,
  notifications,
  onMarkNotificationsRead,
}: TopBarProps) {
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const navItems: { id: MainSection; label: string }[] = [
    { id: 'workspace', label: 'Workspace' },
    { id: 'my-apps', label: 'My Apps' },
    { id: 'new-app', label: 'Build New App' },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectSection('workspace')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </span>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            Utopian AI
          </span>
        </button>

        {/* Clean single-line text navigation */}
        <nav className="hidden md:flex items-center gap-6">
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  isActive
                    ? 'text-emerald-700 border-emerald-600'
                    : 'text-slate-600 border-transparent hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Notifications, Settings & User Profile */}
        <div className="flex items-center gap-2 shrink-0 relative">
          <button
            type="button"
            aria-label="Notifications"
            onClick={() => {
              const next = !notifOpen;
              setNotifOpen(next);
              setProfileOpen(false);
              if (next && unreadCount > 0) {
                onMarkNotificationsRead();
              }
            }}
            className="relative w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 transition-colors cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-label="Settings"
            onClick={() => onSelectSection('settings')}
            className={`hidden sm:flex w-10 h-10 rounded-xl border items-center justify-center transition-colors cursor-pointer ${
              activeSection === 'settings'
                ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setProfileOpen(!profileOpen);
              setNotifOpen(false);
            }}
            className="flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors cursor-pointer"
          >
            {!avatarFailed ? (
              <img
                src="/src/assets/images/avatar_studio_lead_1797084927040.jpg"
                alt={user.name}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-7 h-7 rounded-lg object-cover shrink-0"
              />
            ) : (
              <span className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center justify-center shrink-0">
                {user.name.charAt(0).toUpperCase()}
              </span>
            )}
            <span className="hidden sm:inline text-sm font-medium text-slate-800 max-w-[130px] truncate">
              {user.name}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          </button>

          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            className="md:hidden w-10 h-10 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-700"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>

          {/* Notifications Popover */}
          {notifOpen && (
            <div className="absolute right-0 top-12 w-80 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-lg p-4 z-50">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900">Notifications</h3>
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  className="text-xs text-slate-500 hover:text-slate-900"
                >
                  Close
                </button>
              </div>
              {notifications.length === 0 ? (
                <p className="text-sm text-slate-500 py-4 text-center">No notifications yet.</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {notifications.slice(0, 12).map((n) => (
                    <div
                      key={n.id}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-100"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">{n.title}</span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {new Date(n.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Personal Profile Menu */}
          {profileOpen && (
            <div className="absolute right-0 top-12 w-64 bg-white border border-slate-200 rounded-2xl shadow-lg p-3 z-50">
              <div className="px-2 py-2 border-b border-slate-100 mb-2">
                <div className="text-sm font-semibold text-slate-900 truncate">{user.name}</div>
                <div className="text-xs text-slate-500 truncate">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  onSelectSection('settings');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 text-sm text-slate-700 hover:bg-slate-50 rounded-xl transition-colors cursor-pointer"
              >
                <Settings className="w-4 h-4 text-slate-500" />
                Studio Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  onSelectSection('settings');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 text-sm text-slate-700 hover:bg-slate-50 rounded-xl transition-colors cursor-pointer"
              >
                <Github className="w-4 h-4 text-slate-500" />
                GitHub & Signing Vault
              </button>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  onSelectSection('settings');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 text-sm text-slate-700 hover:bg-slate-50 rounded-xl transition-colors cursor-pointer"
              >
                <Archive className="w-4 h-4 text-slate-500" />
                Backup & Restore
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-3 flex flex-wrap gap-2">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`px-3.5 py-2 rounded-xl text-sm font-medium ${
                activeSection === item.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
