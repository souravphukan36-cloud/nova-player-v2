import React, { useEffect, useRef, useState } from 'react';
import { Home, Library, Search, Settings } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { MainTab } from '../types';
import { getGlassTokens, isLightTheme } from '../utils/glassTheme';

interface BottomNavProps {
  currentTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  onOpenMenu?: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ currentTab, onSelectTab }) => {
  const { settings } = usePlayer();
  const navRef = useRef<HTMLElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pillRect, setPillRect] = useState<{ left: number; width: number }>({ left: 0, width: 0 });

  const tabs: { id: MainTab; label: string; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }> }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'library', label: 'Library', icon: Library },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const isLight = isLightTheme(settings.theme);
  const glass = getGlassTokens(settings.theme);

  // Measure active button for GPU translate3d pill glide
  useEffect(() => {
    const updatePill = () => {
      const container = navRef.current;
      const activeBtn = btnRefs.current[currentTab];
      if (!container || !activeBtn) return;
      const cRect = container.getBoundingClientRect();
      const bRect = activeBtn.getBoundingClientRect();
      setPillRect({
        left: bRect.left - cRect.left + (bRect.width - 56) / 2,
        width: 56,
      });
    };

    updatePill();
    window.addEventListener('resize', updatePill);
    return () => window.removeEventListener('resize', updatePill);
  }, [currentTab]);

  const activeColor = glass.isGlass ? (isLight ? '#2563EB' : '#60A5FA') : settings.accentColor;
  const activeBg = glass.isGlass
    ? (isLight ? 'rgba(37, 99, 235, 0.14)' : 'rgba(96, 165, 250, 0.22)')
    : `${settings.accentColor}25`;

  return (
    <nav
      ref={navRef}
      className={`relative w-full px-3 pt-1.5 pb-1.5 flex items-center justify-around select-none transition-colors duration-300 ${
        glass.isGlass
          ? `rounded-3xl mt-1.5 ${glass.dock}`
          : glass.dock
      }`}
    >
      {/* 3. Tab Pill Glide indicator */}
      {pillRect.width > 0 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[10px] h-7 rounded-full transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            left: 0,
            width: `${pillRect.width}px`,
            transform: `translate3d(${pillRect.left}px, 0, 0)`,
            backgroundColor: activeBg,
          }}
        />
      )}

      {tabs.map(({ id, label, icon: Icon }) => {
        const isActive = currentTab === id;
        return (
          <button
            key={id}
            id={`nav-btn-${id}`}
            ref={(el) => {
              btnRefs.current[id] = el;
            }}
            onClick={() => onSelectTab(id)}
            className="flex flex-col items-center justify-center py-1 px-3 min-w-[60px] relative z-10 group transition-transform active:scale-95"
          >
            <div className="flex items-center justify-center w-12 h-7 rounded-full">
              <Icon
                className={`w-5 h-5 transition-transform duration-200 ${
                  isActive
                    ? 'scale-110'
                    : isLight
                      ? 'text-slate-500 group-hover:text-slate-800'
                      : 'text-white/55 group-hover:text-white/85'
                }`}
                style={{ color: isActive ? activeColor : undefined }}
              />
            </div>
            <span
              className={`text-[11px] font-bold tracking-tight transition-colors mt-0.5 whitespace-nowrap ${
                isActive
                  ? ''
                  : isLight
                    ? 'text-slate-600 group-hover:text-slate-900'
                    : 'text-white/55 group-hover:text-white/85'
              }`}
              style={{ color: isActive ? activeColor : undefined }}
            >
              {label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
