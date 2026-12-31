import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MetaVerifiedBadge } from './MetaVerifiedBadge';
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
  Upload,
  LayoutGrid,
  Megaphone,
  Trophy,
  Menu,
  X,
  Play,
  ArrowRight,
  Share2,
  Check,
  Heart,
  Disc3,
  Loader2,
} from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';
import { SmartImage } from './SmartImage';
import { formatFollowersMetric } from '../utils/formatMetrics';

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onOpenSearch: (initialQuery?: string) => void;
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
    tracks,
    videos,
    officialZedvevoVideos,
    youtubeDiscoverVideos,
    profiles,
    playTrack,
    openVideoInPlayer,
    loadingYouTubeDiscover,
    searchYouTubeDiscover,
  } = useZedvevo();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [searchValue, setSearchValue] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [pageShareCopied, setPageShareCopied] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const lastInstantQueryRef = useRef<string>('');

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchBoxRef.current && !searchBoxRef.current.contains(target)) {
        setSearchFocused(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setShowNotifications(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const appName = adminSettings.playerBrandName || adminSettings.appName || 'Zedvevo';
  const navLabels = adminSettings.navLabels || {};
  const customLogoUrl = (adminSettings.logoUrl || adminSettings.playerLogoUrl || '').trim();
  const [customLogoBroken, setCustomLogoBroken] = useState(false);
  const [defaultLogoBroken, setDefaultLogoBroken] = useState(false);

  useEffect(() => {
    setCustomLogoBroken(false);
  }, [customLogoUrl]);

  const primaryNav = [
    { id: 'home', label: navLabels.home || 'Home', icon: Home },
    { id: 'music', label: navLabels.music || 'Music', icon: Music },
    { id: 'videos', label: navLabels.videos || 'Videos', icon: Video },
    { id: 'podcasts', label: navLabels.podcasts || 'Podcasts', icon: Mic },
    { id: 'artists', label: navLabels.artists || 'Artists', icon: Users },
    { id: 'awards', label: navLabels.awards || 'Local Awards', icon: Trophy },
    { id: 'upload', label: navLabels.upload || 'Upload', icon: Upload },
    { id: 'feed', label: 'Creator Feed', icon: LayoutGrid },
  ];

  const compactDesktopNav = primaryNav.slice(0, 7);

  const q = searchValue.trim().toLowerCase();
  const instantResults = useMemo(() => {
    if (q.length < 2) return null;
    const matchedTracks = tracks
      .filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artistName.toLowerCase().includes(q) ||
          t.genre.toLowerCase().includes(q)
      )
      .slice(0, 3);
    const ytPool = [
      ...officialZedvevoVideos,
      ...youtubeDiscoverVideos.filter((d) => !officialZedvevoVideos.some((o) => o.youtubeId === d.youtubeId)),
    ];
    const matchedCatalogVideos = videos
      .filter(
        (v) =>
          v.title.toLowerCase().includes(q) ||
          v.artistName.toLowerCase().includes(q) ||
          (v.channelName || '').toLowerCase().includes(q)
      )
      .slice(0, 3);
    const matchedYtVideos = ytPool
      .filter((v) => v.title.toLowerCase().includes(q) || v.channelTitle.toLowerCase().includes(q))
      .slice(0, 4);
    const matchedArtists = profiles
      .filter((p) => p.role !== 'listener' && p.displayName.toLowerCase().includes(q))
      .slice(0, 3);
    return { matchedTracks, matchedCatalogVideos, matchedYtVideos, matchedArtists };
  }, [q, tracks, videos, officialZedvevoVideos, youtubeDiscoverVideos, profiles]);

  // Debounced deep fetch so live suggestions & YouTube results populate as the user types
  useEffect(() => {
    if (!searchFocused) return;
    const cleaned = searchValue.trim();
    if (cleaned.length < 2) return;
    const key = cleaned.toLowerCase();
    if (lastInstantQueryRef.current === key) return;
    const timer = window.setTimeout(() => {
      lastInstantQueryRef.current = key;
      void searchYouTubeDiscover(cleaned, false, { random: false });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchValue, searchFocused, searchYouTubeDiscover]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = searchValue.trim();
    setSearchFocused(false);
    if (cleaned) {
      lastInstantQueryRef.current = cleaned.toLowerCase();
      void searchYouTubeDiscover(cleaned, true, { random: false });
    }
    onOpenSearch(cleaned);
  };

  const navigateTo = (tabId: string) => {
    setActiveTab(tabId);
    setDrawerOpen(false);
    setShowProfileMenu(false);
  };

  return (
    <>
      <header className="sticky top-0 z-40 bg-[#041126]/95 backdrop-blur-xl border-b border-[#236BCE]/30 shadow-[0_10px_32px_-12px_rgba(4,17,38,0.85)] text-white">
        {adminSettings.announcementText && (
          <div className="bg-[#071B3A] border-b border-[#236BCE]/25 text-blue-100 px-3 py-1 text-center text-[11px] font-medium flex items-center justify-center gap-2">
            <Megaphone className="w-3 h-3 text-[#4B92FF] shrink-0" />
            <span className="truncate">{adminSettings.announcementText}</span>
          </div>
        )}

        <div className="max-w-7xl mx-auto px-2.5 sm:px-4 h-14 sm:h-[60px] flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: Hamburger + Brand */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setDrawerOpen(true)}
              className="min-h-[42px] min-w-[42px] rounded-xl bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 flex items-center justify-center text-white transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('home')}
              className="flex items-center gap-2 text-left shrink-0 focus:outline-none group"
            >
              {customLogoUrl && !customLogoBroken ? (
                <>
                  <img
                    key={customLogoUrl}
                    src={customLogoUrl}
                    alt={appName}
                    loading="eager"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setCustomLogoBroken(true)}
                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl object-contain bg-[#071B3A] ring-1 ring-[#4B92FF]/45 shadow-[0_0_14px_rgba(35,107,206,0.45)]"
                  />
                  <span className="hidden sm:inline font-display text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
                    {appName.slice(0, 3)}
                    <span className="text-[#4B92FF]">{appName.slice(3)}</span>
                  </span>
                </>
              ) : !defaultLogoBroken ? (
                <img
                  src="/assets/zedvevo-logo.svg"
                  alt={appName}
                  loading="eager"
                  decoding="async"
                  onError={() => setDefaultLogoBroken(true)}
                  className="h-8 sm:h-9 w-auto object-contain shrink-0 drop-shadow-[0_0_12px_rgba(35,107,206,0.45)]"
                />
              ) : (
                <div className="flex items-center gap-2 shrink-0">
                  <img
                    src="/assets/zedvevo-icon-192.png"
                    alt={appName}
                    loading="eager"
                    decoding="async"
                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl object-contain ring-1 ring-[#4B92FF]/45"
                  />
                  <span className="hidden sm:inline font-display text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
                    {appName.slice(0, 3)}
                    <span className="text-[#4B92FF]">{appName.slice(3)}</span>
                  </span>
                </div>
              )}
            </button>
          </div>

          {/* Center-Left Desktop Nav */}
          <nav className="hidden xl:flex items-center gap-1 shrink-0">
            {compactDesktopNav.map((item) => {
              const active = activeTab === item.id || (item.id === 'upload' && activeTab === 'artist_dashboard');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 flex items-center gap-1 ${
                    active
                      ? 'bg-[#236BCE]/25 text-white border border-[#4B92FF]/45 shadow-[0_0_16px_rgba(35,107,206,0.35)]'
                      : 'text-blue-100/75 hover:text-white hover:bg-white/[0.07] border border-transparent'
                  }`}
                >
                  {item.id === 'upload' && <Upload className="w-3.5 h-3.5 text-[#6BA8FF]" />}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Center: Search Bar ("Search Zambian Music...") */}
          <div ref={searchBoxRef} className="relative flex-1 max-w-md min-w-0">
            <form
              onSubmit={handleSearchSubmit}
              className={`flex items-center gap-2 rounded-full px-3 sm:px-4 h-10 bg-[#0A2044]/90 border transition-all ${
                searchFocused
                  ? 'border-[#4B92FF] shadow-[0_0_20px_rgba(35,107,206,0.4)]'
                  : 'border-[#236BCE]/35 hover:border-[#4B92FF]/60'
              }`}
            >
              <Search className="w-4 h-4 text-[#7AB3FF] shrink-0" />
              <input
                type="text"
                value={searchValue}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchValue(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Search Zambian Music..."
                aria-label="Search Zambian Music"
                className="w-full min-w-0 bg-transparent text-xs sm:text-sm text-white placeholder:text-blue-200/55 focus:outline-none"
              />
              {searchValue && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchValue('')}
                  className="text-blue-200/70 hover:text-white p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>

            {searchFocused && q.length >= 2 && instantResults && (
              <div className="absolute left-0 right-0 mt-2 rounded-2xl bg-[#071B3A]/98 backdrop-blur-2xl border border-[#236BCE]/45 shadow-[0_24px_48px_-12px_rgba(0,0,0,0.75)] p-2 z-50 max-h-[70vh] overflow-y-auto">
                {loadingYouTubeDiscover && (
                  <div className="flex items-center gap-2 px-3 py-2 text-[11px] font-semibold text-blue-200">
                    <Loader2 className="w-3.5 h-3.5 text-[#4B92FF] animate-spin shrink-0" />
                    <span>Fetching live results &amp; suggestions...</span>
                  </div>
                )}

                {instantResults.matchedTracks.map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      playTrack(track, tracks);
                      setSearchFocused(false);
                    }}
                    className="w-full text-left flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/10 transition-colors"
                  >
                    <SmartImage
                      src={track.coverUrl}
                      alt={track.title}
                      fallbackType="music"
                      className="w-9 h-9 rounded-lg object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate">{track.title}</p>
                      <p className="text-[11px] text-blue-200/75 truncate">Song · {track.artistName}</p>
                    </div>
                    <Play className="w-3.5 h-3.5 text-[#4B92FF] shrink-0" />
                  </button>
                ))}

                {instantResults.matchedCatalogVideos.map((vid) => (
                  <button
                    key={vid.id}
                    type="button"
                    onClick={() => {
                      openVideoInPlayer({ kind: 'zedvevo', id: vid.id });
                      setActiveTab('videos');
                      setSearchFocused(false);
                    }}
                    className="w-full text-left flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/10 transition-colors"
                  >
                    <SmartImage
                      src={vid.thumbnailUrl}
                      alt={vid.title}
                      youtubeId={vid.youtubeId}
                      fallbackType="video"
                      className="w-12 h-8 rounded-lg object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate">{vid.title}</p>
                      <p className="text-[11px] text-blue-200/75 truncate">Video · {vid.channelName || vid.artistName}</p>
                    </div>
                    <Video className="w-3.5 h-3.5 text-[#4B92FF] shrink-0" />
                  </button>
                ))}

                {instantResults.matchedYtVideos.map((vid) => (
                  <button
                    key={vid.youtubeId}
                    type="button"
                    onClick={() => {
                      openVideoInPlayer({ kind: 'youtube', video: vid });
                      setActiveTab('videos');
                      setSearchFocused(false);
                    }}
                    className="w-full text-left flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/10 transition-colors"
                  >
                    <SmartImage
                      src={vid.thumbnailUrl}
                      alt={vid.title}
                      youtubeId={vid.youtubeId}
                      fallbackType="video"
                      className="w-12 h-8 rounded-lg object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate">{vid.title}</p>
                      <p className="text-[11px] text-blue-200/75 truncate">YouTube · {vid.channelTitle}</p>
                    </div>
                    <Play className="w-3.5 h-3.5 text-[#4B92FF] shrink-0" />
                  </button>
                ))}

                {instantResults.matchedArtists.map((artist) => (
                  <button
                    key={artist.uid}
                    type="button"
                    onClick={() => {
                      setActiveTab('artists');
                      setSearchFocused(false);
                    }}
                    className="w-full text-left flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/10 transition-colors"
                  >
                    <SmartImage
                      src={artist.avatarUrl}
                      alt={artist.displayName}
                      fallbackType="avatar"
                      fallbackLabel={artist.displayName}
                      className="w-9 h-9 rounded-full object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate flex items-center gap-1">
                        <span>{artist.displayName}</span>
                        {artist.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                      </p>
                      <p className="text-[11px] text-blue-200/75 truncate">Artist · {formatFollowersMetric(artist.followersCount)}</p>
                    </div>
                  </button>
                ))}

                {!loadingYouTubeDiscover &&
                  instantResults.matchedTracks.length === 0 &&
                  instantResults.matchedCatalogVideos.length === 0 &&
                  instantResults.matchedYtVideos.length === 0 &&
                  instantResults.matchedArtists.length === 0 && (
                    <p className="px-3 py-2 text-[11px] text-blue-200/70">
                      No instant matches yet — tap below to search all results.
                    </p>
                  )}

                <button
                  type="button"
                  onClick={() => {
                    const cleaned = searchValue.trim();
                    setSearchFocused(false);
                    if (cleaned) {
                      lastInstantQueryRef.current = cleaned.toLowerCase();
                      void searchYouTubeDiscover(cleaned, true, { random: false });
                    }
                    onOpenSearch(cleaned);
                  }}
                  className="w-full mt-1 flex items-center justify-between px-3 py-2 rounded-xl bg-[#236BCE]/25 hover:bg-[#236BCE]/40 text-xs font-bold text-blue-100 transition-colors"
                >
                  <span className="truncate">Search all results for “{searchValue.trim()}”</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            )}
          </div>

          {/* Right: Share Page + Notifications + Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              aria-label="Share this page link"
              title="Share current page URL"
              onClick={async () => {
                const url = typeof window !== 'undefined' ? window.location.href : 'https://zedvevo.xyz/';
                const title = typeof document !== 'undefined' ? document.title : appName;
                try {
                  if (navigator.share) {
                    await navigator.share({ title, url });
                    return;
                  }
                } catch {
                  // fallback to clipboard
                }
                try {
                  await navigator.clipboard?.writeText(url);
                  setPageShareCopied(true);
                  window.setTimeout(() => setPageShareCopied(false), 2000);
                } catch {
                  // ignore clipboard restrictions
                }
              }}
              className="min-h-[42px] px-2.5 sm:px-3 rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/10 text-white flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors"
            >
              {pageShareCopied ? <Check className="w-4 h-4 text-emerald-300" /> : <Share2 className="w-4 h-4" />}
              <span className="hidden md:inline">{pageShareCopied ? 'Copied' : 'Share'}</span>
            </button>

            <div ref={notifRef} className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  setShowNotifications((prev) => !prev);
                  setShowProfileMenu(false);
                }}
                className="relative min-h-[42px] min-w-[42px] rounded-full bg-white/[0.07] hover:bg-white/[0.15] border border-white/10 text-white flex items-center justify-center transition-colors"
              >
                <Bell className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-[#EF4444] text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-[#041126] tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl bg-[#071B3A]/98 backdrop-blur-2xl border border-[#236BCE]/40 shadow-2xl py-3 z-50 text-white">
                  <div className="px-4 pb-2 border-b border-white/10 flex items-center justify-between gap-2">
                    <h3 className="font-bold text-sm">Notifications</h3>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#6BA8FF] font-semibold tabular-nums">{unreadCount} unread</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllNotificationsRead()}
                          className="text-[11px] font-bold text-blue-200 hover:text-white underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-white/10">
                    {!firebaseUser ? (
                      <div className="p-4 text-center space-y-2.5">
                        <p className="text-xs text-blue-200/80">Sign in to view release alerts and activity notifications.</p>
                        <button
                          type="button"
                          onClick={() => {
                            setShowNotifications(false);
                            openAuthModal('login');
                          }}
                          className="px-4 py-2 rounded-xl bg-[#236BCE] text-white text-xs font-bold"
                        >
                          Sign In
                        </button>
                      </div>
                    ) : notifications.length === 0 ? (
                      <p className="text-center py-6 text-xs text-blue-200/70">No notifications yet</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className={`w-full text-left p-3 hover:bg-white/10 transition-colors ${!n.read ? 'bg-[#236BCE]/15' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-0.5">
                            <span className="font-semibold text-xs text-white truncate">{n.title}</span>
                            {!n.read && <span className="text-[10px] font-semibold text-[#6BA8FF] shrink-0">New</span>}
                          </div>
                          <p className="text-xs text-blue-200/80 line-clamp-2">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div ref={profileRef} className="relative">
              {currentProfile ? (
                <>
                  <button
                    type="button"
                    aria-label="Account menu"
                    onClick={() => {
                      setShowProfileMenu((prev) => !prev);
                      setShowNotifications(false);
                    }}
                    className="flex items-center gap-2 p-0.5 rounded-full ring-2 ring-[#236BCE]/75 hover:ring-[#4B92FF] transition-all shadow-[0_0_16px_rgba(35,107,206,0.45)]"
                  >
                    <SmartImage
                      src={currentProfile.avatarUrl}
                      alt={currentProfile.displayName}
                      fallbackType="avatar"
                      fallbackLabel={currentProfile.displayName}
                      className="w-9 h-9 rounded-full object-cover"
                    />
                  </button>

                  {showProfileMenu && (
                    <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-[#071B3A]/98 backdrop-blur-2xl border border-[#236BCE]/40 shadow-2xl py-2 z-50 text-white">
                      <div className="px-4 py-2.5 border-b border-white/10">
                        <p className="font-bold text-sm text-white flex items-center gap-1.5 truncate">
                          {currentProfile.displayName}
                          {currentProfile.verified && <MetaVerifiedBadge className="w-3.5 h-3.5 shrink-0 inline-block" />}
                        </p>
                        {firebaseUser?.email && (
                          <p className="text-xs text-blue-200/75 truncate">{firebaseUser.email}</p>
                        )}
                        <p className="text-[11px] font-semibold text-[#6BA8FF] mt-1">
                          {isAdmin
                            ? 'Verified Member'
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
                          onClick={() => navigateTo('artist_dashboard')}
                          className="w-full text-left px-4 py-2.5 text-xs font-semibold text-blue-50 hover:bg-white/10 flex items-center gap-2.5"
                        >
                          <Crown className="w-4 h-4 text-[#4B92FF]" /> Artist & Creator Studio
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateTo('routenote')}
                          className="w-full text-left px-4 py-2.5 text-xs font-bold text-[#93C5FD] hover:bg-[#236BCE]/25 flex items-center gap-2.5"
                        >
                          <Disc3 className="w-4 h-4 text-[#6BA8FF]" /> Music Distribution
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateTo('videos')}
                          className="w-full text-left px-4 py-2.5 text-xs font-semibold text-blue-50 hover:bg-white/10 flex items-center gap-2.5"
                        >
                          <Video className="w-4 h-4 text-[#4B92FF]" /> Zedvevo Video Player
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateTo('upload')}
                          className="w-full text-left px-4 py-2.5 text-xs font-semibold text-blue-50 hover:bg-white/10 flex items-center gap-2.5"
                        >
                          <Upload className="w-4 h-4 text-[#4B92FF]" /> {navLabels.upload || 'Upload'} Music &amp; Videos
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateTo('awards')}
                          className="w-full text-left px-4 py-2.5 text-xs font-semibold text-blue-50 hover:bg-white/10 flex items-center gap-2.5"
                        >
                          <Trophy className="w-4 h-4 text-[#4B92FF]" /> {navLabels.awards || 'Local Awards'}
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => navigateTo('admin_dashboard')}
                            className="w-full text-left px-4 py-2.5 text-xs font-bold text-white bg-[#236BCE]/25 hover:bg-[#236BCE]/40 flex items-center gap-2.5"
                          >
                            <Shield className="w-4 h-4 text-[#6BA8FF]" /> Admin Control Panel
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => navigateTo('profile')}
                          className="w-full text-left px-4 py-2.5 text-xs font-semibold text-blue-50 hover:bg-white/10 flex items-center gap-2.5"
                        >
                          <User className="w-4 h-4 text-blue-200" /> {navLabels.profile || 'Profile'} & Account
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowProfileMenu(false);
                            window.dispatchEvent(new CustomEvent('zedvevo:open-contribute'));
                          }}
                          className="w-full text-left px-4 py-2.5 text-xs font-bold text-rose-100 hover:bg-rose-500/25 flex items-center gap-2.5"
                        >
                          <Heart className="w-4 h-4 text-rose-300 fill-rose-300/60" /> Contribute
                        </button>
                        <div className="border-t border-white/10 my-1" />
                        <button
                          type="button"
                          onClick={() => {
                            void signOutUser();
                            setShowProfileMenu(false);
                          }}
                          className="w-full text-left px-4 py-2.5 text-xs font-semibold text-blue-200 hover:text-white hover:bg-white/10 flex items-center gap-2.5"
                        >
                          <LogOut className="w-4 h-4" /> Sign Out
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  aria-label="User account"
                  onClick={() => openAuthModal('login')}
                  className="min-h-[42px] px-2.5 sm:px-3.5 rounded-full bg-[#236BCE] hover:bg-[#1D5EC2] text-white font-bold text-xs flex items-center gap-1.5 shadow-[0_0_18px_rgba(35,107,206,0.55)] whitespace-nowrap shrink-0 transition-colors"
                >
                  <User className="w-4 h-4" />
                  <span className="hidden sm:inline">Sign In</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Slide-out Glass Navigation Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[#020A17]/70 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full bg-gradient-to-b from-[#041126] via-[#071B3A] to-[#0B234A] border-r border-[#236BCE]/35 text-white flex flex-col justify-between p-4 shadow-2xl overflow-y-auto">
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-2.5">
                  {customLogoUrl && !customLogoBroken ? (
                    <>
                      <img
                        key={`drawer-${customLogoUrl}`}
                        src={customLogoUrl}
                        alt={appName}
                        referrerPolicy="no-referrer"
                        onError={() => setCustomLogoBroken(true)}
                        className="w-9 h-9 rounded-xl object-cover ring-1 ring-[#4B92FF]/45"
                      />
                      <span className="font-display text-lg font-extrabold tracking-tight">
                        {appName.slice(0, 3)}
                        <span className="text-[#4B92FF]">{appName.slice(3)}</span>
                      </span>
                    </>
                  ) : (
                    <img
                      src="/assets/zedvevo-logo.svg"
                      alt={appName}
                      className="h-9 w-auto object-contain"
                    />
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setDrawerOpen(false)}
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1">
                {primaryNav.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-3 transition-all ${
                        active
                          ? 'bg-[#236BCE] text-white shadow-[0_0_16px_rgba(35,107,206,0.45)]'
                          : 'text-blue-100/80 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-white/10 pt-3 space-y-1">
                <button
                  type="button"
                  onClick={() => navigateTo('artist_dashboard')}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-3 transition-colors ${
                    activeTab === 'artist_dashboard'
                      ? 'bg-[#236BCE] text-white'
                      : 'text-blue-100/85 hover:bg-white/10'
                  }`}
                >
                  <Crown className="w-4 h-4 text-[#6BA8FF]" />
                  <span>Artist & Creator Studio</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('routenote')}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-3 transition-colors ${
                    activeTab === 'routenote'
                      ? 'bg-[#236BCE] text-white shadow-[0_0_16px_rgba(35,107,206,0.45)]'
                      : 'bg-[#236BCE]/15 text-[#B6D4FF] hover:bg-[#236BCE]/30'
                  }`}
                >
                  <Disc3 className="w-4 h-4 text-[#6BA8FF]" />
                  <span>Music Distribution</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('profile')}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-3 transition-colors ${
                    activeTab === 'profile' ? 'bg-[#236BCE] text-white' : 'text-blue-100/85 hover:bg-white/10'
                  }`}
                >
                  <User className="w-4 h-4 text-blue-200" />
                  <span>Profile & Account</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('contribute')}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-3 transition-colors ${
                    activeTab === 'contribute'
                      ? 'bg-rose-600 text-white'
                      : 'bg-rose-500/20 text-rose-100 hover:bg-rose-500/35'
                  }`}
                >
                  <Heart className="w-4 h-4 text-rose-300 fill-rose-300/70" />
                  <span>Contribute</span>
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => navigateTo('admin_dashboard')}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-3 transition-colors ${
                      activeTab === 'admin_dashboard'
                        ? 'bg-[#236BCE] text-white'
                        : 'bg-[#236BCE]/20 text-white hover:bg-[#236BCE]/35'
                    }`}
                  >
                    <Shield className="w-4 h-4 text-[#6BA8FF]" />
                    <span>Admin Control Panel</span>
                  </button>
                )}
              </div>
            </div>

            <div className="border-t border-white/10 pt-3 space-y-2">
              {firebaseUser ? (
                <button
                  type="button"
                  onClick={() => {
                    void signOutUser();
                    setDrawerOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" /> Sign Out
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      openAuthModal('login');
                    }}
                    className="px-3 py-2.5 rounded-xl bg-[#236BCE] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <LogIn className="w-3.5 h-3.5" /> Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      openAuthModal('register');
                    }}
                    className="px-3 py-2.5 rounded-xl bg-white/10 text-white text-xs font-bold"
                  >
                    Join
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
};
