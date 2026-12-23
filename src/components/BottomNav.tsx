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

  // Equal-width 6-item grid fits cleanly across 320px–tablet screens with zero scroll or overlap.
  // Feed, Podcasts, and Artists stay one tap away in the Header navigation and Home view.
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
      className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white/95 backdrop-blur-2xl border-t border-[#E2E9F3] shadow-[0_-10px_28px_-14px_rgba(7,27,58,0.16)] pb-[max(0.25rem,env(safe-area-inset-bottom))]"
    >
      <div className="max-w-xl mx-auto grid grid-cols-6 items-stretch px-1 sm:px-2 pt-1 gap-0.5 sm:gap-1 overflow-hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id || (item.id === 'upload' && activeTab === 'artist_dashboard');

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-w-0 min-h-[52px] w-full flex flex-col items-center justify-center rounded-2xl px-0.5 py-1.5 transition-colors ${
                isActive
                  ? 'text-[#071B3A] font-bold bg-[#EDF3FC]'
                  : 'text-[#5A6B82] hover:text-[#071B3A] font-medium'
              }`}
            >
              <Icon
                className={`w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0 ${
                  isActive ? 'text-[#236BCE] stroke-[2.4px]' : 'stroke-[1.85px]'
                }`}
              />
              <span className="text-[10px] sm:text-[11px] leading-tight mt-1 tracking-tight truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
