import React from 'react';
import { usePlayer } from '../context/PlayerContext';
import { Bell, Sparkles, LogOut, Sun, Moon } from 'lucide-react';
import { getGlassTokens, isLightTheme } from '../utils/glassTheme';

interface OneUIHeaderProps {
  title?: string;
  subtitle?: string;
  onOpenSettings?: () => void;
  onLogout?: () => void;
}

export const OneUIHeader: React.FC<OneUIHeaderProps> = ({
  title,
  subtitle,
  onLogout,
}) => {
  const {
    settings,
    updateTheme,
    setEqualizerOpen,
    setIEMModalOpen,
    iemSoundStage,
    equalizer,
    requestNotificationPermission,
  } = usePlayer();

  const isLight = isLightTheme(settings.theme);
  const glass = getGlassTokens(settings.theme);

  const [squashKey, setSquashKey] = React.useState(0);
  const toggleGlassMode = () => {
    setSquashKey((k) => k + 1);
    updateTheme(isLight ? 'dark-smoked-glass' : 'warm-light-glass');
  };

  // Format the IEM label for top button
  const getIEMLabel = () => {
    switch (iemSoundStage.targetCurve) {
      case 'dynamic-slam': return 'IEM: DYNAMIC';
      case 'harman-in-ear': return 'IEM: HARMAN';
      case 'crinacle-neutral': return 'IEM: STUDIO';
      case 'fun-v-shaped': return 'IEM: V-SHAPE';
      case 'balanced-armature': return 'IEM: VOCAL';
      case 'planar-speed': return 'IEM: PLANAR';
      default: return 'IEM: DYNAMIC';
    }
  };

  const accentPillCls = glass.isGlass
    ? isLight
      ? 'border-emerald-700/20 bg-white/62 hover:bg-white/85 text-emerald-800 backdrop-blur-xl shadow-sm'
      : 'border-emerald-400/30 bg-white/[0.08] hover:bg-white/[0.14] text-emerald-300 backdrop-blur-xl shadow-sm'
    : 'border-emerald-500/40 bg-[#062118]/80 text-emerald-400 hover:bg-[#092f23] shadow-sm';

  const iconBtnCls = glass.isGlass
    ? isLight
      ? 'border-white/80 bg-white/60 hover:bg-white/85 text-slate-800 backdrop-blur-xl shadow-sm'
      : 'border-white/14 bg-white/[0.08] hover:bg-white/[0.15] text-white/90 backdrop-blur-xl shadow-sm'
    : isLight
      ? 'border-black/15 bg-black/5 hover:bg-black/10 text-neutral-700 hover:text-neutral-900'
      : 'border-white/12 bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white';

  return (
    <header className="w-full px-4 sm:px-6 pt-2.5 pb-2 flex flex-col gap-2 select-none shrink-0 z-20">
      {/* 1. Top Status Bar Controls (IEM curve + 10-Band DSP) */}
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={() => setIEMModalOpen(true)}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-full border active:scale-95 transition-all text-xs font-semibold whitespace-nowrap ${accentPillCls}`}
          title="In-Ear Monitor Target Tuning & Soundstage"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span className="tracking-wide text-[11px] font-bold">{getIEMLabel()}</span>
        </button>

        <button
          onClick={() => setEqualizerOpen(true)}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-full border active:scale-95 transition-all text-xs font-semibold whitespace-nowrap ${accentPillCls}`}
          title="Open 10-Band Studio DSP Equalizer"
        >
          <span className={`w-2 h-2 rounded-full ${equalizer.enabled ? 'bg-emerald-500 animate-pulse' : 'bg-emerald-500/40'} shrink-0`} />
          <span className="font-mono text-[11px] font-bold tracking-wider">10-BAND DSP</span>
        </button>
      </div>

      {/* 2. Brand Identity Row: NOVA NATURAL AUDIO + Live Alert + Theme Switch + Sign Out */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div
          onClick={() => {
            const current = Number(sessionStorage.getItem('logo_taps') || '0') + 1;
            sessionStorage.setItem('logo_taps', String(current));
            if (current >= 3) {
              sessionStorage.removeItem('logo_taps');
              window.location.href = '/admin';
            } else {
              setTimeout(() => sessionStorage.removeItem('logo_taps'), 2000);
            }
          }}
          className="flex items-center gap-2.5 cursor-pointer active:scale-95 transition-transform min-w-0"
          title="NOVA Natural Audio (Tap 3x to open Admin Portal)"
        >
          <div className={`w-9 h-9 rounded-2xl overflow-hidden shadow-lg border bg-black flex items-center justify-center shrink-0 ${
            isLight ? 'border-white/80' : 'border-white/15'
          }`}>
            <img
              src="/logo.png"
              alt="NOVA"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>

          <div className="flex flex-col leading-none min-w-0">
            <span className={`text-base font-black tracking-wider uppercase truncate ${glass.heading}`}>
              NOVA
            </span>
            <span className={`text-[10px] font-bold tracking-widest uppercase mt-0.5 truncate ${
              isLight ? 'text-emerald-700' : 'text-emerald-400'
            }`}>
              NATURAL AUDIO
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => requestNotificationPermission()}
            title="Enable Live Notification & Lock Screen Controls"
            className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full border active:scale-95 transition-all text-xs font-bold whitespace-nowrap ${accentPillCls}`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Live Alert</span>
          </button>

          <button
            key={squashKey}
            onClick={toggleGlassMode}
            title={isLight ? 'Switch to Dark Smoked Glass' : 'Switch to Warm Light Glass'}
            aria-label={isLight ? 'Switch to Dark Smoked Glass' : 'Switch to Warm Light Glass'}
            className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors active:scale-90 ${squashKey > 0 ? 'nova-toggle-squash' : ''} ${iconBtnCls}`}
          >
            {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>

          {onLogout && (
            <button
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors active:scale-95 ${iconBtnCls}`}
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 3. Section Title & Subtitle */}
      {title ? (
        <div className="mt-1">
          <h1 className={`text-2xl font-bold tracking-tight ${glass.heading}`}>
            {title}
          </h1>
          {subtitle && (
            <p className={`text-xs font-medium mt-0.5 ${glass.muted}`}>
              {subtitle}
            </p>
          )}
        </div>
      ) : null}
    </header>
  );
};
