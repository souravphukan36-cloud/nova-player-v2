import React, { useState, useMemo, useEffect } from 'react';
import {
  Search as SearchIcon,
  X,
  Music,
  Heart,
  Play,
  CheckCircle2,
  Sparkles,
  CloudRain,
  Sun,
  Flame,
  Headphones,
  Music2,
  Compass,
  ChevronRight,
  Pause,
  AudioLines,
  ArrowUpRight,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { isCoverArtImage, DEFAULT_FALLBACK_ART, getResolvedCoverArt } from '../utils/dynamicColor';
import { getGlassTokens, isLightTheme } from '../utils/glassTheme';
import { LiquidHeart } from './MotionPrimitives';

interface MoodCategory {
  id: string;
  name: string;
  subtitle: string;
  accentLight: string;
  accentDark: string;
  tintLight: string;
  tintDark: string;
  icon: 'heart' | 'cloud-rain' | 'sun' | 'flame' | 'headphones' | 'music2' | 'sparkles' | 'compass';
  keywords: string[];
}

const MOOD_CATEGORIES: MoodCategory[] = [
  {
    id: 'romantic',
    name: 'Romantic',
    subtitle: 'Heartfelt melodies & tender strings',
    accentLight: '#be123c',
    accentDark: '#fb7185',
    tintLight: 'from-rose-500/12 via-white/75 to-white/60 border-rose-500/20',
    tintDark: 'from-rose-500/18 via-white/[0.07] to-white/[0.04] border-rose-400/22',
    icon: 'heart',
    keywords: ['raabta', 'dil jhoom', 'kaise hua', 'arz kiya hai', 'jo tum mere ho', 'surili', 'romantic', 'love', 'romance'],
  },
  {
    id: 'sad',
    name: 'Melancholy',
    subtitle: 'Late-night vocals & reflective songs',
    accentLight: '#1d4ed8',
    accentDark: '#60a5fa',
    tintLight: 'from-blue-500/12 via-white/75 to-white/60 border-blue-500/20',
    tintDark: 'from-blue-500/18 via-white/[0.07] to-white/[0.04] border-blue-400/22',
    icon: 'cloud-rain',
    keywords: ['choo lo', 'faasle', 'the last letter', 'bairan', 'muntazir', 'sad', 'melancholy', 'pain'],
  },
  {
    id: 'rainy',
    name: 'Rainy Day',
    subtitle: 'Warm acoustic calm for quiet afternoons',
    accentLight: '#0f766e',
    accentDark: '#2dd4bf',
    tintLight: 'from-teal-500/12 via-white/75 to-white/60 border-teal-500/20',
    tintDark: 'from-teal-500/18 via-white/[0.07] to-white/[0.04] border-teal-400/22',
    icon: 'cloud-rain',
    keywords: ['rain', 'monsoon', 'choo lo', 'lo-fi', 'ambient', 'acoustic', 'cozy', 'tea'],
  },
  {
    id: 'sunny',
    name: 'Feel Good',
    subtitle: 'Bright grooves & uplifting energy',
    accentLight: '#b45309',
    accentDark: '#fbbf24',
    tintLight: 'from-amber-500/14 via-white/75 to-white/60 border-amber-500/22',
    tintDark: 'from-amber-500/18 via-white/[0.07] to-white/[0.04] border-amber-400/22',
    icon: 'sun',
    keywords: ['come and get your love', 'nadaan parinde', 'sun', 'happy', 'bright', 'upbeat', 'energy', 'retro'],
  },
  {
    id: 'party',
    name: 'High Energy',
    subtitle: 'Punchy bass & weekend momentum',
    accentLight: '#6d28d9',
    accentDark: '#a78bfa',
    tintLight: 'from-violet-500/12 via-white/75 to-white/60 border-violet-500/20',
    tintDark: 'from-violet-500/18 via-white/[0.07] to-white/[0.04] border-violet-400/22',
    icon: 'flame',
    keywords: ['black star', 'cyber bass', 'party', 'rock', 'dance', 'electronic', 'club', 'bass'],
  },
  {
    id: 'lofi',
    name: 'Lo-Fi & Chill',
    subtitle: 'Gentle focus & midnight study vibes',
    accentLight: '#4338ca',
    accentDark: '#818cf8',
    tintLight: 'from-indigo-500/12 via-white/75 to-white/60 border-indigo-500/20',
    tintDark: 'from-indigo-500/18 via-white/[0.07] to-white/[0.04] border-indigo-400/22',
    icon: 'headphones',
    keywords: ['the last letter', 'lo-fi', 'ambient', 'chill', 'study', 'relax', 'midnight'],
  },
  {
    id: 'acoustic',
    name: 'Acoustic',
    subtitle: 'Unplugged guitars & intimate vocals',
    accentLight: '#15803d',
    accentDark: '#4ade80',
    tintLight: 'from-emerald-500/12 via-white/75 to-white/60 border-emerald-500/20',
    tintDark: 'from-emerald-500/18 via-white/[0.07] to-white/[0.04] border-emerald-400/22',
    icon: 'music2',
    keywords: ['arz kiya hai', 'aaoge tum kabhi', 'somewhere only we know', 'acoustic', 'unplugged', 'guitar', 'indie'],
  },
  {
    id: 'retro',
    name: '90s Classics',
    subtitle: 'Timeless evergreens & golden hits',
    accentLight: '#c2410c',
    accentDark: '#fb923c',
    tintLight: 'from-orange-500/12 via-white/75 to-white/60 border-orange-500/20',
    tintDark: 'from-orange-500/18 via-white/[0.07] to-white/[0.04] border-orange-400/22',
    icon: 'compass',
    keywords: ['pal pal', 'kishore', 'rafi', 'mukesh', 'lata', 'retro', 'classic', '90s', 'golden', 'purane'],
  },
  {
    id: 'sufi',
    name: 'Soul & Sufi',
    subtitle: 'Devotional calm & spiritual depth',
    accentLight: '#a16207',
    accentDark: '#facc15',
    tintLight: 'from-yellow-500/12 via-white/75 to-white/60 border-yellow-600/20',
    tintDark: 'from-yellow-500/16 via-white/[0.07] to-white/[0.04] border-yellow-400/22',
    icon: 'sparkles',
    keywords: ['bhajan', 'aarti', 'hanuman', 'shiva', 'krishna', 'ram', 'sufi', 'spiritual', 'mystic', 'qawwali', 'devotional'],
  },
];

type QuickFilter = 'all' | 'offline' | 'favorites' | 'lossless' | 'indie';

interface SearchTabProps {
  onOpenArtistProfile?: (artistName: string) => void;
}

export const SearchTab: React.FC<SearchTabProps> = ({ onOpenArtistProfile }) => {
  const {
    tracks,
    currentTrack,
    isPlaying,
    playTrack,
    toggleFavorite,
    settings,
    downloadedTrackIds,
  } = usePlayer();

  const [query, setQuery] = useState('');
  const [activeMood, setActiveMood] = useState<MoodCategory | null>(null);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [searchFocused, setSearchFocused] = useState(false);
  const [visibleCount, setVisibleCount] = useState(60);

  useEffect(() => {
    setVisibleCount(60);
  }, [query, activeMood, quickFilter]);

  const isLight = isLightTheme(settings.theme);
  const glass = getGlassTokens(settings.theme);

  const hairline = isLight ? 'border-slate-900/[0.07]' : 'border-white/[0.08]';
  const rowHover = isLight ? 'hover:bg-slate-900/[0.04]' : 'hover:bg-white/[0.06]';
  const activeAccentText = glass.isGlass
    ? isLight ? 'text-blue-700' : 'text-blue-300'
    : isLight ? 'text-emerald-700' : 'text-emerald-400';

  const quickFilters: { id: QuickFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'offline', label: 'Offline' },
    { id: 'favorites', label: 'Favorites' },
    { id: 'lossless', label: 'Lossless' },
    { id: 'indie', label: 'Indie' },
  ];

  const handleSelectMood = (mood: MoodCategory) => {
    if (activeMood?.id === mood.id) {
      setActiveMood(null);
      setQuery('');
    } else {
      setActiveMood(mood);
      setQuery(mood.name);
    }
  };

  const handleClearSearch = () => {
    setQuery('');
    setActiveMood(null);
    setQuickFilter('all');
  };

  const hasActiveSearch = Boolean(query.trim() || activeMood || quickFilter !== 'all');

  const filteredTracks = useMemo(() => {
    const trimmed = query.trim();
    const q = trimmed.toLowerCase();

    return tracks.filter((track) => {
      const isOffline = downloadedTrackIds.has(track.id) || Boolean(track.isDownloaded);

      if (quickFilter === 'offline' && !isOffline) return false;
      if (quickFilter === 'favorites' && !track.isFavorite) return false;
      if (quickFilter === 'lossless') {
        const fmt = (track.format || '').toLowerCase();
        if (fmt !== 'flac' && fmt !== 'wav' && fmt !== 'alac') return false;
      }
      if (quickFilter === 'indie') {
        const hay = `${track.genre || ''} ${track.album || ''} ${track.artist || ''}`.toLowerCase();
        if (!hay.includes('indie') && !hay.includes('acoustic') && !hay.includes('lo-fi')) return false;
      }

      if (activeMood && (!trimmed || trimmed === activeMood.name)) {
        const hay = `${track.title} ${track.artist} ${track.album} ${track.genre || ''}`.toLowerCase();
        return activeMood.keywords.some((keyword) => hay.includes(keyword));
      }

      if (!trimmed) {
        return quickFilter !== 'all';
      }

      if (q === 'offline ready' || q === 'offline' || q === 'downloaded') return isOffline;
      if (q === 'favourites' || q === 'favorites' || q === 'favorite') return Boolean(track.isFavorite);

      return (
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        track.album.toLowerCase().includes(q) ||
        (track.genre || '').toLowerCase().includes(q) ||
        (track.format || '').toLowerCase().includes(q) ||
        (track.folder || '').toLowerCase().includes(q)
      );
    });
  }, [tracks, downloadedTrackIds, quickFilter, activeMood, query]);

  // Single-pass mood counts so every mood card shows real library data
  const moodCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of MOOD_CATEGORIES) counts[m.id] = 0;
    for (const t of tracks) {
      const hay = `${t.title} ${t.artist} ${t.album} ${t.genre || ''}`.toLowerCase();
      for (const m of MOOD_CATEGORIES) {
        if (m.keywords.some((kw) => hay.includes(kw))) {
          counts[m.id]++;
        }
      }
    }
    return counts;
  }, [tracks]);

  // Top artists extracted dynamically from catalog
  const topArtists = useMemo(() => {
    const map = new Map<string, { name: string; count: number; coverArt: string }>();
    for (const t of tracks) {
      const name = t.artist || 'Indie Artist';
      const existing = map.get(name);
      if (existing) {
        existing.count++;
        if (!isCoverArtImage(existing.coverArt) && isCoverArtImage(t.coverArt)) {
          existing.coverArt = t.coverArt;
        }
      } else {
        map.set(name, { name, count: 1, coverArt: t.coverArt || '' });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [tracks]);

  const unheardTracks = useMemo(() => {
    return [...tracks]
      .sort((a, b) => (a.playCount || 0) - (b.playCount || 0))
      .slice(0, 12);
  }, [tracks]);

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const topMatch = filteredTracks.length > 0 ? filteredTracks[0] : null;
  const remainingTracks = topMatch ? filteredTracks.slice(1) : filteredTracks;
  const visibleRemaining = remainingTracks.slice(0, visibleCount);

  const renderMoodIcon = (iconName: MoodCategory['icon'], color: string) => {
    const cls = 'w-[18px] h-[18px]';
    switch (iconName) {
      case 'heart': return <Heart className={cls} style={{ color }} />;
      case 'cloud-rain': return <CloudRain className={cls} style={{ color }} />;
      case 'sun': return <Sun className={cls} style={{ color }} />;
      case 'flame': return <Flame className={cls} style={{ color }} />;
      case 'headphones': return <Headphones className={cls} style={{ color }} />;
      case 'music2': return <Music2 className={cls} style={{ color }} />;
      case 'sparkles': return <Sparkles className={cls} style={{ color }} />;
      default: return <Compass className={cls} style={{ color }} />;
    }
  };

  return (
    <div className="space-y-6 pb-52 px-4 sm:px-6 select-none nova-handoff">
      {/* Page Header */}
      <div className="pt-1 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className={`text-2xl sm:text-3xl font-extrabold tracking-tight leading-none ${glass.heading}`}>
            Search
          </h2>
          <p className={`text-xs sm:text-[13px] mt-1.5 tabular-nums ${glass.muted}`}>
            {tracks.length.toLocaleString()} songs · {topArtists.length > 0 ? `${topArtists.length}+ artists` : 'Ready to browse'} · instant filter
          </p>
        </div>
        {hasActiveSearch && (
          <button
            onClick={handleClearSearch}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors active:scale-95 ${glass.chip}`}
          >
            Reset
          </button>
        )}
      </div>

      {/* Unified Search Shell + Scope Filters */}
      <div className="space-y-3">
        <div
          className={`nova-search-shell relative flex items-center w-full ${
            searchFocused || query.trim() ? 'scale-[1.005]' : ''
          }`}
        >
          <SearchIcon
            className={`absolute left-4 w-[18px] h-[18px] pointer-events-none transition-colors ${
              searchFocused
                ? isLight ? 'text-blue-600' : 'text-blue-400'
                : glass.subtle
            }`}
          />
          <input
            id="search-input"
            type="text"
            maxLength={120}
            value={query}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onChange={(e) => {
              setQuery(e.target.value.slice(0, 120));
              if (activeMood && e.target.value !== activeMood.name) {
                setActiveMood(null);
              }
            }}
            placeholder="Search songs, artists, albums, or formats..."
            className={`w-full min-h-[50px] pl-12 pr-12 py-3 text-sm font-medium rounded-2xl focus:outline-none transition-all duration-200 ${
              searchFocused
                ? isLight
                  ? 'shadow-[0_14px_32px_rgba(37,99,235,0.16)]'
                  : 'shadow-[0_16px_38px_rgba(0,0,0,0.45)]'
                : 'shadow-sm'
            } ${glass.input}`}
          />
          {query && (
            <button
              onClick={() => {
                setQuery('');
                setActiveMood(null);
              }}
              aria-label="Clear search"
              className={`absolute right-2.5 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl transition-colors active:scale-90 ${glass.muted} ${rowHover}`}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Clean Interactive Filter Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {quickFilters.map((chip) => {
            const isActive = quickFilter === chip.id;
            return (
              <button
                key={chip.id}
                onClick={() => setQuickFilter(chip.id)}
                className={`px-3.5 min-h-[36px] rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 ${
                  isActive
                    ? glass.chipActive
                    : glass.chip
                }`}
                style={isActive && !glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Mood Banner (Dual-Theme Safe) */}
      {activeMood && (
        <div
          className={`p-4 rounded-3xl border bg-gradient-to-r flex items-center justify-between gap-3 backdrop-blur-xl shadow-sm ${
            isLight ? activeMood.tintLight : activeMood.tintDark
          }`}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border ${
                isLight ? 'bg-white/80 border-slate-900/[0.08]' : 'bg-white/[0.09] border-white/[0.12]'
              }`}
            >
              {renderMoodIcon(activeMood.icon, isLight ? activeMood.accentLight : activeMood.accentDark)}
            </div>
            <div className="min-w-0">
              <h3 className={`text-sm font-bold truncate ${glass.heading}`}>
                {activeMood.name}
              </h3>
              <p className={`text-xs truncate mt-0.5 ${glass.muted}`}>
                {activeMood.subtitle} · {filteredTracks.length} tracks
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {filteredTracks.length > 0 && (
              <button
                onClick={() => playTrack(filteredTracks[0], filteredTracks)}
                className={`px-4 min-h-[38px] rounded-xl text-xs font-bold flex items-center gap-1.5 transition-transform active:scale-95 shadow-sm ${
                  glass.isGlass ? 'bg-blue-600 text-white' : 'text-black'
                }`}
                style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Play</span>
              </button>
            )}
            <button
              onClick={handleClearSearch}
              aria-label="Clear mood filter"
              className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl transition-colors ${glass.chip}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Results View vs Discovery Browse View */}
      {hasActiveSearch ? (
        <div className="space-y-5">
          {/* Quiet Results Count Header */}
          <div className={`flex items-center justify-between text-xs border-b pb-2.5 ${hairline} ${glass.muted}`}>
            <span className="truncate pr-3">
              {query.trim()
                ? <>Matches for <span className={`font-semibold ${glass.heading}`}>"{query.trim()}"</span></>
                : <>Filtered: <span className={`font-semibold capitalize ${glass.heading}`}>{quickFilter}</span></>}
            </span>
            <span className="tabular-nums font-medium shrink-0">
              {filteredTracks.length} {filteredTracks.length === 1 ? 'track' : 'tracks'}
            </span>
          </div>

          {filteredTracks.length === 0 ? (
            <div className={`text-center py-14 px-6 rounded-3xl space-y-3 ${glass.card}`}>
              <div className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center ${isLight ? 'bg-slate-900/[0.06]' : 'bg-white/[0.08]'}`}>
                <SearchIcon className={`w-5 h-5 ${glass.subtle}`} />
              </div>
              <div className="space-y-1">
                <p className={`text-sm font-bold ${glass.heading}`}>No matching songs</p>
                <p className={`text-xs max-w-xs mx-auto ${glass.muted}`}>
                  Try another artist name, clear the active filter, or pick a mood below.
                </p>
              </div>
              <button
                onClick={handleClearSearch}
                className={`mt-1 px-5 py-2.5 rounded-xl text-xs font-bold transition-transform active:scale-95 ${glass.chip}`}
              >
                Back to Browse
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Top Match Spotlight Card */}
              {topMatch && (
                <div
                  onClick={() => playTrack(topMatch, filteredTracks)}
                  className={`p-4 rounded-3xl cursor-pointer transition-all group ${glass.card} ${glass.cardHover}`}
                >
                  <div className="flex items-center gap-4">
                    <div
                      className="w-[68px] h-[68px] sm:w-[76px] sm:h-[76px] rounded-2xl flex-shrink-0 shadow-md overflow-hidden relative flex items-center justify-center"
                      style={{ background: isCoverArtImage(topMatch.coverArt) ? undefined : topMatch.coverArt }}
                    >
                      {isCoverArtImage(topMatch.coverArt) ? (
                        <img
                          src={getResolvedCoverArt(topMatch.coverArt)}
                          alt={topMatch.title}
                          decoding="async"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const img = e.currentTarget as HTMLImageElement;
                            img.onerror = null;
                            img.src = DEFAULT_FALLBACK_ART;
                          }}
                        />
                      ) : (
                        <Music className="w-6 h-6 text-white/75" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className={`text-[11px] font-semibold ${activeAccentText}`}>Top match</p>
                      <h3 className={`text-base font-extrabold truncate mt-0.5 ${glass.heading}`}>
                        {topMatch.title}
                      </h3>
                      <p className={`text-xs truncate mt-1 ${glass.muted}`}>
                        {topMatch.artist}
                        <span aria-hidden="true"> · </span>
                        {topMatch.album || 'Single'}
                        <span aria-hidden="true"> · </span>
                        <span className="uppercase tabular-nums">{topMatch.format}</span>
                        {(downloadedTrackIds.has(topMatch.id) || topMatch.isDownloaded) && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className={isLight ? 'text-emerald-700 font-medium' : 'text-emerald-400 font-medium'}>Offline</span>
                          </>
                        )}
                      </p>
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        playTrack(topMatch, filteredTracks);
                      }}
                      aria-label={`Play ${topMatch.title}`}
                      className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-md transition-transform group-hover:scale-105 active:scale-95 ${
                        glass.isGlass ? 'bg-blue-600 text-white' : 'text-black'
                      }`}
                      style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
                    >
                      {currentTrack?.id === topMatch.id && isPlaying ? (
                        <Pause className="w-5 h-5 fill-current" />
                      ) : (
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Unified Frosted Tracklist Container */}
              {visibleRemaining.length > 0 && (
                <div className={`rounded-3xl overflow-hidden ${glass.card}`}>
                  <div className={`px-4 py-3 border-b flex items-center justify-between text-xs ${hairline} ${glass.muted}`}>
                    <span className="font-semibold">More results</span>
                    <span className="tabular-nums">{remainingTracks.length}</span>
                  </div>
                  <div className={`divide-y ${isLight ? 'divide-slate-900/[0.06]' : 'divide-white/[0.07]'}`}>
                    {visibleRemaining.map((track, idx) => {
                      const isCurrent = currentTrack?.id === track.id;
                      const isOffline = downloadedTrackIds.has(track.id) || Boolean(track.isDownloaded);
                      return (
                        <div
                          key={track.id}
                          onClick={() => playTrack(track, filteredTracks)}
                          className={`flex items-center gap-3 px-3.5 sm:px-4 py-2.5 min-h-[64px] cursor-pointer transition-colors ${
                            isCurrent
                              ? isLight ? 'bg-blue-500/[0.08]' : 'bg-blue-500/[0.12]'
                              : rowHover
                          }`}
                        >
                          <span className={`hidden sm:flex w-6 text-[11px] font-mono tabular-nums justify-center shrink-0 ${isCurrent ? activeAccentText : glass.subtle}`}>
                            {isCurrent && isPlaying ? <AudioLines className="w-3.5 h-3.5" /> : idx + 2}
                          </span>

                          <div
                            className="w-11 h-11 rounded-xl flex-shrink-0 overflow-hidden relative flex items-center justify-center shadow-sm"
                            style={{ background: isCoverArtImage(track.coverArt) ? undefined : track.coverArt }}
                          >
                            {isCoverArtImage(track.coverArt) ? (
                              <img
                                src={getResolvedCoverArt(track.coverArt)}
                                alt={track.title}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover"
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  const img = e.currentTarget as HTMLImageElement;
                                  img.onerror = null;
                                  img.src = DEFAULT_FALLBACK_ART;
                                }}
                              />
                            ) : (
                              <Music className="w-4 h-4 text-white/70" />
                            )}
                            {isCurrent && isPlaying && (
                              <div className="sm:hidden absolute inset-0 bg-black/45 flex items-center justify-center">
                                <AudioLines className="w-4 h-4 text-white" />
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <h4 className={`text-[13px] font-bold truncate ${isCurrent ? activeAccentText : glass.heading}`}>
                              {track.title}
                            </h4>
                            <p className={`text-[11px] truncate mt-0.5 ${glass.muted}`}>
                              {track.artist}
                              <span aria-hidden="true"> · </span>
                              <span className="uppercase">{track.format}</span>
                              {isOffline && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span className={isLight ? 'text-emerald-700 font-medium' : 'text-emerald-400 font-medium'}>
                                    <CheckCircle2 className="w-2.5 h-2.5 inline mr-0.5 -mt-0.5" />Offline
                                  </span>
                                </>
                              )}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <span className={`text-[11px] font-mono tabular-nums pr-1 ${glass.subtle}`}>
                              {formatTime(track.duration)}
                            </span>
                            <LiquidHeart
                              liked={Boolean(track.isFavorite)}
                              onToggle={(e) => {
                                e.stopPropagation();
                                toggleFavorite(track.id);
                              }}
                              sizeClass="w-4 h-4"
                              className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl ${rowHover}`}
                              inactiveClass={`${glass.subtle} hover:text-rose-500`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {remainingTracks.length > visibleCount && (
                    <div className={`p-3 border-t flex justify-center ${hairline}`}>
                      <button
                        onClick={() => setVisibleCount((prev) => prev + 60)}
                        className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-transform active:scale-95 ${glass.chip}`}
                      >
                        Show more ({remainingTracks.length - visibleCount} remaining)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-7 pt-1">
          {/* Section 1: Browse by Mood (Dual-Theme Frosted Editorial Grid) */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h3 className={`text-base font-extrabold tracking-tight ${glass.heading}`}>
                Browse by mood
              </h3>
              <span className={`text-xs ${glass.subtle}`}>9 curated vibes</span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
              {MOOD_CATEGORIES.map((mood) => {
                const count = moodCounts[mood.id] || 0;
                const accent = isLight ? mood.accentLight : mood.accentDark;
                return (
                  <button
                    key={mood.id}
                    id={`mood-card-${mood.id}`}
                    onClick={() => handleSelectMood(mood)}
                    className={`relative p-3.5 sm:p-4 rounded-2xl border bg-gradient-to-br text-left transition-all duration-200 backdrop-blur-xl hover:-translate-y-0.5 active:scale-[0.98] flex flex-col justify-between min-h-[104px] sm:min-h-[116px] shadow-sm group ${
                      isLight ? mood.tintLight : mood.tintDark
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 w-full">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition-transform duration-200 group-hover:scale-105 ${
                          isLight ? 'bg-white/75 border-slate-900/[0.06]' : 'bg-white/[0.08] border-white/[0.10]'
                        }`}
                      >
                        {renderMoodIcon(mood.icon, accent)}
                      </div>
                      <ArrowUpRight className={`w-4 h-4 opacity-40 group-hover:opacity-90 transition-opacity ${glass.muted}`} />
                    </div>

                    <div className="pt-3 min-w-0">
                      <h4 className={`text-sm font-bold tracking-tight truncate ${glass.heading}`}>
                        {mood.name}
                      </h4>
                      <p className={`text-[11px] truncate mt-0.5 tabular-nums ${glass.muted}`}>
                        {count > 0 ? `${count} tracks` : mood.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section 2: Top Artists Quick Access */}
          {topArtists.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h3 className={`text-base font-extrabold tracking-tight ${glass.heading}`}>
                  Popular artists
                </h3>
                <span className={`text-xs ${glass.subtle}`}>Tap to filter</span>
              </div>

              <div className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1 -mx-4 sm:-mx-6 px-4 sm:px-6">
                {topArtists.map((artist) => (
                  <button
                    key={artist.name}
                    onClick={() => {
                      if (onOpenArtistProfile) {
                        onOpenArtistProfile(artist.name);
                      } else {
                        setActiveMood(null);
                        setQuery(artist.name);
                      }
                    }}
                    className="flex-shrink-0 w-[84px] sm:w-[92px] text-center group active:scale-95 transition-transform"
                  >
                    <div
                      className={`w-[72px] h-[72px] sm:w-[80px] sm:h-[80px] mx-auto rounded-full overflow-hidden border shadow-md flex items-center justify-center ${
                        isLight ? 'border-white/90 bg-slate-200/70' : 'border-white/15 bg-white/[0.08]'
                      }`}
                    >
                      {isCoverArtImage(artist.coverArt) ? (
                        <img
                          src={getResolvedCoverArt(artist.coverArt)}
                          alt={artist.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const img = e.currentTarget as HTMLImageElement;
                            img.onerror = null;
                            img.src = DEFAULT_FALLBACK_ART;
                          }}
                        />
                      ) : (
                        <span className={`text-lg font-extrabold ${glass.heading}`}>
                          {artist.name.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <p className={`text-xs font-semibold truncate mt-2 ${glass.heading}`}>
                      {artist.name}
                    </p>
                    <p className={`text-[10px] tabular-nums ${glass.subtle}`}>
                      {artist.count} {artist.count === 1 ? 'song' : 'songs'}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Section 3: Rediscover (Unheard Songs Shelf) */}
          {settings.searchShowUnheardShelf !== false && unheardTracks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h3 className={`text-base font-extrabold tracking-tight ${glass.heading}`}>
                  Rediscover
                </h3>
                <span className={`text-xs ${glass.subtle}`}>Unheard picks</span>
              </div>

              <div className={`rounded-3xl overflow-hidden ${glass.card}`}>
                <div className={`divide-y ${isLight ? 'divide-slate-900/[0.06]' : 'divide-white/[0.07]'}`}>
                  {unheardTracks.slice(0, 6).map((track) => {
                    const isCurrent = currentTrack?.id === track.id;
                    return (
                      <div
                        key={track.id}
                        onClick={() => playTrack(track, tracks)}
                        className={`flex items-center gap-3 px-4 py-2.5 min-h-[62px] cursor-pointer transition-colors group ${rowHover}`}
                      >
                        <div
                          className="w-11 h-11 rounded-xl flex-shrink-0 overflow-hidden shadow-sm flex items-center justify-center"
                          style={{ background: isCoverArtImage(track.coverArt) ? undefined : track.coverArt }}
                        >
                          {isCoverArtImage(track.coverArt) ? (
                            <img
                              src={getResolvedCoverArt(track.coverArt)}
                              alt={track.title}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const img = e.currentTarget as HTMLImageElement;
                                img.onerror = null;
                                img.src = DEFAULT_FALLBACK_ART;
                              }}
                            />
                          ) : (
                            <Music className="w-4 h-4 text-white/70" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <h4 className={`text-[13px] font-bold truncate ${isCurrent ? activeAccentText : glass.heading}`}>
                            {track.title}
                          </h4>
                          <p className={`text-[11px] truncate mt-0.5 ${glass.muted}`}>
                            {track.artist}
                            <span aria-hidden="true"> · </span>
                            {track.album || 'Single'}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`text-[11px] font-mono tabular-nums ${glass.subtle}`}>
                            {formatTime(track.duration)}
                          </span>
                          <ChevronRight className={`w-4 h-4 opacity-40 group-hover:opacity-90 transition-opacity ${glass.muted}`} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Bottom spacer for miniplayer and bottom navigation */}
      <div className="h-28 w-full" aria-hidden="true" />
    </div>
  );
};
