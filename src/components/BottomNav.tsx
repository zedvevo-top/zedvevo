import React from 'react';
import { Home, Music, Video, Mic, Users, Library, User, Trophy } from 'lucide-react';
import { useZedvevo } from '../context/ZedvevoContext';

interface BottomNavProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ activeTab, setActiveTab }) => {
  const { adminSettings } = useZedvevo();
  const labels = adminSettings.navLabels || {};

  const navItems = [
    { id: 'home', label: labels.home || 'Home', icon: Home },
    { id: 'music', label: labels.music || 'Music', icon: Music },
    { id: 'videos', label: labels.videos || 'Videos', icon: Video },
    { id: 'awards', label: labels.awards || 'Awards', icon: Trophy },
    { id: 'podcasts', label: labels.podcasts || 'Podcasts', icon: Mic },
    { id: 'artists', label: labels.artists || 'Artists', icon: Users },
    { id: 'library', label: labels.library || 'Library', icon: Library },
    { id: 'profile', label: labels.profile || 'Profile', icon: User },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-white/90 backdrop-blur-2xl border-t border-[#E2E9F3] pb-safe shadow-[0_-10px_28px_-14px_rgba(7,27,58,0.16)]">
      <div className="max-w-xl mx-auto flex items-center overflow-x-auto no-scrollbar px-1.5 h-16 gap-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[44px] min-w-[54px] flex-1 flex flex-col items-center justify-center rounded-2xl px-1 transition-all ${
                isActive
                  ? 'text-[#071B3A] font-bold bg-[#EDF3FC]'
                  : 'text-[#5A6B82] hover:text-[#071B3A] font-medium'
              }`}
            >
              <Icon
                className={`w-[18px] h-[18px] ${isActive ? 'text-[#236BCE] stroke-[2.4px]' : 'stroke-[1.8px]'}`}
              />
              <span className="text-[10px] mt-1 tracking-tight whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
