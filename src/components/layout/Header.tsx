import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X, Music2, Video, Trophy, Upload, Library, User, LayoutDashboard, LogOut, LogIn, TrendingUp, Download, Heart, Settings, Users } from 'lucide-react';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { UserAvatar } from '@/components/ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/AuthContext';
import { isAdminEmail } from '@/lib/authHelpers';
import { useUserProfile } from '@/hooks/useUserProfile';
import CDLogo from '@/components/ui/CDLogo';
import SearchBar from '@/components/search/SearchBar';
import DonationDialog from '@/components/donation/DonationDialog';
import InstallAppButton from '@/components/layout/InstallAppButton';
import ThemeSelector from '@/components/common/ThemeSelector';
import BackButton from '@/components/common/BackButton';

const navLinks = [
  { to: '/', label: 'Home' },
  { to: '/music', label: 'Music', icon: Music2 },
  { to: '/videos', label: 'Videos', icon: Video },
  { to: '/artists', label: 'Artists', icon: Users },
  { to: '/awards', label: 'Awards', icon: Trophy },
  { to: '/trending', label: 'Trending', icon: TrendingUp },
  { to: '/upload', label: 'Upload', icon: Upload },
  { to: '/library', label: 'Library', icon: Library },
  { to: '/downloads', label: 'Downloads', icon: Download },
];

export default function Header() {
  const { user, signOut } = useAuth();
  const { profile } = useUserProfile(user?.id);
  const location = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);
  const [siteName, setSiteName] = useState((window as any).ZED_SITE_NAME || 'ZedVevo');

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', onScroll, { passive: true });
    
    const handleBrandChanged = (e: any) => {
      if (e.detail) setSiteName(e.detail);
    };
    window.addEventListener('site_name_changed', handleBrandChanged);

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('site_name_changed', handleBrandChanged);
    };
  }, []);

  const isActive = (to: string) => location.pathname === to;

  return (
    <>
      <header
        className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] ${
          scrolled ? 'glass shadow-card py-2' : 'bg-transparent py-3 md:py-4'
        }`}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-4">
          {/* Brand & Back Navigation */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
            {location.pathname !== '/' && (
              <BackButton
                variant="ghost"
                size="sm"
                className="h-8 w-8 bg-card/60 backdrop-blur border border-border/50 hover:bg-accent/15 hover:text-accent shadow-xs shrink-0"
              />
            )}
            <Link to="/" className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <CDLogo size={36} spinning />
              <span className="text-base sm:text-lg font-bold tracking-tight hidden sm:block">{siteName}</span>
            </Link>
          </div>

          {/* Desktop Nav */}
          <nav className="hidden lg:flex items-center gap-1">
            {navLinks.map(({ to, label }) => (
              <Link
                key={to}
                to={to}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  isActive(to)
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                }`}
              >
                {label}
              </Link>
            ))}
            {(profile?.role === 'admin' || profile?.role === 'super_admin') && (
              <Link
                to="/admin"
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  location.pathname.startsWith('/admin')
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                }`}
              >
                Admin
              </Link>
            )}
          </nav>

          {/* Right side */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {/* Search — md+ */}
            <div className="hidden md:block">
              <SearchBar />
            </div>

            {/* Donate — desktop label, mobile icon */}
            <Button
              size="sm"
              variant="ghost"
              className="hidden sm:inline-flex items-center gap-1.5 border border-border text-muted-foreground hover:text-foreground hover:border-accent"
              onClick={() => setDonateOpen(true)}
            >
              <Heart className="h-3.5 w-3.5 text-destructive fill-destructive" />
              Donate
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="sm:hidden h-8 w-8"
              onClick={() => setDonateOpen(true)}
              aria-label="Donate"
            >
              <Heart className="h-4 w-4 text-destructive fill-destructive" />
            </Button>

            {/* APK Installer Button */}
            <div className="hidden sm:block">
              <InstallAppButton variant="header" />
            </div>
            <div className="sm:hidden">
              <InstallAppButton variant="header-icon" className="h-8 w-8" />
            </div>

            {/* Theme switcher */}
            <ThemeSelector />

            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className="h-9 w-9 rounded-full p-0">
                    <UserAvatar
                      src={
                        profile?.avatar_url ||
                        (user?.user_metadata as any)?.avatar_url ||
                        (user?.user_metadata as any)?.picture ||
                        (user?.user_metadata as any)?.photo_url
                      }
                      name={profile?.display_name || profile?.username || user?.email || 'User'}
                      size="sm"
                      className="border border-border/80"
                    />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <div className="px-2 py-1.5 text-sm">
                    <p className="font-medium truncate">{profile?.display_name || profile?.username || 'User'}</p>
                    <p className="text-xs text-muted-foreground truncate">{profile?.email || user.email}</p>
                    {(profile?.role === 'super_admin' || profile?.role === 'admin') && (
                      <span className="inline-block mt-1 text-[10px] bg-accent/20 text-accent font-semibold px-1.5 py-0.5 rounded">
                        {profile.role === 'super_admin' ? 'Super Admin' : 'Admin'}
                      </span>
                    )}
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to="/dashboard" className="flex items-center gap-2"><LayoutDashboard className="h-4 w-4" />Dashboard</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/profile" className="flex items-center gap-2"><User className="h-4 w-4" />Profile</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/settings" className="flex items-center gap-2"><Settings className="h-4 w-4" />Settings</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/downloads" className="flex items-center gap-2"><Download className="h-4 w-4" />My Downloads</Link>
                  </DropdownMenuItem>
                  {(profile?.role === 'admin' || profile?.role === 'super_admin' || isAdminEmail(user?.email)) && (
                    <DropdownMenuItem asChild>
                      <Link to="/admin" className="flex items-center gap-2 font-medium text-accent"><LayoutDashboard className="h-4 w-4" />Admin Panel</Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={signOut} className="text-destructive focus:text-destructive">
                    <LogOut className="h-4 w-4 mr-2" />Sign Out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button asChild size="sm" className="hidden sm:inline-flex">
                <Link to="/login"><LogIn className="h-4 w-4 mr-1.5" />Sign In</Link>
              </Button>
            )}

            {/* Mobile hamburger */}
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="lg:hidden h-9 w-9">
                  {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-72 bg-sidebar pt-[calc(1.5rem+env(safe-area-inset-top,0px))] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
                <div className="flex flex-col gap-1 mt-6">
                  <div className="px-2 mb-3">
                    <SearchBar />
                  </div>
                  {/* Mobile donate row */}
                  <button
                    type="button"
                    onClick={() => { setMobileOpen(false); setDonateOpen(true); }}
                    className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted"
                  >
                    <Heart className="h-4 w-4 shrink-0 text-destructive fill-destructive" />
                    Donate
                  </button>
                  {/* Mobile Install APK Option */}
                  <div onClick={() => setMobileOpen(false)}>
                    <InstallAppButton variant="menu-item" />
                  </div>
                  {navLinks.map(({ to, label, icon: Icon }) => (
                    <Link
                      key={to}
                      to={to}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                        isActive(to)
                          ? 'bg-accent text-accent-foreground'
                          : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                      }`}
                    >
                      {Icon && <Icon className="h-4 w-4 shrink-0" />}
                      {label}
                    </Link>
                  ))}
                  {(profile?.role === 'admin' || profile?.role === 'super_admin') && (
                    <Link
                      to="/admin"
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted"
                    >
                      <LayoutDashboard className="h-4 w-4 shrink-0" />Admin
                    </Link>
                  )}
                  {!user && (
                    <Link
                      to="/login"
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium bg-accent text-accent-foreground mt-2"
                    >
                      <LogIn className="h-4 w-4 shrink-0" />Sign In
                    </Link>
                  )}
                  {user && (
                    <Link
                      to="/profile"
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted"
                    >
                      <User className="h-4 w-4 shrink-0 text-primary" />My Profile
                    </Link>
                  )}
                  {user && (
                    <button
                      onClick={() => { setMobileOpen(false); signOut(); }}
                      className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium text-destructive hover:bg-muted mt-2 text-left"
                    >
                      <LogOut className="h-4 w-4 shrink-0" />Sign Out
                    </button>
                  )}
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      <DonationDialog open={donateOpen} onClose={() => setDonateOpen(false)} />
    </>
  );
}
