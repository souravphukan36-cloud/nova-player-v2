import warmGlassBg from '../assets/images/admin_glass_warm_1798579848552.jpg';
import darkGlassBg from '../assets/images/admin_glass_dark_1798579847050.jpg';
import { SettingsState } from '../types';

export type AppThemeId = SettingsState['theme'];

export const WARM_GLASS_WALLPAPER = warmGlassBg;
export const DARK_GLASS_WALLPAPER = darkGlassBg;

export function isWarmGlassTheme(theme?: string): boolean {
  return theme === 'warm-light-glass';
}

export function isDarkGlassTheme(theme?: string): boolean {
  return theme === 'dark-smoked-glass';
}

export function isGlassTheme(theme?: string): boolean {
  return theme === 'warm-light-glass' || theme === 'dark-smoked-glass';
}

export function isLightTheme(theme?: string): boolean {
  return (
    theme === 'light' ||
    theme === 'light-silver' ||
    theme === 'warm-light' ||
    theme === 'warm-light-glass'
  );
}

export function getGlassWallpaper(theme?: string): string | null {
  if (theme === 'warm-light-glass') return warmGlassBg;
  if (theme === 'dark-smoked-glass') return darkGlassBg;
  return null;
}

export interface GlassSurfaceTokens {
  isGlass: boolean;
  isLight: boolean;
  wallpaper: string | null;
  scrim: string;
  shell: string;
  card: string;
  cardHover: string;
  subRow: string;
  chip: string;
  chipActive: string;
  input: string;
  modal: string;
  dock: string;
  miniPlayer: string;
  divider: string;
  heading: string;
  muted: string;
  subtle: string;
}

export function getGlassTokens(theme?: string): GlassSurfaceTokens {
  const isLight = isLightTheme(theme);
  const isGlass = isGlassTheme(theme);

  if (theme === 'warm-light-glass') {
    return {
      isGlass: true,
      isLight: true,
      wallpaper: warmGlassBg,
      scrim: 'bg-[#F5EFE6]/25',
      shell: 'bg-white/46 border border-white/75 shadow-[0_24px_60px_rgba(31,38,135,0.12)] backdrop-blur-2xl',
      card: 'bg-white/60 border border-white/75 shadow-[0_12px_32px_rgba(31,38,135,0.07)] backdrop-blur-xl',
      cardHover: 'hover:bg-white/75 active:bg-white/85',
      subRow: 'bg-white/50 border border-slate-900/[0.08]',
      chip: 'bg-white/60 hover:bg-white/85 text-slate-800 border border-white/75 shadow-sm backdrop-blur-lg',
      chipActive: 'bg-blue-600 text-white border border-blue-600/20 shadow-[0_6px_16px_rgba(37,99,235,0.28)]',
      input: 'bg-white/72 border border-slate-900/12 text-slate-900 placeholder:text-slate-500 backdrop-blur-xl focus:border-blue-600',
      modal: 'bg-white/90 border border-white/80 text-slate-900 shadow-[0_24px_60px_rgba(15,23,42,0.2)] backdrop-blur-2xl',
      dock: 'bg-white/66 border border-white/80 shadow-[0_18px_40px_rgba(31,38,135,0.16)] backdrop-blur-2xl',
      miniPlayer: 'bg-white/68 border border-white/80 text-slate-900 shadow-[0_14px_32px_rgba(31,38,135,0.14)] backdrop-blur-2xl',
      divider: 'bg-slate-900/[0.08]',
      heading: 'text-slate-900',
      muted: 'text-slate-600',
      subtle: 'text-slate-500',
    };
  }

  if (theme === 'dark-smoked-glass') {
    return {
      isGlass: true,
      isLight: false,
      wallpaper: darkGlassBg,
      scrim: 'bg-[#050811]/55',
      shell: 'bg-white/[0.06] border border-white/[0.14] shadow-[0_24px_64px_rgba(0,0,0,0.48)] backdrop-blur-2xl',
      card: 'bg-white/[0.07] border border-white/[0.13] shadow-[0_16px_40px_rgba(0,0,0,0.34)] backdrop-blur-xl',
      cardHover: 'hover:bg-white/[0.11] active:bg-white/[0.15]',
      subRow: 'bg-white/[0.05] border border-white/[0.10]',
      chip: 'bg-white/[0.07] hover:bg-white/[0.13] text-white/88 border border-white/[0.13] backdrop-blur-lg',
      chipActive: 'bg-blue-500 text-white border border-blue-400/40 shadow-[0_6px_18px_rgba(59,130,246,0.3)]',
      input: 'bg-white/[0.07] border border-white/14 text-white placeholder:text-white/45 backdrop-blur-xl focus:border-blue-400',
      modal: 'bg-[#0F1420]/94 border border-white/15 text-white shadow-[0_24px_64px_rgba(0,0,0,0.62)] backdrop-blur-2xl',
      dock: 'bg-[#0B101C]/72 border border-white/[0.15] shadow-[0_20px_48px_rgba(0,0,0,0.55)] backdrop-blur-2xl',
      miniPlayer: 'bg-[#0D1321]/74 border border-white/[0.14] text-white shadow-[0_16px_38px_rgba(0,0,0,0.5)] backdrop-blur-2xl',
      divider: 'bg-white/[0.09]',
      heading: 'text-white',
      muted: 'text-white/65',
      subtle: 'text-white/45',
    };
  }

  return {
    isGlass: false,
    isLight,
    wallpaper: null,
    scrim: '',
    shell: isLight ? 'bg-white border border-black/[0.06]' : 'bg-[#18191E] border border-white/5',
    card: isLight ? 'bg-white border border-black/[0.06] shadow-sm' : 'bg-[#18191E] border border-white/5 shadow-sm',
    cardHover: isLight ? 'hover:bg-neutral-50 active:bg-neutral-100' : 'hover:bg-white/5 active:bg-white/10',
    subRow: isLight ? 'bg-neutral-50/70 border border-neutral-200/70' : 'bg-black/20 border border-white/5',
    chip: isLight
      ? 'bg-neutral-100 hover:bg-neutral-200/80 text-neutral-900 border border-black/10'
      : 'bg-[#1a1e28] hover:bg-[#222838] text-white/85 border border-white/5',
    chipActive: 'bg-emerald-500 text-black border border-emerald-500/30',
    input: isLight
      ? 'bg-white border border-neutral-300 text-neutral-900 placeholder:text-neutral-400'
      : 'bg-white/10 border border-white/10 text-white placeholder:text-white/40',
    modal: isLight
      ? 'bg-white border border-neutral-200 text-neutral-900 shadow-xl'
      : 'bg-[#12141C] border border-white/10 text-white shadow-2xl',
    dock: isLight
      ? 'bg-white/95 border-t border-neutral-200/90 shadow-[0_-4px_12px_rgba(0,0,0,0.05)] backdrop-blur-2xl'
      : 'bg-black/95 border-t border-white/10 backdrop-blur-2xl',
    miniPlayer: isLight
      ? 'bg-white/95 text-neutral-900 border border-neutral-200/90 backdrop-blur-xl shadow-[0_12px_28px_-4px_rgba(0,0,0,0.12)]'
      : 'bg-[#12141C]/95 text-white border border-white/10 backdrop-blur-xl',
    divider: isLight ? 'bg-neutral-100' : 'bg-white/[0.06]',
    heading: isLight ? 'text-neutral-900' : 'text-white',
    muted: isLight ? 'text-neutral-600' : 'text-white/55',
    subtle: isLight ? 'text-neutral-500' : 'text-white/40',
  };
}
