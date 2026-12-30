import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Music,
  Disc,
  User,
  Folder,
  ListMusic,
  Tag,
  Plus,
  ArrowUpDown,
  MoreVertical,
  Play,
  Shuffle,
  Heart,
  Trash2,
  X,
  Check,
  ChevronRight,
  Download,
  CheckCircle2,
  Edit3,
  Save,
  HardDrive,
  ArrowLeft,
  AudioLines,
  Search as SearchIcon,
  TrendingUp,
  Zap,
  Moon,
  Guitar,
  CloudRain,
  Waves,
  Leaf,
  Drum,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { Track, Playlist, LibrarySubTab, SortOption, SortDirection } from '../types';
import { sanitizeText } from '../utils/security';
import { isCoverArtImage, DEFAULT_FALLBACK_ART, getResolvedCoverArt } from '../utils/dynamicColor';
import { getOfflineStorageStats, clearOfflineAudioStorage } from '../services/storageDb';
import { getGlassTokens, isLightTheme } from '../utils/glassTheme';
import {
  HoldToConfirmButton,
  LiquidHeart,
  OriginMenu,
  ProgressActionButton,
  SkeletonSongRows,
} from './MotionPrimitives';

interface LibraryTabProps {
  initialSubTab?: LibrarySubTab | 'favorites';
  initialArtist?: string | null;
  onClearInitialArtist?: () => void;
  onNavigateToSearch?: () => void;
}

interface VibeFilter {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  matches: (t: Track) => boolean;
}

const VIBE_FILTERS: VibeFilter[] = [
  {
    id: 'energy',
    label: 'High Energy',
    icon: Zap,
    matches: (t) => {
      const hay = `${t.genre || ''} ${t.title || ''}`.toLowerCase();
      return hay.includes('rock') || hay.includes('edm') || hay.includes('pop') || hay.includes('dance') || hay.includes('cyber') || hay.includes('fast');
    },
  },
  {
    id: 'latenight',
    label: 'Late Night',
    icon: Moon,
    matches: (t) => {
      const hay = `${t.genre || ''} ${t.title || ''}`.toLowerCase();
      return hay.includes('lo-fi') || hay.includes('ambient') || hay.includes('soul') || hay.includes('night') || hay.includes('drift') || hay.includes('dream');
    },
  },
  {
    id: 'acoustic',
    label: 'Acoustic',
    icon: Guitar,
    matches: (t) => {
      const hay = `${t.genre || ''} ${t.title || ''}`.toLowerCase();
      return hay.includes('acoustic') || hay.includes('folk') || hay.includes('classical') || hay.includes('unplugged') || hay.includes('guitar');
    },
  },
  {
    id: 'rain',
    label: 'Rain & Lo-Fi',
    icon: CloudRain,
    matches: (t) => {
      const hay = `${t.genre || ''} ${t.title || ''}`.toLowerCase();
      return hay.includes('chill') || hay.includes('ambient') || hay.includes('rain') || hay.includes('cloud') || hay.includes('mist');
    },
  },
  {
    id: 'bass',
    label: 'Sub-Bass',
    icon: Waves,
    matches: (t) => {
      const hay = `${t.genre || ''} ${t.title || ''}`.toLowerCase();
      return hay.includes('bass') || hay.includes('electronic') || hay.includes('cyber') || hay.includes('orbit') || hay.includes('drop');
    },
  },
  {
    id: 'zen',
    label: 'Zen Calm',
    icon: Leaf,
    matches: (t) => {
      const hay = `${t.genre || ''} ${t.title || ''}`.toLowerCase();
      return hay.includes('healing') || hay.includes('ambient') || hay.includes('peace') || hay.includes('zen') || hay.includes('forest');
    },
  },
  {
    id: 'folk',
    label: 'Folk & Roots',
    icon: Drum,
    matches: (t) => {
      const hay = `${t.artist || ''} ${t.genre || ''}`.toLowerCase();
      return hay.includes('sourav') || hay.includes('zubeen') || hay.includes('phukan') || hay.includes('folk') || hay.includes('bihu');
    },
  },
];

// Sort tracks by popularity (most played first), then favorites, then newest
function sortByMostPlayed(list: Track[]): Track[] {
  return [...list].sort((a, b) => {
    const playDiff = (b.playCount || 0) - (a.playCount || 0);
    if (playDiff !== 0) return playDiff;
    const favDiff = (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0);
    if (favDiff !== 0) return favDiff;
    return (b.dateAdded || 0) - (a.dateAdded || 0);
  });
}

export const LibraryTab: React.FC<LibraryTabProps> = ({
  initialSubTab,
  initialArtist,
  onClearInitialArtist,
  onNavigateToSearch,
}) => {
  const {
    tracks,
    playlists,
    currentTrack,
    isPlaying,
    playTrack,
    toggleFavorite,
    deleteTrack,
    createPlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    playNext,
    settings,
    downloadTrack,
    downloadedTrackIds,
    updateTrack,
  } = usePlayer();

  const isLight = isLightTheme(settings.theme);
  const glass = getGlassTokens(settings.theme);
  const hairline = isLight ? 'border-slate-900/[0.07]' : 'border-white/[0.08]';
  const rowDivider = isLight ? 'divide-slate-900/[0.06]' : 'divide-white/[0.07]';
  const rowHover = isLight ? 'hover:bg-slate-900/[0.04]' : 'hover:bg-white/[0.06]';
  const activeAccentText = glass.isGlass
    ? isLight ? 'text-blue-700' : 'text-blue-300'
    : isLight ? 'text-emerald-700' : 'text-emerald-400';

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadedFlashId, setDownloadedFlashId] = useState<string | null>(null);
  const [storageStats, setStorageStats] = useState<{ totalTracks: number; totalBytes: number } | null>(null);
  const [clearingStorage, setClearingStorage] = useState(false);

  const subTabBarRef = useRef<HTMLDivElement>(null);
  const subTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [subPillRect, setSubPillRect] = useState<{ left: number; width: number }>({ left: 0, width: 0 });

  // Edit track modal state
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editAlbum, setEditAlbum] = useState('');
  const [editCoverArt, setEditCoverArt] = useState('');

  const [activeSubTab, setActiveSubTab] = useState<LibrarySubTab>(
    initialSubTab && initialSubTab !== 'favorites'
      ? initialSubTab
      : settings.libraryDefaultSubTab || 'songs'
  );
  const [favoritesOnly, setFavoritesOnly] = useState(initialSubTab === 'favorites');
  const [sortOption, setSortOption] = useState<SortOption>('title');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [selectedArtistName, setSelectedArtistName] = useState<string | null>(initialArtist || null);
  const [showAllArtistSongs, setShowAllArtistSongs] = useState(false);
  const [selectedVibe, setSelectedVibe] = useState<string | null>(null);
  const [visibleSingersCount, setVisibleSingersCount] = useState(8);

  // Sync external navigation into Library (e.g. Home -> Liked / Artists / Albums, Search -> Artist Profile)
  useEffect(() => {
    if (!initialSubTab) return;
    if (initialSubTab === 'favorites') {
      setActiveSubTab('songs');
      setFavoritesOnly(true);
      setSelectedPlaylist(null);
      setSelectedArtistName(null);
    } else {
      setActiveSubTab(initialSubTab);
      setFavoritesOnly(false);
    }
  }, [initialSubTab]);

  useEffect(() => {
    if (initialArtist) {
      setSelectedArtistName(initialArtist);
      setShowAllArtistSongs(false);
      setTrackMenuId(null);
    }
  }, [initialArtist]);

  // Modals & menus
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [addToPlaylistTrack, setAddToPlaylistTrack] = useState<Track | null>(null);
  const [trackMenuId, setTrackMenuId] = useState<string | null>(null);

  const subTabs: { id: LibrarySubTab; label: string }[] = [
    { id: 'songs', label: 'Featured' },
    { id: 'artists', label: 'Artists' },
    { id: 'albums', label: 'Albums' },
    { id: 'playlists', label: 'Playlists' },
    { id: 'genres', label: 'Genres' },
    { id: 'folders', label: 'Folders' },
    { id: 'downloaded', label: 'Offline' },
  ];

  const PAGE_SIZE = 60;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    setTrackMenuId(null);
  }, [activeSubTab, sortOption, sortDir, selectedVibe, favoritesOnly, selectedArtistName, showAllArtistSongs]);

  useEffect(() => {
    if (!trackMenuId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTrackMenuId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [trackMenuId]);

  const handleClearOfflineStorage = async () => {
    setClearingStorage(true);
    await clearOfflineAudioStorage();
    const stats = await getOfflineStorageStats();
    setStorageStats(stats);
    setClearingStorage(false);
  };

  const openArtistProfile = (artistName: string) => {
    setSelectedArtistName(artistName);
    setShowAllArtistSongs(false);
    setTrackMenuId(null);
    const scroller = document.getElementById('main-scroll-view');
    if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeArtistProfile = () => {
    setSelectedArtistName(null);
    setShowAllArtistSongs(false);
    setTrackMenuId(null);
    if (onClearInitialArtist) onClearInitialArtist();
  };

  // O(1) track lookup map for playlists
  const trackById = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of tracks) map.set(t.id, t);
    return map;
  }, [tracks]);

  // Memoized sorting (used for Offline / Liked views)
  const sortedTracks = useMemo(() => {
    const copy = [...tracks];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortOption === 'title') cmp = a.title.localeCompare(b.title);
      else if (sortOption === 'artist') cmp = a.artist.localeCompare(b.artist);
      else if (sortOption === 'dateAdded') cmp = (b.dateAdded || 0) - (a.dateAdded || 0);
      else if (sortOption === 'duration') cmp = a.duration - b.duration;
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [tracks, sortOption, sortDir]);

  const activeVibeObj = useMemo(
    () => VIBE_FILTERS.find((c) => c.id === selectedVibe),
    [selectedVibe]
  );

  // Tracks filtered by optional vibe / favorites
  const vibeFilteredTracks = useMemo(() => {
    if (!activeVibeObj) return tracks;
    return tracks.filter(activeVibeObj.matches);
  }, [tracks, activeVibeObj]);

  const likedTracks = useMemo(() => {
    const list = sortedTracks.filter((t) => t.isFavorite);
    return activeVibeObj ? list.filter(activeVibeObj.matches) : list;
  }, [sortedTracks, activeVibeObj]);

  // Top Played highlights for curated Featured Library view (never dumps all 10,000 songs)
  const topPlayedTracks = useMemo(() => {
    return sortByMostPlayed(vibeFilteredTracks).slice(0, 8);
  }, [vibeFilteredTracks]);

  const downloadedTracks = useMemo(
    () => sortedTracks.filter((t) => downloadedTrackIds.has(t.id) || t.isDownloaded),
    [sortedTracks, downloadedTrackIds]
  );

  const favoritesCount = useMemo(() => {
    let count = 0;
    for (const t of tracks) if (t.isFavorite) count++;
    return count;
  }, [tracks]);

  // Single-pass vibe counts
  const vibeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const v of VIBE_FILTERS) counts[v.id] = 0;
    for (const t of tracks) {
      for (const v of VIBE_FILTERS) {
        if (v.matches(t)) counts[v.id]++;
      }
    }
    return counts;
  }, [tracks]);

  useEffect(() => {
    if (activeSubTab === 'downloaded') {
      getOfflineStorageStats().then(setStorageStats).catch(() => {});
    }
  }, [activeSubTab, downloadedTracks.length]);

  useEffect(() => {
    if (selectedArtistName) return;
    const updateSubPill = () => {
      const btn = subTabRefs.current[activeSubTab];
      if (!btn) return;
      setSubPillRect({ left: btn.offsetLeft, width: btn.offsetWidth });
    };
    updateSubPill();
    window.addEventListener('resize', updateSubPill);
    return () => window.removeEventListener('resize', updateSubPill);
  }, [activeSubTab, selectedArtistName]);

  // Single-pass O(N) grouping for Albums, Artists (with totalPlays & top songs!), Genres, Folders
  const { albums, artists, artistsByName, genres, folders } = useMemo(() => {
    const albumMap = new Map<string, Track[]>();
    const artistMap = new Map<string, Track[]>();
    const genreMap = new Map<string, Track[]>();
    const folderMap = new Map<string, Track[]>();

    for (const t of tracks) {
      const alb = t.album || 'Unknown Album';
      let aList = albumMap.get(alb);
      if (!aList) { aList = []; albumMap.set(alb, aList); }
      aList.push(t);

      const art = t.artist || 'Indie Artist';
      let arList = artistMap.get(art);
      if (!arList) { arList = []; artistMap.set(art, arList); }
      arList.push(t);

      const gen = t.genre || 'Music';
      let gList = genreMap.get(gen);
      if (!gList) { gList = []; genreMap.set(gen, gList); }
      gList.push(t);

      const fld = t.folder || 'NOVA Private Library';
      let fList = folderMap.get(fld);
      if (!fList) { fList = []; folderMap.set(fld, fList); }
      fList.push(t);
    }

    const builtArtists = Array.from(artistMap.entries())
      .map(([name, artistTracks]) => {
        const sortedByPlays = sortByMostPlayed(artistTracks);
        let totalPlays = 0;
        const albMap = new Map<string, { name: string; coverArt: string; tracks: Track[] }>();
        for (const tr of sortedByPlays) {
          totalPlays += tr.playCount || 0;
          const albName = tr.album || 'Singles';
          const existingAlb = albMap.get(albName);
          if (existingAlb) {
            existingAlb.tracks.push(tr);
            if (!isCoverArtImage(existingAlb.coverArt) && isCoverArtImage(tr.coverArt)) {
              existingAlb.coverArt = tr.coverArt;
            }
          } else {
            albMap.set(albName, { name: albName, coverArt: tr.coverArt || '', tracks: [tr] });
          }
        }
        return {
          name,
          coverArt: sortedByPlays.find((tr) => isCoverArtImage(tr.coverArt))?.coverArt || sortedByPlays[0]?.coverArt || '',
          tracks: sortedByPlays,
          albums: Array.from(albMap.values()),
          totalPlays,
          count: sortedByPlays.length,
        };
      })
      .sort((a, b) => {
        if (b.totalPlays !== a.totalPlays) return b.totalPlays - a.totalPlays;
        return b.count - a.count;
      });

    const aByName = new Map(builtArtists.map((a) => [a.name, a]));

    return {
      albums: Array.from(albumMap.entries())
        .map(([name, albumTracks]) => ({
          name,
          artist: albumTracks[0]?.artist || 'Various Artists',
          coverArt: albumTracks.find((tr) => isCoverArtImage(tr.coverArt))?.coverArt || albumTracks[0]?.coverArt || '',
          tracks: albumTracks,
          count: albumTracks.length,
        }))
        .sort((a, b) => b.count - a.count),
      artists: builtArtists,
      artistsByName: aByName,
      genres: Array.from(genreMap.entries())
        .map(([name, genreTracks]) => ({
          name,
          tracks: genreTracks,
          count: genreTracks.length,
        }))
        .sort((a, b) => b.count - a.count),
      folders: Array.from(folderMap.entries())
        .map(([path, folderTracks]) => ({
          path,
          tracks: folderTracks,
          count: folderTracks.length,
        }))
        .sort((a, b) => b.count - a.count),
    };
  }, [tracks]);

  // Curated singer-wise shelves for Featured tab (top 3 most-played songs per singer)
  const curatedSingerShelves = useMemo(() => {
    if (!activeVibeObj) {
      return artists;
    }
    const map = new Map<string, Track[]>();
    for (const t of vibeFilteredTracks) {
      const art = t.artist || 'Indie Artist';
      let list = map.get(art);
      if (!list) { list = []; map.set(art, list); }
      list.push(t);
    }
    return Array.from(map.entries())
      .map(([name, list]) => {
        const sorted = sortByMostPlayed(list);
        const totalPlays = sorted.reduce((acc, tr) => acc + (tr.playCount || 0), 0);
        return {
          name,
          coverArt: sorted.find((tr) => isCoverArtImage(tr.coverArt))?.coverArt || sorted[0]?.coverArt || '',
          tracks: sorted,
          albums: [],
          totalPlays,
          count: sorted.length,
        };
      })
      .sort((a, b) => (b.totalPlays !== a.totalPlays ? b.totalPlays - a.totalPlays : b.count - a.count));
  }, [artists, activeVibeObj, vibeFilteredTracks]);

  const activeArtistProfile = selectedArtistName ? artistsByName.get(selectedArtistName) || null : null;

  const activeTotalCount = useMemo(() => {
    if (activeArtistProfile) {
      return showAllArtistSongs ? activeArtistProfile.tracks.length : Math.min(10, activeArtistProfile.tracks.length);
    }
    switch (activeSubTab) {
      case 'songs': return favoritesOnly ? likedTracks.length : 0;
      case 'downloaded': return downloadedTracks.length;
      case 'albums': return albums.length;
      case 'artists': return artists.length;
      case 'genres': return genres.length;
      case 'folders': return folders.length;
      default: return 0;
    }
  }, [activeArtistProfile, showAllArtistSongs, activeSubTab, favoritesOnly, likedTracks.length, downloadedTracks.length, albums.length, artists.length, genres.length, folders.length]);

  const hasMoreItems = activeSubTab !== 'playlists' && visibleCount < activeTotalCount;

  useEffect(() => {
    if (!hasMoreItems) return;
    const el = loadMoreRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(activeTotalCount, prev + PAGE_SIZE));
        }
      },
      { rootMargin: '280px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMoreItems, activeTotalCount]);

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleShufflePlay = (list: Track[]) => {
    if (list.length === 0) return;
    const randomIdx = Math.floor(Math.random() * list.length);
    playTrack(list[randomIdx], list);
  };

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = sanitizeText(newPlaylistName, 50);
    if (cleanName) {
      createPlaylist(cleanName);
      setNewPlaylistName('');
      setShowCreateModal(false);
    }
  };

  const renderTrackRow = (
    track: Track,
    idx: number,
    queueList: Track[],
    allowMenu: boolean,
    options?: { showPlays?: boolean; compactRank?: boolean }
  ) => {
    const isCurrent = currentTrack?.id === track.id;
    const isOffline = downloadedTrackIds.has(track.id) || Boolean(track.isDownloaded);
    const isMenuOpen = trackMenuId === track.id;
    const plays = track.playCount || 0;

    return (
      <div
        key={`${track.id}-${idx}`}
        className={`relative flex items-center gap-3 px-3.5 sm:px-4 py-2.5 min-h-[62px] transition-colors ${
          isCurrent
            ? isLight ? 'bg-blue-500/[0.08]' : 'bg-blue-500/[0.12]'
            : rowHover
        }`}
      >
        <div
          onClick={() => playTrack(track, queueList)}
          className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
        >
          <span
            className={`${options?.compactRank ? 'flex' : 'hidden sm:flex'} w-5 text-[11px] font-mono tabular-nums justify-center shrink-0 ${
              isCurrent ? activeAccentText : glass.subtle
            }`}
          >
            {isCurrent && isPlaying ? <AudioLines className="w-3.5 h-3.5" /> : idx + 1}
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
              <Music className="w-4 h-4 text-white/75" />
            )}
            {!options?.compactRank && isCurrent && isPlaying && (
              <div className="sm:hidden absolute inset-0 bg-black/45 flex items-center justify-center">
                <AudioLines className="w-4 h-4 text-white" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h4 className={`text-[13px] font-bold truncate ${isCurrent ? activeAccentText : glass.heading}`}>
              {track.title}
            </h4>
            <p className={`text-[11px] truncate mt-0.5 tabular-nums ${glass.muted}`}>
              {track.artist}
              {options?.showPlays && plays > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className={activeAccentText}>
                    {plays} {plays === 1 ? 'play' : 'plays'}
                  </span>
                </>
              )}
              {!options?.showPlays && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="uppercase">{track.format}</span>
                </>
              )}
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
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <span className={`hidden sm:inline text-[11px] font-mono tabular-nums pr-1.5 ${glass.subtle}`}>
            {formatTime(track.duration)}
          </span>

          <LiquidHeart
            liked={Boolean(track.isFavorite)}
            onToggle={() => toggleFavorite(track.id)}
            sizeClass="w-4 h-4"
            className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl ${rowHover}`}
            inactiveClass={`${glass.subtle} hover:text-rose-500`}
          />

          {allowMenu && (
            <div className="relative">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setTrackMenuId(isMenuOpen ? null : track.id);
                }}
                aria-label={`More actions for ${track.title}`}
                className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl transition-colors active:scale-90 ${glass.subtle} ${rowHover}`}
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {isMenuOpen && (
                <>
                  <button
                    type="button"
                    aria-label="Close menu"
                    onClick={(e) => {
                      e.stopPropagation();
                      setTrackMenuId(null);
                    }}
                    className="fixed inset-0 z-30 cursor-default"
                  />
                  <OriginMenu
                    origin="top right"
                    className={`absolute right-0 top-10 z-40 w-52 rounded-2xl p-1.5 text-xs ${glass.modal}`}
                  >
                    <button
                      onClick={() => {
                        playNext(track);
                        setTrackMenuId(null);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-xl font-medium ${rowHover} ${glass.heading}`}
                    >
                      Play Next
                    </button>
                    <button
                      onClick={() => {
                        openArtistProfile(track.artist || 'Indie Artist');
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-xl font-medium ${rowHover} ${glass.heading}`}
                    >
                      View Artist Profile
                    </button>
                    <button
                      onClick={() => {
                        setAddToPlaylistTrack(track);
                        setTrackMenuId(null);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-xl font-medium ${rowHover} ${glass.heading}`}
                    >
                      Add to Playlist
                    </button>
                    <button
                      onClick={() => {
                        setEditingTrack(track);
                        setEditTitle(track.title);
                        setEditArtist(track.artist);
                        setEditAlbum(track.album);
                        setEditCoverArt(track.coverArt);
                        setTrackMenuId(null);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-xl font-medium flex items-center gap-2 ${rowHover} ${glass.heading}`}
                    >
                      <Edit3 className="w-3.5 h-3.5 text-blue-500" />
                      <span>Edit Details</span>
                    </button>

                    <ProgressActionButton
                      busy={downloadingId === track.id}
                      done={downloadedFlashId === track.id}
                      busyLabel="Saving..."
                      doneLabel="Saved Offline"
                      onClick={async () => {
                        setDownloadingId(track.id);
                        try {
                          await downloadTrack(track);
                          setDownloadedFlashId(track.id);
                          window.setTimeout(() => {
                            setDownloadedFlashId((prev) => (prev === track.id ? null : prev));
                            setTrackMenuId((prev) => (prev === track.id ? null : prev));
                          }, 700);
                        } finally {
                          setDownloadingId(null);
                        }
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-xl font-medium flex items-center justify-between ${rowHover} ${glass.heading}`}
                      barClassName={isLight ? 'bg-blue-500/20' : 'bg-blue-400/25'}
                      idleContent={
                        <span className="flex items-center justify-between w-full gap-2">
                          <span>{isOffline ? 'Redownload' : 'Save Offline'}</span>
                          {isOffline ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Download className={`w-3.5 h-3.5 ${glass.muted}`} />
                          )}
                        </span>
                      }
                    />

                    {tracks.length > 1 && (
                      <HoldToConfirmButton
                        holdMs={950}
                        confirmLabel="Hold to delete..."
                        onConfirm={() => {
                          deleteTrack(track.id);
                          setTrackMenuId(null);
                        }}
                        className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-rose-500/12 text-rose-500 font-semibold mt-0.5"
                        fillClassName="bg-rose-500/25"
                      >
                        Hold to Delete
                      </HoldToConfirmButton>
                    )}
                  </OriginMenu>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  // === FULL ARTIST PROFILE VIEW ===
  if (activeArtistProfile) {
    const profileSongs = showAllArtistSongs
      ? activeArtistProfile.tracks.slice(0, visibleCount)
      : activeArtistProfile.tracks.slice(0, 10);

    return (
      <div className="space-y-5 pb-52 px-4 sm:px-6 select-none nova-handoff">
        {/* Back Row */}
        <div className="pt-1 flex items-center justify-between gap-3">
          <button
            onClick={closeArtistProfile}
            className={`px-3.5 min-h-[38px] rounded-xl text-xs font-bold flex items-center gap-1.5 transition-transform active:scale-95 ${glass.chip}`}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          {onNavigateToSearch && (
            <button
              onClick={onNavigateToSearch}
              className={`px-3.5 min-h-[38px] rounded-xl text-xs font-semibold flex items-center gap-1.5 ${glass.chip}`}
            >
              <SearchIcon className="w-3.5 h-3.5" />
              <span>Search All</span>
            </button>
          )}
        </div>

        {/* Artist Profile Hero Card */}
        <div className={`p-5 sm:p-6 rounded-3xl ${glass.card}`}>
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div
              className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden shadow-lg shrink-0 flex items-center justify-center border border-white/25"
              style={{ background: isCoverArtImage(activeArtistProfile.coverArt) ? undefined : activeArtistProfile.coverArt }}
            >
              {isCoverArtImage(activeArtistProfile.coverArt) ? (
                <img
                  src={getResolvedCoverArt(activeArtistProfile.coverArt)}
                  alt={activeArtistProfile.name}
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
                <User className="w-10 h-10 text-white/85" />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <p className={`text-[11px] font-semibold ${activeAccentText}`}>Artist profile</p>
                <h2 className={`text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight truncate ${glass.heading}`}>
                  {activeArtistProfile.name}
                </h2>
                <p className={`text-xs sm:text-[13px] mt-1 tabular-nums ${glass.muted}`}>
                  {activeArtistProfile.count} {activeArtistProfile.count === 1 ? 'song' : 'songs'}
                  <span aria-hidden="true"> · </span>
                  {activeArtistProfile.albums.length} {activeArtistProfile.albums.length === 1 ? 'album' : 'albums'}
                  <span aria-hidden="true"> · </span>
                  {activeArtistProfile.totalPlays.toLocaleString()} {activeArtistProfile.totalPlays === 1 ? 'play' : 'plays'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => playTrack(activeArtistProfile.tracks[0], activeArtistProfile.tracks)}
                  className={`px-5 min-h-[40px] rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-transform active:scale-95 ${
                    glass.isGlass ? 'bg-blue-600 text-white' : 'text-black'
                  }`}
                  style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play Top</span>
                </button>
                <button
                  onClick={() => handleShufflePlay(activeArtistProfile.tracks)}
                  className={`px-4 min-h-[40px] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-transform active:scale-95 ${glass.chip}`}
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>Shuffle</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Popular / Most Played Songs */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className={`text-base font-extrabold tracking-tight flex items-center gap-2 ${glass.heading}`}>
              <TrendingUp className={`w-4 h-4 ${activeAccentText}`} />
              <span>{showAllArtistSongs ? 'All songs' : 'Most played'}</span>
            </h3>
            {activeArtistProfile.tracks.length > 10 && (
              <button
                onClick={() => setShowAllArtistSongs((prev) => !prev)}
                className={`text-xs font-semibold ${activeAccentText} hover:underline`}
              >
                {showAllArtistSongs ? 'Show top 10' : `Show all ${activeArtistProfile.tracks.length}`}
              </button>
            )}
          </div>

          <div className={`rounded-3xl overflow-visible ${glass.card}`}>
            <div className={`divide-y ${rowDivider}`}>
              {profileSongs.map((track, idx) =>
                renderTrackRow(track, idx, activeArtistProfile.tracks, true, {
                  showPlays: true,
                  compactRank: true,
                })
              )}
            </div>
          </div>

          {showAllArtistSongs && visibleCount < activeArtistProfile.tracks.length && (
            <div ref={loadMoreRef} className="pt-1 flex justify-center">
              <button
                onClick={() => setVisibleCount((prev) => Math.min(activeArtistProfile.tracks.length, prev + PAGE_SIZE))}
                className={`px-5 py-2.5 rounded-xl text-xs font-bold ${glass.chip}`}
              >
                Load more ({activeArtistProfile.tracks.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </section>

        {/* Artist Albums & Releases */}
        {activeArtistProfile.albums.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h3 className={`text-base font-extrabold tracking-tight ${glass.heading}`}>
                Albums & releases
              </h3>
              <span className={`text-xs tabular-nums ${glass.subtle}`}>
                {activeArtistProfile.albums.length}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {activeArtistProfile.albums.slice(0, 12).map((alb) => (
                <button
                  key={alb.name}
                  onClick={() => playTrack(alb.tracks[0], alb.tracks)}
                  className={`p-3 rounded-2xl text-left transition-all hover:-translate-y-0.5 active:scale-[0.98] group ${glass.card} ${glass.cardHover}`}
                >
                  <div
                    className="w-full aspect-square rounded-xl mb-2.5 shadow-sm relative overflow-hidden flex items-center justify-center"
                    style={{ background: isCoverArtImage(alb.coverArt) ? undefined : alb.coverArt }}
                  >
                    {isCoverArtImage(alb.coverArt) ? (
                      <img
                        src={getResolvedCoverArt(alb.coverArt)}
                        alt={alb.name}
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
                      <Disc className="w-8 h-8 text-white/75" />
                    )}
                  </div>
                  <h4 className={`text-[13px] font-bold truncate ${glass.heading}`}>{alb.name}</h4>
                  <p className={`text-[11px] truncate tabular-nums mt-0.5 ${glass.muted}`}>
                    {alb.tracks.length} {alb.tracks.length === 1 ? 'track' : 'tracks'}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Modals rendered here too so editing/playlist add works inside Artist Profile */}
        {addToPlaylistTrack && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
            <div className={`w-full max-w-sm rounded-3xl p-6 space-y-4 ${glass.modal}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className={`text-base font-bold ${glass.heading}`}>Add to Playlist</h3>
                  <p className={`text-xs truncate ${glass.muted}`}>{addToPlaylistTrack.title}</p>
                </div>
                <button onClick={() => setAddToPlaylistTrack(null)} className={`p-1 rounded-lg ${glass.muted} ${rowHover}`}>
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className={`rounded-2xl overflow-hidden max-h-60 overflow-y-auto no-scrollbar divide-y ${rowDivider} border ${hairline}`}>
                {playlists.map((pl) => {
                  const has = pl.trackIds.includes(addToPlaylistTrack.id);
                  return (
                    <button
                      key={pl.id}
                      onClick={() => {
                        if (!has) addTrackToPlaylist(pl.id, addToPlaylistTrack.id);
                        setAddToPlaylistTrack(null);
                      }}
                      className={`w-full flex items-center justify-between px-4 py-3 text-left transition-colors ${rowHover}`}
                    >
                      <div className="min-w-0">
                        <h4 className={`text-xs font-bold truncate ${glass.heading}`}>{pl.name}</h4>
                        <p className={`text-[11px] tabular-nums ${glass.muted}`}>{pl.trackIds.length} tracks</p>
                      </div>
                      {has ? (
                        <span className="text-[11px] text-emerald-500 font-bold flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> Added
                        </span>
                      ) : (
                        <span className={`text-xs font-semibold ${glass.muted}`}>Add</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {editingTrack && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md animate-in fade-in duration-200">
            <div className={`w-full max-w-md rounded-3xl p-6 space-y-4 ${glass.modal}`}>
              <div className={`flex items-center justify-between pb-3 border-b ${hairline}`}>
                <h3 className={`text-base font-bold ${glass.heading}`}>Edit Song Details</h3>
                <button onClick={() => setEditingTrack(null)} className={`p-1 rounded-lg ${glass.muted} ${rowHover}`}>
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await updateTrack(editingTrack.id, {
                    title: editTitle.trim(),
                    artist: editArtist.trim(),
                    album: editAlbum.trim(),
                    coverArt: editCoverArt.trim(),
                  });
                  setEditingTrack(null);
                }}
                className="space-y-3.5"
              >
                <div>
                  <label className={`block text-[11px] font-semibold mb-1.5 ${glass.muted}`}>Song Title</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none ${glass.input}`}
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={`block text-[11px] font-semibold mb-1.5 ${glass.muted}`}>Artist</label>
                    <input
                      type="text"
                      value={editArtist}
                      onChange={(e) => setEditArtist(e.target.value)}
                      className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none ${glass.input}`}
                      required
                    />
                  </div>
                  <div>
                    <label className={`block text-[11px] font-semibold mb-1.5 ${glass.muted}`}>Album</label>
                    <input
                      type="text"
                      value={editAlbum}
                      onChange={(e) => setEditAlbum(e.target.value)}
                      className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none ${glass.input}`}
                    />
                  </div>
                </div>
                <div>
                  <label className={`block text-[11px] font-semibold mb-1.5 ${glass.muted}`}>Cover Art URL</label>
                  <div className="flex items-center gap-2.5">
                    <img
                      src={isCoverArtImage(editCoverArt) ? getResolvedCoverArt(editCoverArt) : DEFAULT_FALLBACK_ART}
                      alt="Cover preview"
                      className={`w-11 h-11 rounded-xl object-cover border shrink-0 ${hairline}`}
                    />
                    <input
                      type="text"
                      value={editCoverArt}
                      onChange={(e) => setEditCoverArt(e.target.value)}
                      className={`flex-1 px-3.5 py-2.5 rounded-xl text-xs focus:outline-none ${glass.input}`}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setEditingTrack(null)} className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${glass.chip}`}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={`flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold shadow-md ${
                      glass.isGlass ? 'bg-blue-600 text-white hover:bg-blue-500' : 'text-black'
                    }`}
                    style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Changes</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        <div className="h-28 w-full" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-52 px-4 sm:px-6 select-none nova-handoff">
      {/* Library Editorial Header */}
      <div className="pt-1 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className={`text-2xl sm:text-3xl font-extrabold tracking-tight leading-none ${glass.heading}`}>
            Library
          </h2>
          <p className={`text-xs sm:text-[13px] mt-1.5 tabular-nums ${glass.muted}`}>
            {artists.length.toLocaleString()} singers · {albums.length.toLocaleString()} albums · {favoritesCount.toLocaleString()} liked
          </p>
        </div>

        {/* Primary Action Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {activeSubTab === 'playlists' ? (
            <button
              onClick={() => setShowCreateModal(true)}
              className={`px-4 min-h-[40px] rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-transform active:scale-95 ${
                glass.isGlass ? 'bg-blue-600 text-white' : 'text-black'
              }`}
              style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
            >
              <Plus className="w-4 h-4" />
              <span>New Playlist</span>
            </button>
          ) : (
            <>
              <button
                onClick={() => {
                  const list = activeSubTab === 'downloaded'
                    ? downloadedTracks
                    : favoritesOnly
                      ? likedTracks
                      : topPlayedTracks;
                  if (list.length > 0) playTrack(list[0], list);
                }}
                className={`px-4 min-h-[40px] rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-transform active:scale-95 ${
                  glass.isGlass ? 'bg-blue-600 text-white' : 'text-black'
                }`}
                style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Play Top</span>
              </button>
              <button
                onClick={() =>
                  handleShufflePlay(
                    activeSubTab === 'downloaded'
                      ? downloadedTracks
                      : favoritesOnly
                        ? likedTracks
                        : vibeFilteredTracks
                  )
                }
                aria-label="Shuffle play"
                className={`px-3.5 min-h-[40px] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-transform active:scale-95 ${glass.chip}`}
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Shuffle</span>
              </button>
              {activeSubTab === 'songs' && (
                <button
                  onClick={() => setFavoritesOnly((prev) => !prev)}
                  aria-label="Filter favorites"
                  className={`px-3 min-h-[40px] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 ${
                    favoritesOnly
                      ? 'bg-rose-500 text-white border border-rose-500/30 shadow-sm'
                      : glass.chip
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-current' : 'text-rose-500'}`} />
                  <span className="hidden sm:inline">Liked</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Unified Segmented Glass Tab Rail with GPU Pill Glide */}
      <div
        className={`p-1 rounded-2xl overflow-x-auto no-scrollbar ${
          glass.isGlass
            ? isLight
              ? 'bg-white/55 border border-white/80 backdrop-blur-xl shadow-sm'
              : 'bg-white/[0.06] border border-white/[0.12] backdrop-blur-xl shadow-sm'
            : isLight
              ? 'bg-neutral-100 border border-black/[0.06]'
              : 'bg-white/[0.06] border border-white/[0.08]'
        }`}
      >
        <div ref={subTabBarRef} className="relative flex items-center min-w-max">
          {subPillRect.width > 0 && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-0 left-0 h-[36px] rounded-xl transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                glass.isGlass
                  ? isLight
                    ? 'bg-white shadow-[0_4px_14px_rgba(15,23,42,0.10)]'
                    : 'bg-white/[0.16] shadow-[0_4px_14px_rgba(0,0,0,0.35)]'
                  : 'shadow-sm'
              }`}
              style={{
                width: `${subPillRect.width}px`,
                transform: `translate3d(${subPillRect.left}px, 0, 0)`,
                backgroundColor: glass.isGlass ? undefined : settings.accentColor,
              }}
            />
          )}
          {subTabs.map(({ id, label }) => {
            const isActive = activeSubTab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  subTabRefs.current[id] = el;
                }}
                onClick={() => {
                  setActiveSubTab(id);
                  setSelectedPlaylist(null);
                  if (id !== 'songs') setFavoritesOnly(false);
                }}
                className={`relative z-10 px-4 h-[36px] rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                  isActive
                    ? glass.isGlass
                      ? glass.heading
                      : 'text-black'
                    : glass.muted
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Vibe Filter Strip (Featured tab) */}
      {activeSubTab === 'songs' && settings.libraryShowCharacterGrid !== false && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-4 sm:-mx-6 px-4 sm:px-6">
          <button
            onClick={() => setSelectedVibe(null)}
            className={`px-3.5 min-h-[38px] rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 ${
              !selectedVibe ? glass.chipActive : glass.chip
            }`}
            style={!selectedVibe && !glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
          >
            All vibes
          </button>
          {VIBE_FILTERS.map((vibe) => {
            const Icon = vibe.icon;
            const isSelected = selectedVibe === vibe.id;
            const count = vibeCounts[vibe.id] || 0;
            return (
              <button
                key={vibe.id}
                onClick={() => setSelectedVibe(isSelected ? null : vibe.id)}
                className={`px-3.5 min-h-[38px] rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-all active:scale-95 ${
                  isSelected ? glass.chipActive : glass.chip
                }`}
                style={isSelected && !glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
              >
                <Icon className="w-3.5 h-3.5 opacity-80" />
                <span>{vibe.label}</span>
                <span className={`text-[10px] font-mono tabular-nums ${isSelected ? 'opacity-85' : glass.subtle}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Quiet Count / Sort Bar (only on list tabs that need it) */}
      {(activeSubTab !== 'songs' || favoritesOnly) && (
        <div className={`flex items-center justify-between gap-3 text-xs border-b pb-2.5 ${hairline} ${glass.muted}`}>
          <span className="tabular-nums font-medium">
            {activeSubTab === 'songs' && favoritesOnly && `${likedTracks.length.toLocaleString()} liked songs`}
            {activeSubTab === 'downloaded' && `${downloadedTracks.length.toLocaleString()} saved offline`}
            {activeSubTab === 'albums' && `${albums.length.toLocaleString()} albums`}
            {activeSubTab === 'artists' && `${artists.length.toLocaleString()} singers · tap for profile`}
            {activeSubTab === 'genres' && `${genres.length.toLocaleString()} genres`}
            {activeSubTab === 'folders' && `${folders.length.toLocaleString()} folders`}
            {activeSubTab === 'playlists' && `${playlists.length.toLocaleString()} playlists`}
          </span>

          {(activeSubTab === 'downloaded' || (activeSubTab === 'songs' && favoritesOnly)) && (
            <div className="flex items-center gap-1.5 shrink-0">
              <select
                value={sortOption}
                onChange={(e) => setSortOption(e.target.value as SortOption)}
                aria-label="Sort songs"
                className={`rounded-xl px-2.5 py-1.5 text-xs font-medium focus:outline-none ${glass.input}`}
              >
                <option value="title">Title</option>
                <option value="artist">Artist</option>
                <option value="dateAdded">Newest</option>
                <option value="duration">Length</option>
              </select>
              <button
                onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                aria-label="Toggle sort direction"
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold uppercase flex items-center gap-1 ${glass.chip}`}
              >
                <ArrowUpDown className="w-3 h-3" />
                <span>{sortDir}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* 1. FEATURED / CURATED SONGS TAB (Top Played + Singer-Wise Picks, NOT all 10,000 songs) */}
      {activeSubTab === 'songs' && (
        tracks.length === 0 ? (
          <SkeletonSongRows count={6} isLight={isLight} />
        ) : favoritesOnly ? (
          likedTracks.length === 0 ? (
            <div className={`text-center py-14 px-6 rounded-3xl space-y-3 ${glass.card}`}>
              <Heart className={`w-8 h-8 mx-auto ${glass.subtle}`} />
              <div className="space-y-1">
                <p className={`text-sm font-bold ${glass.heading}`}>No liked songs yet</p>
                <p className={`text-xs ${glass.muted}`}>Tap the heart on any song to keep it here.</p>
              </div>
              <button onClick={() => setFavoritesOnly(false)} className={`px-4 py-2 rounded-xl text-xs font-bold ${glass.chip}`}>
                Back to Featured
              </button>
            </div>
          ) : (
            <div className={`rounded-3xl overflow-visible ${glass.card}`}>
              <div className={`divide-y ${rowDivider}`}>
                {likedTracks.slice(0, visibleCount).map((track, idx) =>
                  renderTrackRow(track, idx, likedTracks, true, { showPlays: true })
                )}
              </div>
            </div>
          )
        ) : (
          <div className="space-y-6">
            {/* Top Played Highlights */}
            {topPlayedTracks.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <h3 className={`text-base font-extrabold tracking-tight flex items-center gap-2 ${glass.heading}`}>
                    <TrendingUp className={`w-4 h-4 ${activeAccentText}`} />
                    <span>{activeVibeObj ? `Top in ${activeVibeObj.label}` : 'Most played highlights'}</span>
                  </h3>
                  <span className={`text-xs tabular-nums ${glass.subtle}`}>Top {topPlayedTracks.length}</span>
                </div>

                <div className={`rounded-3xl overflow-visible ${glass.card}`}>
                  <div className={`divide-y ${rowDivider}`}>
                    {topPlayedTracks.map((track, idx) =>
                      renderTrackRow(track, idx, topPlayedTracks, true, {
                        showPlays: true,
                        compactRank: true,
                      })
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Curated Singer-Wise Shelves (only top 3 songs per singer!) */}
            {curatedSingerShelves.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-baseline justify-between">
                  <h3 className={`text-base font-extrabold tracking-tight ${glass.heading}`}>
                    By singer
                  </h3>
                  <button
                    onClick={() => setActiveSubTab('artists')}
                    className={`text-xs font-semibold ${activeAccentText} hover:underline`}
                  >
                    All {artists.length} singers
                  </button>
                </div>

                <div className="space-y-4">
                  {curatedSingerShelves.slice(0, visibleSingersCount).map((artist) => {
                    const topThree = artist.tracks.slice(0, 3);
                    return (
                      <div key={artist.name} className={`rounded-3xl overflow-visible ${glass.card}`}>
                        {/* Singer Header -> opens full Artist Profile */}
                        <div className={`px-4 py-3.5 border-b flex items-center justify-between gap-3 ${hairline}`}>
                          <button
                            onClick={() => openArtistProfile(artist.name)}
                            className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                          >
                            <div
                              className="w-11 h-11 rounded-full overflow-hidden shrink-0 shadow-sm flex items-center justify-center"
                              style={{ background: isCoverArtImage(artist.coverArt) ? undefined : artist.coverArt }}
                            >
                              {isCoverArtImage(artist.coverArt) ? (
                                <img
                                  src={getResolvedCoverArt(artist.coverArt)}
                                  alt={artist.name}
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
                                <User className="w-5 h-5 text-white/85" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <h4 className={`text-sm font-extrabold truncate group-hover:underline ${glass.heading}`}>
                                {artist.name}
                              </h4>
                              <p className={`text-[11px] truncate tabular-nums ${glass.muted}`}>
                                {artist.count} {artist.count === 1 ? 'song' : 'songs'}
                                {artist.totalPlays > 0 ? ` · ${artist.totalPlays} plays` : ''}
                              </p>
                            </div>
                          </button>

                          <button
                            onClick={() => openArtistProfile(artist.name)}
                            className={`px-3 min-h-[34px] rounded-xl text-[11px] font-bold flex items-center gap-1 shrink-0 transition-transform active:scale-95 ${glass.chip}`}
                          >
                            <span>Profile</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Curated Top 3 Tracks by this Singer */}
                        <div className={`divide-y ${rowDivider}`}>
                          {topThree.map((track, idx) =>
                            renderTrackRow(track, idx, artist.tracks, true, {
                              showPlays: true,
                              compactRank: true,
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {curatedSingerShelves.length > visibleSingersCount && (
                  <div className="flex justify-center pt-1">
                    <button
                      onClick={() => setVisibleSingersCount((prev) => prev + 8)}
                      className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-transform active:scale-95 ${glass.chip}`}
                    >
                      Show more singers ({curatedSingerShelves.length - visibleSingersCount} remaining)
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Quiet Search Callout for Rest of 10,000+ Song Catalog */}
            <div className={`p-4 sm:p-5 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${glass.card}`}>
              <div className="min-w-0">
                <h4 className={`text-sm font-bold ${glass.heading}`}>
                  Looking for another song?
                </h4>
                <p className={`text-xs mt-0.5 tabular-nums ${glass.muted}`}>
                  Only top picks appear here to keep Library clean. Search finds all {tracks.length.toLocaleString()} songs instantly.
                </p>
              </div>
              {onNavigateToSearch && (
                <button
                  onClick={onNavigateToSearch}
                  className={`px-4 min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition-transform active:scale-95 ${
                    glass.isGlass ? 'bg-blue-600 text-white' : 'text-black'
                  }`}
                  style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
                >
                  <SearchIcon className="w-3.5 h-3.5" />
                  <span>Search All Songs</span>
                </button>
              )}
            </div>
          </div>
        )
      )}

      {/* 2. ARTISTS SUBTAB (Tap any singer -> Opens Full Artist Profile!) */}
      {activeSubTab === 'artists' && (
        <div className={`rounded-3xl overflow-hidden ${glass.card}`}>
          <div className={`divide-y ${rowDivider}`}>
            {artists.slice(0, visibleCount).map((artist) => (
              <button
                key={artist.name}
                onClick={() => openArtistProfile(artist.name)}
                className={`w-full flex items-center justify-between px-4 py-3 min-h-[68px] text-left transition-colors group ${rowHover}`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className="w-12 h-12 rounded-full overflow-hidden flex items-center justify-center shadow-sm shrink-0"
                    style={{ background: isCoverArtImage(artist.coverArt) ? undefined : artist.coverArt }}
                  >
                    {isCoverArtImage(artist.coverArt) ? (
                      <img
                        src={getResolvedCoverArt(artist.coverArt)}
                        alt={artist.name}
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
                      <User className="w-5 h-5 text-white/85" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h4 className={`text-sm font-bold truncate ${glass.heading}`}>{artist.name}</h4>
                    <p className={`text-xs tabular-nums ${glass.muted}`}>
                      {artist.count} {artist.count === 1 ? 'song' : 'songs'}
                      {artist.totalPlays > 0 ? ` · ${artist.totalPlays} plays` : ''}
                    </p>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 shrink-0 opacity-45 group-hover:opacity-90 transition-opacity ${glass.muted}`} />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3. ALBUMS SUBTAB */}
      {activeSubTab === 'albums' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
          {albums.slice(0, visibleCount).map((album) => (
            <button
              key={album.name}
              onClick={() => playTrack(album.tracks[0], album.tracks)}
              className={`p-3 rounded-2xl text-left transition-all hover:-translate-y-0.5 active:scale-[0.98] group ${glass.card} ${glass.cardHover}`}
            >
              <div
                className="w-full aspect-square rounded-xl mb-2.5 shadow-sm relative overflow-hidden flex items-center justify-center"
                style={{ background: isCoverArtImage(album.coverArt) ? undefined : album.coverArt }}
              >
                {isCoverArtImage(album.coverArt) ? (
                  <img
                    src={getResolvedCoverArt(album.coverArt)}
                    alt={album.name}
                    loading="lazy"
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
                  <Disc className="w-9 h-9 text-white/75" />
                )}
                <div className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-blue-600 text-white shadow-lg flex items-center justify-center opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all">
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </div>
              </div>
              <h4 className={`text-[13px] font-bold truncate ${glass.heading}`}>{album.name}</h4>
              <p className={`text-[11px] truncate mt-0.5 tabular-nums ${glass.muted}`}>
                {album.artist} · {album.count} {album.count === 1 ? 'track' : 'tracks'}
              </p>
            </button>
          ))}
        </div>
      )}

      {/* 4. PLAYLISTS SUBTAB */}
      {activeSubTab === 'playlists' && (
        <div>
          {selectedPlaylist ? (
            <div className={`rounded-3xl overflow-hidden ${glass.card}`}>
              <div className={`p-4 sm:p-5 border-b flex items-center justify-between gap-3 ${hairline}`}>
                <div className="flex items-center gap-3.5 min-w-0">
                  <button
                    onClick={() => setSelectedPlaylist(null)}
                    aria-label="Back to playlists"
                    className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl shrink-0 ${glass.chip}`}
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="min-w-0">
                    <h3 className={`text-base font-extrabold truncate ${glass.heading}`}>
                      {selectedPlaylist.name}
                    </h3>
                    <p className={`text-xs truncate mt-0.5 tabular-nums ${glass.muted}`}>
                      {selectedPlaylist.trackIds.length} {selectedPlaylist.trackIds.length === 1 ? 'song' : 'songs'}
                    </p>
                  </div>
                </div>
                {selectedPlaylist.trackIds.length > 0 && (
                  <button
                    onClick={() => {
                      const plTracks = selectedPlaylist.trackIds
                        .map((id) => trackById.get(id))
                        .filter(Boolean) as Track[];
                      if (plTracks.length > 0) playTrack(plTracks[0], plTracks);
                    }}
                    className={`px-4 min-h-[38px] rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 ${
                      glass.isGlass ? 'bg-blue-600 text-white' : 'text-black'
                    }`}
                    style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Play</span>
                  </button>
                )}
              </div>

              {selectedPlaylist.trackIds.length === 0 ? (
                <p className={`text-xs py-12 px-6 text-center ${glass.subtle}`}>
                  No songs in this playlist yet. Use any track menu to add songs.
                </p>
              ) : (
                <div className={`divide-y ${rowDivider}`}>
                  {selectedPlaylist.trackIds.map((trId, idx) => {
                    const tr = trackById.get(trId);
                    if (!tr) return null;
                    return (
                      <div
                        key={trId}
                        className={`flex items-center justify-between gap-3 px-4 py-2.5 min-h-[60px] transition-colors ${rowHover}`}
                      >
                        <div
                          onClick={() => {
                            const plTracks = selectedPlaylist.trackIds
                              .map((id) => trackById.get(id))
                              .filter(Boolean) as Track[];
                            playTrack(tr, plTracks);
                          }}
                          className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                        >
                          <span className={`w-5 text-[11px] font-mono tabular-nums ${glass.subtle}`}>
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <h4 className={`text-[13px] font-bold truncate ${glass.heading}`}>{tr.title}</h4>
                            <p className={`text-[11px] truncate ${glass.muted}`}>{tr.artist}</p>
                          </div>
                        </div>

                        <button
                          onClick={() => removeTrackFromPlaylist(selectedPlaylist.id, trId)}
                          aria-label={`Remove ${tr.title}`}
                          className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl hover:text-rose-500 ${glass.subtle} ${rowHover}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
              {playlists.map((pl) => (
                <div
                  key={pl.id}
                  onClick={() => setSelectedPlaylist(pl)}
                  className={`p-3 rounded-2xl cursor-pointer transition-all hover:-translate-y-0.5 active:scale-[0.98] group ${glass.card} ${glass.cardHover}`}
                >
                  <div
                    className="w-full aspect-square rounded-xl mb-2.5 shadow-sm relative overflow-hidden flex items-center justify-center text-white"
                    style={{ background: pl.coverArt }}
                  >
                    <ListMusic className="w-9 h-9 text-white/90" />
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <div className="min-w-0 flex-1">
                      <h4 className={`text-[13px] font-bold truncate ${glass.heading}`}>{pl.name}</h4>
                      <p className={`text-[11px] truncate tabular-nums mt-0.5 ${glass.muted}`}>
                        {pl.trackIds.length} {pl.trackIds.length === 1 ? 'track' : 'tracks'}
                        {pl.isBuiltIn ? ' · Built-in' : ''}
                      </p>
                    </div>
                    {!pl.isBuiltIn && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deletePlaylist(pl.id);
                        }}
                        aria-label={`Delete ${pl.name}`}
                        className={`min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:text-rose-500 opacity-60 group-hover:opacity-100 transition-opacity ${glass.subtle}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. GENRES SUBTAB */}
      {activeSubTab === 'genres' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {genres.slice(0, visibleCount).map((genre) => (
            <button
              key={genre.name}
              onClick={() => playTrack(genre.tracks[0], genre.tracks)}
              className={`p-4 rounded-2xl text-left transition-all hover:-translate-y-0.5 active:scale-[0.98] flex flex-col justify-between min-h-[104px] group ${glass.card} ${glass.cardHover}`}
            >
              <div className="flex items-center justify-between w-full">
                <Tag className={`w-4 h-4 ${activeAccentText}`} />
                <Play className={`w-3.5 h-3.5 opacity-0 group-hover:opacity-75 transition-opacity ${glass.muted}`} />
              </div>
              <div className="pt-3 min-w-0">
                <h4 className={`text-sm font-bold truncate ${glass.heading}`}>{genre.name}</h4>
                <p className={`text-xs mt-0.5 tabular-nums ${glass.muted}`}>
                  {genre.count} {genre.count === 1 ? 'song' : 'songs'}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* 6. FOLDERS SUBTAB */}
      {activeSubTab === 'folders' && (
        <div className={`rounded-3xl overflow-hidden ${glass.card}`}>
          <div className={`divide-y ${rowDivider}`}>
            {folders.slice(0, visibleCount).map((folder) => (
              <div
                key={folder.path}
                onClick={() => playTrack(folder.tracks[0], folder.tracks)}
                className={`flex items-center justify-between gap-3 px-4 py-3.5 min-h-[68px] cursor-pointer transition-colors group ${rowHover}`}
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      glass.isGlass
                        ? isLight ? 'bg-blue-600/12 text-blue-700' : 'bg-blue-500/18 text-blue-300'
                        : 'text-black'
                    }`}
                    style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
                  >
                    <Folder className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className={`text-[13px] font-bold truncate ${glass.heading}`}>
                      {folder.path.split('/').pop() || 'Music'}
                    </h4>
                    <p className={`text-[11px] truncate mt-0.5 tabular-nums ${glass.muted}`}>
                      {folder.path} · {folder.count} {folder.count === 1 ? 'track' : 'tracks'}
                    </p>
                  </div>
                </div>
                <Play className={`w-4 h-4 shrink-0 opacity-45 group-hover:opacity-90 transition-opacity ${glass.muted}`} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7. OFFLINE / DOWNLOADED SUBTAB */}
      {activeSubTab === 'downloaded' && (
        <div className="space-y-4">
          <div className={`p-4 sm:p-5 rounded-3xl space-y-3.5 ${glass.card}`}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                    glass.isGlass
                      ? isLight ? 'bg-blue-600/12 text-blue-700' : 'bg-blue-500/20 text-blue-300'
                      : ''
                  }`}
                  style={!glass.isGlass ? { backgroundColor: `${settings.accentColor}20`, color: settings.accentColor } : undefined}
                >
                  <HardDrive className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className={`text-sm font-bold ${glass.heading}`}>Offline storage</h3>
                  <p className={`text-xs tabular-nums ${glass.muted}`}>
                    {downloadedTracks.length} cached · {storageStats ? (storageStats.totalBytes / (1024 * 1024)).toFixed(1) : (downloadedTracks.length * 4.2).toFixed(1)} MB on device
                  </p>
                </div>
              </div>

              {downloadedTracks.length > 0 && (
                <HoldToConfirmButton
                  onConfirm={handleClearOfflineStorage}
                  disabled={clearingStorage}
                  holdMs={1000}
                  confirmLabel="Keep holding..."
                  className={`px-3 min-h-[38px] rounded-xl hover:bg-rose-500/15 hover:text-rose-500 transition-colors text-xs font-semibold flex items-center gap-1.5 shrink-0 ${glass.chip}`}
                  fillClassName="bg-rose-500/30"
                  title="Hold to clear all offline songs"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                  <span>Hold Clear</span>
                </HoldToConfirmButton>
              )}
            </div>

            <div className={`w-full h-1.5 rounded-full overflow-hidden ${isLight ? 'bg-slate-900/10' : 'bg-white/10'}`}>
              <div
                className={`h-full rounded-full transition-all duration-500 ${glass.isGlass ? 'bg-blue-600' : ''}`}
                style={{
                  width: `${downloadedTracks.length === 0 ? 0 : Math.min(100, Math.max(6, downloadedTracks.length * 5))}%`,
                  backgroundColor: glass.isGlass ? undefined : settings.accentColor,
                }}
              />
            </div>
          </div>

          {downloadedTracks.length === 0 ? (
            <div className={`text-center py-14 px-6 rounded-3xl space-y-3 ${glass.card}`}>
              <Download className={`w-9 h-9 mx-auto ${glass.subtle}`} />
              <div className="space-y-1">
                <h3 className={`text-sm font-bold ${glass.heading}`}>No offline songs yet</h3>
                <p className={`text-xs max-w-xs mx-auto ${glass.muted}`}>
                  Tap the menu button on any song and choose Save Offline to listen without data.
                </p>
              </div>
              <button
                onClick={() => setActiveSubTab('songs')}
                className={`px-5 py-2.5 rounded-xl font-bold text-xs transition-transform active:scale-95 ${
                  glass.isGlass ? 'bg-blue-600 text-white' : 'text-black'
                }`}
                style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
              >
                Browse Featured
              </button>
            </div>
          ) : (
            <div className={`rounded-3xl overflow-visible ${glass.card}`}>
              <div className={`divide-y ${rowDivider}`}>
                {downloadedTracks.slice(0, visibleCount).map((track, idx) =>
                  renderTrackRow(track, idx, downloadedTracks, false)
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Automatic infinite scroll sentinel & fallback button for large lists */}
      {hasMoreItems && (
        <div ref={loadMoreRef} className="pt-1 flex justify-center">
          <button
            onClick={() => setVisibleCount((prev) => Math.min(activeTotalCount, prev + PAGE_SIZE))}
            className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-transform active:scale-95 ${glass.chip}`}
          >
            Load more ({activeTotalCount - visibleCount} remaining)
          </button>
        </div>
      )}

      {/* Modal: Create Playlist */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <form onSubmit={handleCreatePlaylist} className={`w-full max-w-sm rounded-3xl p-6 space-y-4 ${glass.modal}`}>
            <div className="flex items-center justify-between">
              <h3 className={`text-base font-bold ${glass.heading}`}>New Playlist</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className={`p-1 rounded-lg ${glass.muted} ${rowHover}`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              maxLength={50}
              placeholder="Playlist name"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value.slice(0, 50))}
              className={`w-full px-4 py-3 rounded-2xl text-sm focus:outline-none ${glass.input}`}
            />
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className={`flex-1 py-2.5 rounded-xl text-xs font-semibold ${glass.chip}`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`flex-1 py-2.5 rounded-xl text-xs font-bold shadow-md ${
                  glass.isGlass ? 'bg-blue-600 text-white' : 'text-black'
                }`}
                style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Add Track to Playlist */}
      {addToPlaylistTrack && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className={`w-full max-w-sm rounded-3xl p-6 space-y-4 ${glass.modal}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className={`text-base font-bold ${glass.heading}`}>Add to Playlist</h3>
                <p className={`text-xs truncate ${glass.muted}`}>{addToPlaylistTrack.title}</p>
              </div>
              <button onClick={() => setAddToPlaylistTrack(null)} className={`p-1 rounded-lg ${glass.muted} ${rowHover}`}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={`rounded-2xl overflow-hidden max-h-60 overflow-y-auto no-scrollbar divide-y ${rowDivider} border ${hairline}`}>
              {playlists.map((pl) => {
                const has = pl.trackIds.includes(addToPlaylistTrack.id);
                return (
                  <button
                    key={pl.id}
                    onClick={() => {
                      if (!has) addTrackToPlaylist(pl.id, addToPlaylistTrack.id);
                      setAddToPlaylistTrack(null);
                    }}
                    className={`w-full flex items-center justify-between px-4 py-3 text-left transition-colors ${rowHover}`}
                  >
                    <div className="min-w-0">
                      <h4 className={`text-xs font-bold truncate ${glass.heading}`}>{pl.name}</h4>
                      <p className={`text-[11px] tabular-nums ${glass.muted}`}>{pl.trackIds.length} tracks</p>
                    </div>
                    {has ? (
                      <span className="text-[11px] text-emerald-500 font-bold flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Added
                      </span>
                    ) : (
                      <span className={`text-xs font-semibold ${glass.muted}`}>Add</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Song Details */}
      {editingTrack && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md animate-in fade-in duration-200">
          <div className={`w-full max-w-md rounded-3xl p-6 space-y-4 ${glass.modal}`}>
            <div className={`flex items-center justify-between pb-3 border-b ${hairline}`}>
              <h3 className={`text-base font-bold ${glass.heading}`}>Edit Song Details</h3>
              <button onClick={() => setEditingTrack(null)} className={`p-1 rounded-lg ${glass.muted} ${rowHover}`}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await updateTrack(editingTrack.id, {
                  title: editTitle.trim(),
                  artist: editArtist.trim(),
                  album: editAlbum.trim(),
                  coverArt: editCoverArt.trim(),
                });
                setEditingTrack(null);
              }}
              className="space-y-3.5"
            >
              <div>
                <label className={`block text-[11px] font-semibold mb-1.5 ${glass.muted}`}>Song Title</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none ${glass.input}`}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className={`block text-[11px] font-semibold mb-1.5 ${glass.muted}`}>Artist</label>
                  <input
                    type="text"
                    value={editArtist}
                    onChange={(e) => setEditArtist(e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none ${glass.input}`}
                    required
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-semibold mb-1.5 ${glass.muted}`}>Album</label>
                  <input
                    type="text"
                    value={editAlbum}
                    onChange={(e) => setEditAlbum(e.target.value)}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none ${glass.input}`}
                  />
                </div>
              </div>

              <div>
                <label className={`block text-[11px] font-semibold mb-1.5 ${glass.muted}`}>Cover Art URL</label>
                <div className="flex items-center gap-2.5">
                  <img
                    src={isCoverArtImage(editCoverArt) ? getResolvedCoverArt(editCoverArt) : DEFAULT_FALLBACK_ART}
                    alt="Cover preview"
                    className={`w-11 h-11 rounded-xl object-cover border shrink-0 ${hairline}`}
                  />
                  <input
                    type="text"
                    value={editCoverArt}
                    onChange={(e) => setEditCoverArt(e.target.value)}
                    className={`flex-1 px-3.5 py-2.5 rounded-xl text-xs focus:outline-none ${glass.input}`}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTrack(null)}
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${glass.chip}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 ${
                    glass.isGlass ? 'bg-blue-600 text-white hover:bg-blue-500' : 'text-black'
                  }`}
                  style={!glass.isGlass ? { backgroundColor: settings.accentColor } : undefined}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bottom spacer for miniplayer and bottom navigation */}
      <div className="h-28 w-full" aria-hidden="true" />
    </div>
  );
};
