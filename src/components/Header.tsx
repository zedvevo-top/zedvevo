import React, { useState } from 'react';
import {
  Search,
  Bell,
  Shield,
  User,
  Crown,
  LogOut,
  LogIn,
  CheckCircle2,
  Home,
  Music,
  Video,
  Mic,
  Users,
  Library,
  LayoutGrid,
  Megaphone,
  Trophy,
} from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onOpenSearch: () => void;
}

export const Header: React.FC<HeaderProps> = ({ activeTab, setActiveTab, onOpenSearch }) => {
  const {
    firebaseUser,
    currentProfile,
    isAdmin,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    openAuthModal,
    signOutUser,
    adminSettings,
  } = useZedvevo();

  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const appName = adminSettings.appName || 'Zedvevo';
  const appDesc = adminSettings.appDescription || 'Music · Videos · Podcasts';
  const navLabels = adminSettings.navLabels || {};

  const primaryNav = [
    { id: 'home', label: navLabels.home || 'Home', icon: Home },
    { id: 'music', label: navLabels.music || 'Music', icon: Music },
    { id: 'videos', label: navLabels.videos || 'Videos', icon: Video },
    { id: 'podcasts', label: navLabels.podcasts || 'Podcasts', icon: Mic },
    { id: 'artists', label: navLabels.artists || 'Artists', icon: Users },
    { id: 'awards', label: navLabels.awards || 'Local Awards', icon: Trophy },
    { id: 'library', label: navLabels.library || 'Library', icon: Library },
    { id: 'profile', label: navLabels.profile || 'Profile', icon: User },
  ];

  return (
    <header className="sticky top-0 z-40 glass-navy">
      {adminSettings.announcementText && (
        <div className="bg-[#071B3A] text-white px-4 py-1.5 text-center text-xs font-medium flex items-center justify-center gap-2">
          <Megaphone className="w-3.5 h-3.5 text-[#236BCE] shrink-0" />
          <span className="truncate">{adminSettings.announcementText}</span>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2.5">
        {/* Zone 1: Brand Identity */}
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className="flex items-center gap-2.5 text-left shrink-0 focus:outline-none"
        >
          {adminSettings.logoUrl ? (
            <img
              src={adminSettings.logoUrl}
              alt={appName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-2xl object-cover ring-1 ring-[#D7E2F0] shadow-xs"
            />
          ) : (
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-[#071B3A] via-[#102D52] to-[#236BCE] flex items-center justify-center shadow-sm shadow-[#071B3A]/25">
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-white fill-current ml-0.5" aria-hidden="true">
                <path d="M8 5.14v14l11-7-11-7z" />
              </svg>
            </div>
          )}
          <div className="leading-tight">
            <span className="font-display text-lg font-extrabold tracking-tight text-[#071B3A] block whitespace-nowrap">
              {appName.slice(0, 3)}
              <span className="text-[#236BCE]">{appName.slice(3)}</span>
            </span>
            <span className="text-[10px] text-[#5A6B82] font-medium block whitespace-nowrap">
              {appDesc}
            </span>
          </div>
        </button>

        {/* Zone 2: Desktop Primary Navigation */}
        <nav className="hidden lg:flex items-center gap-1 bg-[#F5F7FA] p-1 rounded-2xl border border-[#DCE6F2]">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all whitespace-nowrap ${
                  active
                    ? 'bg-[#071B3A] text-white shadow-sm'
                    : 'text-[#4D617C] hover:text-[#071B3A] hover:bg-white'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#236BCE]' : ''}`} />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Global Search + Feed + Notifications + Account */}
        <div className="flex items-center gap-2 shrink-0 flex-1 lg:flex-initial justify-end">
          <button
            type="button"
            onClick={onOpenSearch}
            className="hidden sm:flex items-center gap-2 bg-[#F5F7FA] hover:bg-[#EAF0F8] border border-[#DCE6F2] rounded-2xl px-3.5 py-2 w-full max-w-[220px] text-left transition-colors"
          >
            <Search className="w-4 h-4 text-[#5A6B82] shrink-0" />
            <span className="text-xs text-[#5A6B82] truncate">
              Search music, videos, podcasts...
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Search"
            className="sm:hidden min-h-[44px] min-w-[44px] rounded-2xl bg-[#F5F7FA] text-[#071B3A] flex items-center justify-center hover:bg-[#EAF0F8] border border-[#DCE6F2]"
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('feed')}
            title="Creator Feed"
            className={`hidden md:flex min-h-[40px] px-3 rounded-2xl text-xs font-bold items-center gap-1.5 border transition-colors ${
              activeTab === 'feed'
                ? 'bg-[#071B3A] text-white border-[#071B3A]'
                : 'bg-white text-[#142238] border-[#DCE6F2] hover:bg-[#F5F7FA]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#236BCE]" /> Feed
          </button>

          {firebaseUser && (
            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  setShowNotifications(!showNotifications);
                  setShowProfileMenu(false);
                }}
                className="relative min-h-[44px] min-w-[44px] lg:min-h-[40px] lg:min-w-[40px] rounded-2xl bg-[#F5F7FA] hover:bg-[#EAF0F8] border border-[#DCE6F2] text-[#071B3A] flex items-center justify-center transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-[#236BCE] text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 ios-sheet py-3 z-50">
                  <div className="px-4 pb-2 border-b border-[#E8EEF6] flex items-center justify-between gap-2">
                    <h3 className="font-bold text-sm text-[#071B3A]">Notifications</h3>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#236BCE] font-semibold tabular-nums">{unreadCount} unread</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllNotificationsRead()}
                          className="text-[11px] font-bold text-[#071B3A] hover:text-[#236BCE] underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#F5F7FA]">
                    {notifications.length === 0 ? (
                      <p className="text-center py-6 text-xs text-[#5A6B82]">No notifications yet</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => markNotificationRead(n.id)}
                          className={`w-full text-left p-3 hover:bg-[#F5F7FA] transition-colors ${!n.read ? 'bg-[#EDF3FC]' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-0.5">
                            <span className="font-semibold text-xs text-[#071B3A] truncate">{n.title}</span>
                            {!n.read && <span className="text-[10px] font-semibold text-[#236BCE] shrink-0">New</span>}
                          </div>
                          <p className="text-xs text-[#5A6B82] line-clamp-2">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {firebaseUser && currentProfile ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowProfileMenu(!showProfileMenu);
                  setShowNotifications(false);
                }}
                className="flex items-center gap-2 p-0.5 rounded-full hover:ring-2 hover:ring-[#236BCE]/40 transition-all"
              >
                {currentProfile.avatarUrl ? (
                  <img
                    src={currentProfile.avatarUrl}
                    alt={currentProfile.displayName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full object-cover ring-2 ring-[#102D52]/70"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-[#071B3A] text-white font-bold text-sm flex items-center justify-center">
                    {currentProfile.displayName.charAt(0).toUpperCase()}
                  </div>
                )}
              </button>

              {showProfileMenu && (
                <div className="absolute right-0 mt-2 w-64 ios-sheet py-2 z-50">
                  <div className="px-4 py-2.5 border-b border-[#E8EEF6]">
                    <p className="font-bold text-sm text-[#071B3A] flex items-center gap-1.5 truncate">
                      {currentProfile.displayName}
                      {currentProfile.verified && <CheckCircle2 className="w-3.5 h-3.5 text-[#236BCE] shrink-0" />}
                    </p>
                    <p className="text-xs text-[#5A6B82] truncate">{firebaseUser.email}</p>
                    <p className="text-[11px] font-semibold text-[#236BCE] mt-1">
                      {isAdmin
                        ? 'Administrator'
                        : currentProfile.role === 'label'
                          ? 'Record Label'
                          : currentProfile.role === 'creator'
                            ? 'Content Creator'
                            : currentProfile.role === 'influencer'
                              ? 'Influencer'
                              : currentProfile.role === 'artist'
                                ? 'Artist'
                                : 'Music Listener'}
                    </p>
                  </div>

                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('artist_dashboard');
                        setShowProfileMenu(false);
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-[#071B3A] hover:bg-[#F5F7FA] flex items-center gap-2.5"
                    >
                      <Crown className="w-4 h-4 text-[#236BCE]" /> Artist & Creator Studio
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('podcasts');
                        setShowProfileMenu(false);
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-[#071B3A] hover:bg-[#F5F7FA] flex items-center gap-2.5"
                    >
                      <Mic className="w-4 h-4 text-[#102D52]" /> Podcast by Zedvevo
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('library');
                        setShowProfileMenu(false);
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-[#071B3A] hover:bg-[#F5F7FA] flex items-center gap-2.5"
                    >
                      <Library className="w-4 h-4 text-[#102D52]" /> My Library & Downloads
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('awards');
                        setShowProfileMenu(false);
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-[#071B3A] hover:bg-[#F5F7FA] flex items-center gap-2.5"
                    >
                      <Trophy className="w-4 h-4 text-[#236BCE]" /> {navLabels.awards || 'Local Awards'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('feed');
                        setShowProfileMenu(false);
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-[#071B3A] hover:bg-[#F5F7FA] flex items-center gap-2.5"
                    >
                      <LayoutGrid className="w-4 h-4 text-[#102D52]" /> Creator Feed
                    </button>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('admin_dashboard');
                          setShowProfileMenu(false);
                        }}
                        className="w-full text-left px-4 py-2.5 text-xs font-bold text-[#071B3A] bg-[#EDF3FC] hover:bg-[#DCEAFE] flex items-center gap-2.5"
                      >
                        <Shield className="w-4 h-4 text-[#236BCE]" /> Admin Control Panel
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('profile');
                        setShowProfileMenu(false);
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-[#071B3A] hover:bg-[#F5F7FA] flex items-center gap-2.5"
                    >
                      <User className="w-4 h-4 text-[#5A6B82]" /> {navLabels.profile || 'Profile'} & Account
                    </button>

                    <div className="border-t border-[#E8EEF6] my-1" />

                    <button
                      type="button"
                      onClick={() => {
                        signOutUser();
                        setShowProfileMenu(false);
                      }}
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold text-[#5A6B82] hover:text-[#071B3A] hover:bg-[#F5F7FA] flex items-center gap-2.5"
                    >
                      <LogOut className="w-4 h-4" /> Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="bg-[#071B3A] hover:bg-[#102D52] text-white font-semibold text-xs px-3.5 py-2.5 rounded-2xl shadow-sm shadow-[#071B3A]/20 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" /> Sign In
              </button>
              <button
                type="button"
                onClick={() => openAuthModal('register')}
                className="hidden sm:inline-flex bg-[#F5F7FA] hover:bg-[#EAF0F8] border border-[#DCE6F2] text-[#071B3A] font-bold text-xs px-3.5 py-2.5 rounded-2xl whitespace-nowrap shrink-0 transition-colors"
              >
                Create Account
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
