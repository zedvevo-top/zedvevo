import React from 'react';
import { Home, Music, Video, Trophy, Upload, User } from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';

interface BottomNavProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ activeTab, setActiveTab }) => {
  const { adminSettings } = useZedvevo();
  const labels = adminSettings.navLabels || {};

  // Equal-width 6-item dock inside the floating obsidian pill matching the reference navigation bar.
  const navItems = [
    { id: 'home', label: labels.home || 'Home', icon: Home },
    { id: 'music', label: labels.music || 'Music', icon: Music },
    { id: 'videos', label: labels.videos || 'Videos', icon: Video },
    { id: 'awards', label: labels.awards || 'Awards', icon: Trophy },
    { id: 'upload', label: labels.upload || 'Upload', icon: Upload },
    { id: 'profile', label: labels.profile || 'Profile', icon: User },
  ];

  return (
    <nav
      aria-label="Primary mobile navigation"
      className="fixed bottom-0 left-0 right-0 z-40 lg:hidden px-3 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pointer-events-none"
    >
      <div className="max-w-md mx-auto pointer-events-auto rounded-full bg-[#11111A]/95 backdrop-blur-2xl border border-white/12 shadow-[0_18px_40px_-8px_rgba(0,0,0,0.9)] grid grid-cols-6 items-center px-1.5 py-1.5 gap-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id || (item.id === 'upload' && activeTab === 'artist_dashboard');

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              title={item.label}
              className={`min-w-0 min-h-[44px] w-full flex flex-col items-center justify-center rounded-full transition-all ${
                isActive ? 'text-white' : 'text-[#A1A1B5] hover:text-white'
              }`}
            >
              <span
                className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                  isActive
                    ? 'zed-btn-icon ring-2 ring-[#FACC15]/85 shadow-[0_6px_22px_rgba(147,51,234,0.65)]'
                    : 'bg-transparent'
                }`}
              >
                <Icon className={`w-[18px] h-[18px] shrink-0 ${isActive ? 'stroke-[2.4px] text-[#FDE047]' : 'stroke-[1.9px]'}`} />
              </span>
              <span className="sr-only">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
