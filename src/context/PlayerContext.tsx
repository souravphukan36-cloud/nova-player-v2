import React, { createContext, useContext, useState, useEffect, useRef, useMemo } from 'react';
import { 
  Track, 
  Playlist, 
  EqualizerState, 
  EQPreset, 
  ShuffleMode, 
  RepeatMode, 
  SettingsState,
  IEMSoundStageState
} from '../types';
import { DEFAULT_TRACKS, INITIAL_PLAYLISTS } from '../data/defaultTracks';
import { audioEngine } from '../services/audioEngine';
import { 
  getAllStoredTracks, 
  deleteStoredTrack, 
  clearAllAudioStorage, 
  saveTrackWithAudio,
  getAllDownloadedTrackIds,
  downloadAndSaveTrackOffline,
  loadTracksCatalog,
  saveTracksCatalog,
  clearTracksCatalog
} from '../services/storageDb';
import { notificationService } from '../services/notificationService';
import { telegramCloudService } from '../services/telegramCloudService';
import { lyricsService } from '../services/lyricsService';
import { getAuthHeaders, emitAuthExpired } from '../services/memberAuthService';
import { getApiBaseUrl } from '../services/apiConfig';

interface PlayerContextType {
  tracks: Track[];
  playlists: Playlist[];
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  shuffle: ShuffleMode;
  repeat: RepeatMode;
  queue: Track[];
  queueIndex: number;
  equalizer: EqualizerState;
  settings: SettingsState;
  sleepTimer: { minutes: number | null; remainingSeconds: number | null; endOfTrack: boolean };
  
  // UI states
  nowPlayingOpen: boolean;
  setNowPlayingOpen: (open: boolean) => void;
  equalizerOpen: boolean;
  setEqualizerOpen: (open: boolean) => void;
  queueOpen: boolean;
  setQueueOpen: (open: boolean) => void;
  lyricsOpen: boolean;
  setLyricsOpen: (open: boolean) => void;
  lockScreenOpen: boolean;
  setLockScreenOpen: (open: boolean) => void;
  notificationShadeOpen: boolean;
  setNotificationShadeOpen: (open: boolean) => void;
  sleepTimerOpen: boolean;
  setSleepTimerOpen: (open: boolean) => void;
  scannerOpen: boolean;
  setScannerOpen: (open: boolean) => void;
  playlistModalOpen: boolean;
  setPlaylistModalOpen: (open: boolean) => void;
  customizerOpen: boolean;
  setCustomizerOpen: (open: boolean) => void;
  carModeOpen: boolean;
  setCarModeOpen: (open: boolean) => void;
  iemModalOpen: boolean;
  setIEMModalOpen: (open: boolean) => void;
  iemSoundStage: IEMSoundStageState;
  updateIEMSoundStage: (updates: Partial<IEMSoundStageState>) => void;

  // Actions
  playTrack: (track: Track, newQueue?: Track[]) => void;
  togglePlayPause: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seek: (seconds: number) => void;
  setVolume: (val: number) => void;
  toggleMute: () => void;
  toggleFavorite: (trackId: string) => void;
  setShuffle: (mode: ShuffleMode) => void;
  setRepeat: (mode: RepeatMode) => void;
  reorderQueue: (startIndex: number, endIndex: number) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  addToQueue: (track: Track) => void;
  playNext: (track: Track) => void;
  
  // Equalizer
  setEQPreset: (preset: EQPreset) => void;
  setEQBand: (bandIndex: number, gain: number) => void;
  setEQBandMode: (mode: '5-band' | '10-band') => void;
  setBassBoost: (val: number) => void;
  setReverb: (val: number) => void;
  setStereoWidening: (val: number) => void;
  toggleDolbyAtmos: () => void;
  setDolbyProfile: (profile: 'cinema' | 'music' | 'vocal') => void;
  setDolbyDialogueClarity: (val: number) => void;
  toggleEightDAudio: () => void;
  setEightDSpeed: (speed: 'slow' | 'medium' | 'fast') => void;
  setEightDDistance: (dist: 'near' | 'medium' | 'far') => void;
  setEightDMode: (mode: 'orbit' | 'pendulum') => void;
  toggleEQEnabled: () => void;
  resetEQBands: () => void;
  resetAllEQ: () => void;

  // Sleep Timer
  startSleepTimer: (minutes: number, endOfTrack?: boolean) => void;
  cancelSleepTimer: () => void;

  // Playlists & Tracks
  addTracks: (newTracks: Track[]) => void;
  updateTrack: (trackId: string, updates: Partial<Track>) => Promise<boolean>;
  deleteTrack: (trackId: string) => void;
  downloadTrack: (track: Track) => Promise<boolean>;
  deleteDownloadedTrack: (trackId: string) => Promise<void>;
  downloadedTrackIds: Set<string>;
  isDownloading: string | null;
  createPlaylist: (name: string, description?: string) => void;
  deletePlaylist: (playlistId: string) => void;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  reorderPlaylistTracks: (playlistId: string, startIndex: number, endIndex: number) => void;
  linkAudioFileToTrack: (trackId: string, file: File) => Promise<void>;

  // Settings
  updateTheme: (theme: SettingsState['theme']) => void;
  updateAccentColor: (color: string) => void;
  updateCrossfade: (secs: number) => void;
  toggleGapless: () => void;
  clearCache: () => void;
  updateSettings: (partial: Partial<SettingsState>) => void;

  // PWA Home Screen Installation & System Notification Integration
  isInstallable: boolean;
  promptInstall: () => Promise<boolean>;
  requestNotificationPermission: () => Promise<boolean>;
  notificationPermission: NotificationPermission | 'unsupported';
}

const EQ_PRESETS_5: Record<EQPreset, number[]> = {
  'Normal': [0, 0, 0, 0, 0],
  'Bass Boost': [6, 4, 1, 0, 0],
  'Rock': [5, 3, -1, 3, 5],
  'Pop': [-1, 2, 5, 2, -2],
  'Jazz': [4, 2, -2, 2, 4],
  'Classical': [5, 3, -1, 2, 4],
  'EDM': [6, 3, -1, 4, 5],
  'Vocal': [-2, 1, 4, 3, 1],
  'Custom': [0, 0, 0, 0, 0],
};

const EQ_PRESETS_10: Record<EQPreset, number[]> = {
  'Normal': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [8, 7, 5, 3, 1, 0, 0, 1, 2, 2],
  'Rock': [5, 4, 3, -1, -2, 1, 3, 4, 5, 5],
  'Pop': [-1, 1, 2, 4, 5, 3, 2, 0, -1, -2],
  'Jazz': [4, 3, 2, 1, -1, -1, 1, 2, 3, 4],
  'Classical': [5, 4, 3, 1, -1, 1, 2, 3, 4, 4],
  'EDM': [8, 7, 5, 1, -1, 2, 4, 5, 6, 6],
  'Vocal': [-3, -2, 0, 2, 5, 5, 4, 3, 1, 0],
  'Custom': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

const DEFAULT_SETTINGS: SettingsState = {
  theme: 'warm-light-glass',
  accentColor: '#10B981', // Emerald Nature Accent
  streamingQuality: 'high-res', // Spotify-grade: Data Saver (128k) vs High-Res (320k)
  crossfadeSecs: 2,
  gapless: true,
  highQuality: true,
  supportedFormats: ['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a'],
  scanFolders: ['/Storage/emulated/0/Music', '/Storage/emulated/0/Download'],
  autoScanOnStartup: true,
  showLiveEvent: false,
  soundAliveSpectrum: false,
  showTopStatusBar: true,
  topBarRedAccent: true,
  homeShowResumeCard: true,
  homeShowRecent: true,
  homeShowMostPlayed: true,
  libraryDefaultSubTab: 'songs',
  libraryViewMode: 'list',
  libraryShowCharacterGrid: true,
  searchInstantFilter: true,
  searchShowUnheardShelf: true,
  systemNotificationsEnabled: true,
  transitionDelaySecs: 0.005, // 0.005s Ultra-Instant playback response
  autoAdvanceLoop: true,
  homeShelves: {
    showRecentlyPlayed: true,
    showQuickPicks: true,
    showMoodTherapy: true,
    showArtistSpotlight: true,
    showAlbumsSingles: true,
    showAllTracks: true,
    cardStyle: 'portrait',
  },
  nowPlayingConfig: {
    layoutStyle: 'immersive-backdrop',
    showLyricsLine: true,
    showVolumeBar: true,
    infiniteAutoplay: true,
  },
};

const DEFAULT_EQ: EqualizerState = {
  enabled: true,
  preset: 'Bass Boost',
  bandMode: '10-band',
  bands: [8, 7, 5, 3, 1, 0, 0, 1, 2, 2],
  bassBoost: 65,
  reverb: 20,
  stereoWidening: 45,
  dolbyAtmos: true,
  dolbyProfile: 'cinema',
  dolbyDialogueClarity: 70,
  eightDAudio: false,
  eightDSpeed: 'medium',
  eightDDistance: 'medium',
  eightDMode: 'orbit',
};

const PlayerContext = createContext<PlayerContextType | null>(null);

export const PlayerTimeContext = createContext<number>(0);

export const usePlaybackTime = () => {
  return useContext(PlayerTimeContext);
};

const isBannedTrack = (t: Track): boolean => {
  if (!t) return true;
  if (/^nova-track-\d+$/i.test(t.id)) return true;
  const combined = `${t.title || ''} ${t.artist || ''} ${t.album || ''} ${t.folder || ''}`.toLowerCase();
  return (
    combined.includes('samsung') ||
    combined.includes('ringtone') ||
    combined.includes('over the horizon') ||
    combined.includes('notification sound')
  );
};

const isLegacyDemoTrack = (id: string) =>
  id.startsWith('bitchord-') ||
  id.startsWith('cloud-anuv-') ||
  id.startsWith('cloud-local-train-') ||
  id === 'anuv-jain-baarishein' ||
  id === 'anuv-jain-husn' ||
  id === 'anuv-jain-alag-aasmaan' ||
  id === 'anuv-jain-mishri' ||
  id === 'local-train-choo-lo' ||
  id === 'local-train-aaoge-tum-kabhi';

const isUnplayableDeadTrack = (t: Track) => {
  const id = t.id || '';
  const url = t.audioUrl || '';
  return (
    id.startsWith('tg-anuv-arz-kiya-hai') ||
    id.startsWith('tg-local-train-') ||
    id.startsWith('tg-garvit-') ||
    id.startsWith('tg-pritam-') ||
    id.startsWith('tg-keane-') ||
    id.startsWith('tg-anuv-jo-tum-mere-ho') ||
    id.startsWith('tg-arijit-') ||
    id.startsWith('tg-nadaan-') ||
    id.startsWith('tg-AgADFSE') ||
    id.startsWith('tg-sajid-') ||
    id.startsWith('tg-banjaare-') ||
    id.startsWith('tg-kaavish-') ||
    id.startsWith('tg-redbone-') ||
    id.startsWith('tg-maan-') ||
    id.startsWith('tg-radiohead-') ||
    id.startsWith('tg-AgADXiE') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAME') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMF') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMH') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAML') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMM') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMN') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMO') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMP') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMR') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMS') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMU') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMV') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMW') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMX') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMo') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMp') ||
    url.includes('CQACAgUAAyEFAATTJi5KAAMr')
  );
};

const DEFAULT_TRACK_MAP = new Map(DEFAULT_TRACKS.map(dt => [dt.id, dt]));

function sanitizeCatalogTracks(raw: Track[]): Track[] {
  const filtered = raw.filter(
    (t: Track) => t && t.id && !isBannedTrack(t) && !isLegacyDemoTrack(t.id) && !isUnplayableDeadTrack(t)
  );
  const updated = filtered.map((t: Track) => {
    const fresh = DEFAULT_TRACK_MAP.get(t.id);
    return fresh
      ? { ...t, ...fresh, playCount: t.playCount ?? fresh.playCount, isFavorite: t.isFavorite ?? fresh.isFavorite }
      : t;
  });
  const existingIds = new Set(updated.map((t: Track) => t.id));
  const missingDefaults = DEFAULT_TRACKS.filter(dt => !existingIds.has(dt.id));
  return missingDefaults.length > 0 ? [...missingDefaults, ...updated] : updated;
}

function tracksAreEquivalent(a: Track[], b: Track[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      !y ||
      x.id !== y.id ||
      x.title !== y.title ||
      x.artist !== y.artist ||
      x.album !== y.album ||
      x.genre !== y.genre ||
      x.coverArt !== y.coverArt ||
      x.audioUrl !== y.audioUrl
    ) {
      return false;
    }
  }
  return true;
}

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Fast non-blocking initial state; full 10,000+ song catalog hydrates asynchronously from IndexedDB
  const [tracks, setTracks] = useState<Track[]>(DEFAULT_TRACKS);
  const catalogHydratedRef = useRef(false);
  const catalogSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let loaded = await loadTracksCatalog();
        // One-time seamless migration from legacy localStorage catalog
        if (!loaded || loaded.length === 0) {
          try {
            const legacy = localStorage.getItem('nova_tracks');
            if (legacy) {
              const parsed = JSON.parse(legacy);
              if (Array.isArray(parsed) && parsed.length > 0) {
                loaded = parsed;
              }
              localStorage.removeItem('nova_tracks');
            }
          } catch {
            // ignore legacy parse issues
          }
        } else {
          // Ensure legacy 5MB localStorage key doesn't eat quota
          try {
            localStorage.removeItem('nova_tracks');
          } catch {}
        }

        if (!cancelled && loaded && loaded.length > 0) {
          const sanitized = sanitizeCatalogTracks(loaded);
          if (sanitized.length > 0) {
            setTracks(prev => {
              // Preserve any fresher cloud tracks that arrived before IndexedDB finished
              const prevMap = new Map(prev.map(t => [t.id, t]));
              const mergedMap = new Map<string, Track>();
              for (const t of sanitized) {
                mergedMap.set(t.id, t);
              }
              for (const [id, pt] of prevMap.entries()) {
                const existing = mergedMap.get(id);
                if (!existing) {
                  mergedMap.set(id, pt);
                } else {
                  mergedMap.set(id, {
                    ...existing,
                    ...pt,
                    lyrics: pt.lyrics && pt.lyrics.length > 0 ? pt.lyrics : existing.lyrics,
                    isFavorite: existing.isFavorite ?? pt.isFavorite,
                    playCount: Math.max(existing.playCount || 0, pt.playCount || 0),
                  });
                }
              }
              return Array.from(mergedMap.values());
            });
            saveTracksCatalog(sanitized).catch(() => {});
          }
        }
      } finally {
        catalogHydratedRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const [playlists, setPlaylists] = useState<Playlist[]>(() => {
    try {
      const saved = localStorage.getItem('nova_playlists');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // fallback
    }
    return INITIAL_PLAYLISTS;
  });

  const [settings, setSettings] = useState<SettingsState>(() => {
    try {
      const saved = localStorage.getItem('nova_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          showLiveEvent: false, // Turned off as requested
          homeShelves: {
            ...DEFAULT_SETTINGS.homeShelves,
            ...(parsed.homeShelves || {})
          },
          nowPlayingConfig: {
            ...DEFAULT_SETTINGS.nowPlayingConfig,
            ...(parsed.nowPlayingConfig || {})
          }
        };
      }
    } catch {
      // fallback
    }
    return DEFAULT_SETTINGS;
  });

  const [equalizer, setEqualizer] = useState<EqualizerState>(() => {
    try {
      const saved = localStorage.getItem('nova_equalizer');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_EQ,
          ...parsed,
          bandMode: '10-band',
          bands: Array.isArray(parsed.bands) && parsed.bands.length === 10
            ? parsed.bands
            : DEFAULT_EQ.bands
        };
      }
    } catch {
      // fallback
    }
    return DEFAULT_EQ;
  });

  const [currentTrack, setCurrentTrack] = useState<Track | null>(DEFAULT_TRACKS[0]);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const currentTimeRef = useRef<number>(0);
  const [duration, setDuration] = useState<number>(DEFAULT_TRACKS[0].duration);
  const [volume, setVolumeState] = useState<number>(0.85);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [shuffle, setShuffle] = useState<ShuffleMode>('off');
  const [repeat, setRepeat] = useState<RepeatMode>('all');

  const [queue, setQueue] = useState<Track[]>(DEFAULT_TRACKS);
  const [queueIndex, setQueueIndex] = useState<number>(0);

  // Sleep timer
  const [sleepTimer, setSleepTimer] = useState<{
    minutes: number | null;
    remainingSeconds: number | null;
    endOfTrack: boolean;
  }>({
    minutes: null,
    remainingSeconds: null,
    endOfTrack: false,
  });

  // UI Modals
  const [nowPlayingOpen, setNowPlayingOpen] = useState<boolean>(false);
  const [equalizerOpen, setEqualizerOpen] = useState<boolean>(false);
  const [queueOpen, setQueueOpen] = useState<boolean>(false);
  const [lyricsOpen, setLyricsOpen] = useState<boolean>(false);
  const [lockScreenOpen, setLockScreenOpen] = useState<boolean>(false);
  const [notificationShadeOpen, setNotificationShadeOpen] = useState<boolean>(false);
  const [sleepTimerOpen, setSleepTimerOpen] = useState<boolean>(false);
  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const [playlistModalOpen, setPlaylistModalOpen] = useState<boolean>(false);
  const [customizerOpen, setCustomizerOpen] = useState<boolean>(false);
  const [carModeOpen, setCarModeOpen] = useState<boolean>(false);
  const [iemModalOpen, setIEMModalOpen] = useState<boolean>(false);
  const [iemSoundStage, setIEMSoundStage] = useState<IEMSoundStageState>(() => {
    try {
      const saved = localStorage.getItem('nova_iem_soundstage');
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      enabled: true,
      targetCurve: 'harman-in-ear',
      crossfeed: 'studio',
      subBassRumble: 75,
      trebleAir: 65,
      driverImpedance: 'standard',
    };
  });

  const iemSaveTimerRef = useRef<any>(null);
  const updateIEMSoundStage = (updates: Partial<IEMSoundStageState>) => {
    setIEMSoundStage(prev => {
      const next = { ...prev, ...updates };
      if (iemSaveTimerRef.current) clearTimeout(iemSaveTimerRef.current);
      iemSaveTimerRef.current = setTimeout(() => {
        try {
          localStorage.setItem('nova_iem_soundstage', JSON.stringify(next));
        } catch {}
      }, 300);
      return next;
    });
  };

  useEffect(() => {
    audioEngine.applyIEMSoundStage(iemSoundStage);
  }, [iemSoundStage]);

  // Keep currentTrack and queue metadata in sync with latest fresh covers/metadata
  useEffect(() => {
    if (currentTrack) {
      const fresh = tracks.find(t => t.id === currentTrack.id);
      if (fresh && (fresh.coverArt !== currentTrack.coverArt || fresh.audioUrl !== currentTrack.audioUrl || fresh.title !== currentTrack.title)) {
        setCurrentTrack(prev => (prev ? { ...prev, ...fresh } : fresh));
      }
    }
  }, [tracks]);

  const [downloadedTrackIds, setDownloadedTrackIds] = useState<Set<string>>(new Set());
  const [isDownloading, setIsDownloading] = useState<string | null>(null);

  // Native PWA Home Screen Installation & Notification Listeners
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);
  const [isInstallable, setIsInstallable] = useState<boolean>(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>('default');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const handleBeforeInstall = (e: any) => {
        e.preventDefault();
        setDeferredInstallPrompt(e);
        setIsInstallable(true);
      };
      window.addEventListener('beforeinstallprompt', handleBeforeInstall);

      const handleAppInstalled = () => {
        setIsInstallable(false);
        setDeferredInstallPrompt(null);
      };
      window.addEventListener('appinstalled', handleAppInstalled);

      if ('Notification' in window) {
        setNotificationPermission(Notification.permission);
      }

      return () => {
        window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
        window.removeEventListener('appinstalled', handleAppInstalled);
      };
    }
  }, []);

  const promptInstall = async (): Promise<boolean> => {
    if (!deferredInstallPrompt) {
      return false;
    }
    try {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        setIsInstallable(false);
        setDeferredInstallPrompt(null);
        return true;
      }
    } catch (e) {
      console.warn('Install prompt error:', e);
    }
    return false;
  };

  const requestNotificationPermission = async (): Promise<boolean> => {
    const granted = await notificationService.requestPermission();
    setNotificationPermission(notificationService.getPermissionStatus());
    if (granted && currentTrack) {
      notificationService.showPlaybackNotification(currentTrack, isPlaying);
    }
    return granted;
  };

  // Load offline stored track IDs on startup
  useEffect(() => {
    getAllDownloadedTrackIds().then(ids => {
      setDownloadedTrackIds(ids);
      // Mark matching tracks as downloaded
      setTracks(prev => prev.map(t => ids.has(t.id) ? { ...t, isDownloaded: true } : t));
    }).catch(() => {});
  }, []);

  // Sync server tracks and listen to live Telegram cloud sync events
  useEffect(() => {
    const syncFromCloud = async () => {
      try {
        const apiBase = getApiBaseUrl();
        const res = await fetch(`${apiBase}/api/tracks?lite=1`, {
          credentials: 'include',
          headers: getAuthHeaders(),
        });
        if (res.status === 401) {
          emitAuthExpired('Your access was revoked or moved to another device.');
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.tracks) && data.tracks.length > 0) {
            setTracks(prev => {
              const serverTracks: Track[] = data.tracks;
              const prevById = new Map(prev.map(p => [p.id, p]));
              const serverIds = new Set(serverTracks.map(t => t.id));
              const localOnly = prev.filter(p => !serverIds.has(p.id) && (p.file || p.isDownloaded));
              const updatedServer = serverTracks.map(st => {
                const local = prevById.get(st.id);
                if (!local) return st;
                return {
                  ...st,
                  isFavorite: local.isFavorite,
                  playCount: Math.max(st.playCount || 0, local.playCount || 0),
                  isDownloaded: local.isDownloaded || st.isDownloaded,
                  lyrics: st.lyrics && st.lyrics.length > 0 ? st.lyrics : local.lyrics,
                };
              });
              const merged = [...updatedServer, ...localOnly];
              return tracksAreEquivalent(merged, prev) ? prev : merged;
            });
          }
        }
      } catch {}
    };

    syncFromCloud();

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        syncFromCloud();
      }
    };
    const handleOnline = () => {
      syncFromCloud();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    window.addEventListener('online', handleOnline);

    const handleCloudUpdate = (e: CustomEvent<Track[]>) => {
      if (e.detail && Array.isArray(e.detail) && e.detail.length > 0) {
        const incoming = e.detail;
        const incomingById = new Map(incoming.map(t => [t.id, t]));
        setTracks(prev => {
          const prevIds = new Set(prev.map(p => p.id));
          const newTracks = incoming.filter(t => !prevIds.has(t.id));
          const updatedExisting = prev.map(p => {
            const match = incomingById.get(p.id);
            if (!match) return p;
            return {
              ...p,
              ...match,
              isFavorite: p.isFavorite,
              playCount: Math.max(p.playCount || 0, match.playCount || 0),
              isDownloaded: p.isDownloaded || match.isDownloaded,
              lyrics: match.lyrics && match.lyrics.length > 0 ? match.lyrics : p.lyrics,
            };
          });
          const merged = [...newTracks, ...updatedExisting];
          return tracksAreEquivalent(merged, prev) ? prev : merged;
        });

        // Also add new tracks to queue using O(1) Set lookup
        setQueue(prevQueue => {
          const queueIds = new Set(prevQueue.map(q => q.id));
          const newToAdd = incoming.filter(t => !queueIds.has(t.id));
          return newToAdd.length > 0 ? [...newToAdd, ...prevQueue] : prevQueue;
        });

        // Also update currently playing track if it was edited or enriched
        setCurrentTrack(curr => {
          if (!curr) return incoming[0] || null;
          const match = incomingById.get(curr.id);
          if (!match) return curr;
          if (
            curr.title === match.title &&
            curr.artist === match.artist &&
            curr.album === match.album &&
            curr.coverArt === match.coverArt &&
            curr.genre === match.genre &&
            curr.audioUrl === match.audioUrl
          ) {
            return curr;
          }
          return {
            ...curr,
            ...match,
            lyrics: match.lyrics && match.lyrics.length > 0 ? match.lyrics : curr.lyrics,
          };
        });
      }
    };

    window.addEventListener('nova-cloud-tracks-updated' as any, handleCloudUpdate);
    return () => {
      window.removeEventListener('nova-cloud-tracks-updated' as any, handleCloudUpdate);
      window.removeEventListener('online', handleOnline);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, []);

  // Offline track download handler
  const downloadTrack = async (track: Track): Promise<boolean> => {
    setIsDownloading(track.id);
    try {
      const ok = await downloadAndSaveTrackOffline(track, true);
      if (ok) {
        setDownloadedTrackIds(prev => new Set([...prev, track.id]));
        setTracks(prev => prev.map(t => t.id === track.id ? { ...t, isDownloaded: true } : t));
      }
      return ok;
    } catch (err) {
      console.warn('Failed to download track offline:', err);
      return false;
    } finally {
      setIsDownloading(null);
    }
  };

  const deleteDownloadedTrack = async (trackId: string): Promise<void> => {
    try {
      await deleteStoredTrack(trackId);
      setDownloadedTrackIds(prev => {
        const copy = new Set(prev);
        copy.delete(trackId);
        return copy;
      });
      setTracks(prev => prev.map(t => t.id === trackId ? { ...t, isDownloaded: false } : t));
    } catch (err) {
      console.warn('Failed to delete offline track:', err);
    }
  };

  // References for event loops and timer management
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const settingsRef = useRef<SettingsState>(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const stateRef = useRef({
    currentTrack,
    isPlaying,
    queue,
    queueIndex,
    repeat,
    shuffle,
    sleepTimer,
    tracks,
  });

  useEffect(() => {
    stateRef.current = {
      currentTrack,
      isPlaying,
      queue,
      queueIndex,
      repeat,
      shuffle,
      sleepTimer,
      tracks,
    };
  }, [currentTrack, isPlaying, queue, queueIndex, repeat, shuffle, sleepTimer, tracks]);

  // Load tracks from IndexedDB to restore dropped/imported files across sessions
  useEffect(() => {
    getAllStoredTracks().then((stored) => {
      if (stored && stored.length > 0) {
        // Clean up any banned/ringtone tracks from IndexedDB
        const cleanStored: Track[] = [];
        for (const t of stored) {
          if (isBannedTrack(t)) {
            deleteStoredTrack(t.id).catch(() => {});
          } else {
            cleanStored.push(t);
          }
        }

        setTracks(prev => {
          const existingIds = new Set(prev.map(t => t.id));
          const newStored = cleanStored.filter(s => !existingIds.has(s.id));
          if (newStored.length > 0) {
            return [...newStored, ...prev];
          }
          return prev;
        });
      }
    }).catch(err => {
      console.warn('Error loading stored tracks:', err);
    });

    // Automatically load songs from Telegram Bot Cloud on app open (no manual sync button required)
    const syncTelegramCloud = async () => {
      try {
        const cloudTracks = await telegramCloudService.autoFetchTracks();
        if (cloudTracks && cloudTracks.length > 0) {
          setTracks(prev => {
            const prevById = new Map(prev.map(p => [p.id, p]));
            const localTracks = prev.filter(t => t.file || !t.id.startsWith('tg-'));
            const cloudIds = new Set(cloudTracks.map(c => c.id));
            const filteredLocal = localTracks.filter(l => !cloudIds.has(l.id));
            const enrichedCloud = cloudTracks.map(ct => {
              const local = prevById.get(ct.id);
              if (!local) return ct;
              return {
                ...ct,
                isFavorite: local.isFavorite,
                playCount: Math.max(ct.playCount || 0, local.playCount || 0),
                isDownloaded: local.isDownloaded || ct.isDownloaded,
                lyrics: ct.lyrics && ct.lyrics.length > 0 ? ct.lyrics : local.lyrics,
              };
            });
            const merged = [...enrichedCloud, ...filteredLocal];

            // Only update state when IDs or metadata/artwork actually changed
            if (tracksAreEquivalent(merged, prev)) {
              return prev;
            }
            return merged;
          });

          // Keep queue up-to-date with new cloud tracks only if new tracks were added
          setQueue(prev => {
            const queueIds = new Set(prev.map(t => t.id));
            const toAdd = cloudTracks.filter(c => !queueIds.has(c.id));
            if (toAdd.length > 0) {
              return [...prev, ...toAdd];
            }
            return prev;
          });

          // Set initial track if none is set
          setCurrentTrack(prev => {
            if (!prev) return cloudTracks[0];
            return prev;
          });
        }
      } catch (err) {
        console.warn('Auto Telegram sync error:', err);
      }
    };

    // Initial sync
    syncTelegramCloud();

    // Auto-refresh when user switches back from Telegram to the app tab
    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        syncTelegramCloud();
      }
    };
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    // Periodic gentle background check every 45 seconds (focus/visibility triggers immediately)
    const interval = setInterval(syncTelegramCloud, 45000);

    return () => {
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      clearInterval(interval);
    };
  }, []);

  // Persist full catalog asynchronously to IndexedDB (supports 10,000+ songs without 5MB localStorage limits)
  useEffect(() => {
    if (!catalogHydratedRef.current) return;
    if (catalogSaveTimerRef.current !== null) {
      window.clearTimeout(catalogSaveTimerRef.current);
    }
    catalogSaveTimerRef.current = window.setTimeout(() => {
      catalogSaveTimerRef.current = null;
      saveTracksCatalog(tracks).catch(() => {});
    }, 600);
    return () => {
      if (catalogSaveTimerRef.current !== null) {
        window.clearTimeout(catalogSaveTimerRef.current);
        catalogSaveTimerRef.current = null;
      }
    };
  }, [tracks]);

  // Persist playlists
  useEffect(() => {
    try {
      localStorage.setItem('nova_playlists', JSON.stringify(playlists));
    } catch {
      // ignore
    }
  }, [playlists]);

  // Persist settings
  useEffect(() => {
    try {
      localStorage.setItem('nova_settings', JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  // System Playback Notification
  useEffect(() => {
    if (settings.systemNotificationsEnabled && currentTrack) {
      notificationService.showPlaybackNotification(currentTrack, isPlaying);
    }
  }, [currentTrack, isPlaying, settings.systemNotificationsEnabled]);

  // Persist & apply EQ (instant Web Audio response + debounced localStorage write)
  const eqSaveTimerRef = useRef<any>(null);
  useEffect(() => {
    audioEngine.applyEqualizer(equalizer);
    if (eqSaveTimerRef.current) clearTimeout(eqSaveTimerRef.current);
    eqSaveTimerRef.current = setTimeout(() => {
      try {
        localStorage.setItem('nova_equalizer', JSON.stringify(equalizer));
      } catch {}
    }, 300);
  }, [equalizer]);

  // Handle sleep timer countdown
  useEffect(() => {
    if (sleepTimer.remainingSeconds === null || sleepTimer.remainingSeconds <= 0) return;

    const timer = setInterval(() => {
      setSleepTimer(prev => {
        if (prev.remainingSeconds === null) return prev;
        if (prev.remainingSeconds <= 1) {
          if (!prev.endOfTrack) {
            audioEngine.pause();
            setIsPlaying(false);
          }
          return { minutes: null, remainingSeconds: null, endOfTrack: prev.endOfTrack };
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [sleepTimer.remainingSeconds, sleepTimer.endOfTrack]);

  // Setup AudioEngine callbacks and media keys
  useEffect(() => {
    let hasPreloadedNext = false;

    audioEngine.setCallbacks(
      (time) => {
        currentTimeRef.current = time;
        setCurrentTime(time);

        // Spotify-grade: Preload the next song 20s before track ends for zero buffer lag
        const track = stateRef.current.currentTrack;
        const dur = track?.duration || 0;
        if (dur > 30 && time >= dur - 22 && !hasPreloadedNext) {
          hasPreloadedNext = true;
          const { queue, queueIndex, tracks } = stateRef.current;
          const pool = queue.length > 0 ? queue : tracks;
          if (pool.length > 1) {
            const nextIdx = (queueIndex + 1) % pool.length;
            const nextSong = pool[nextIdx];
            if (nextSong) {
              audioEngine.preloadNextTrack(nextSong);
            }
          }
        }
      },
      () => {
        hasPreloadedNext = false;
        handleTrackEnded();
      }
    );

    const handlePrev = () => prevTrack();
    const handleNext = () => nextTrack();
    const handlePlayState = (e: any) => {
      if (e?.detail && typeof e.detail.isPlaying === 'boolean') {
        setIsPlaying(e.detail.isPlaying);
      }
    };
    const handlePlayCmd = () => {
      audioEngine.resume();
      setIsPlaying(true);
    };
    const handlePauseCmd = () => {
      audioEngine.pause();
      setIsPlaying(false);
    };

    window.addEventListener('nova-prev-track', handlePrev);
    window.addEventListener('nova-next-track', handleNext);
    window.addEventListener('nova-play-state', handlePlayState);
    window.addEventListener('nova-play', handlePlayCmd);
    window.addEventListener('nova-pause', handlePauseCmd);

    return () => {
      window.removeEventListener('nova-prev-track', handlePrev);
      window.removeEventListener('nova-next-track', handleNext);
      window.removeEventListener('nova-play-state', handlePlayState);
      window.removeEventListener('nova-play', handlePlayCmd);
      window.removeEventListener('nova-pause', handlePauseCmd);
    };
  }, []);

  const handleTrackEnded = () => {
    const { repeat, queue, queueIndex, sleepTimer, tracks } = stateRef.current;
    const currentSettings = settingsRef.current;

    // Clear any active auto-advance timer
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    // Check sleep timer endOfTrack
    if (sleepTimer.endOfTrack && sleepTimer.remainingSeconds !== null && sleepTimer.remainingSeconds <= 0) {
      audioEngine.pause();
      setIsPlaying(false);
      setSleepTimer({ minutes: null, remainingSeconds: null, endOfTrack: false });
      return;
    }

    if (repeat === 'one') {
      if (stateRef.current.currentTrack) {
        audioEngine.seek(0);
        audioEngine.resume();
        setCurrentTime(0);
        setIsPlaying(true);
      }
      return;
    }

    // Determine effective queue
    let effectiveQueue = queue.length > 0 ? queue : tracks;

    // If current queue only had 1 song or is empty, seamlessly fall back to full library tracks
    if (effectiveQueue.length <= 1 && tracks.length > 1) {
      effectiveQueue = tracks;
    }

    const curId = stateRef.current.currentTrack?.id;
    const curIdx = curId ? effectiveQueue.findIndex(t => t.id === curId) : queueIndex;
    const baseIdx = curIdx !== -1 ? curIdx : queueIndex;

    let nextIdx = baseIdx + 1;

    if (stateRef.current.shuffle === 'all' && effectiveQueue.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * effectiveQueue.length);
      } while (nextIdx === baseIdx && effectiveQueue.length > 1);
    } else if (nextIdx >= effectiveQueue.length) {
      // Loop back to start if repeat is 'all' or autoAdvanceLoop is enabled (default true)
      if (repeat === 'all' || currentSettings.autoAdvanceLoop !== false) {
        nextIdx = 0;
      } else {
        setIsPlaying(false);
        return;
      }
    }

    const nextTr = effectiveQueue[nextIdx];
    if (!nextTr) {
      setIsPlaying(false);
      return;
    }

    const delaySecs = currentSettings.transitionDelaySecs ?? 0.005;
    const delayMs = delaySecs <= 0.005 ? 0 : Math.max(0, delaySecs * 1000);

    const executeAdvance = () => {
      setQueue(effectiveQueue);
      setQueueIndex(nextIdx);
      setCurrentTrack(nextTr);
      setDuration(nextTr.duration);
      setCurrentTime(0);
      setIsPlaying(true);
      audioEngine.playTrack(nextTr, 0, currentSettings.crossfadeSecs);
      incrementPlayCount(nextTr.id);
    };

    if (delayMs > 0) {
      // User specified a time gap (> 0.005s) before next song starts
      audioEngine.pause();
      setIsPlaying(false);
      autoAdvanceTimerRef.current = window.setTimeout(() => {
        executeAdvance();
      }, delayMs);
    } else {
      // 0.005s Ultra-Instant transition - plays immediately with 0 delay!
      executeAdvance();
    }
  };

  const incrementPlayCount = (trackId: string) => {
    setTracks(prev => prev.map(t => {
      if (t.id === trackId) {
        return { ...t, playCount: t.playCount + 1, lastPlayed: Date.now() };
      }
      return t;
    }));

    // Update Recently Played playlist
    setPlaylists(prev => prev.map(p => {
      if (p.id === 'playlist-recent') {
        const existing = p.trackIds.filter(id => id !== trackId);
        return { ...p, trackIds: [trackId, ...existing].slice(0, 25), updatedAt: Date.now() };
      }
      return p;
    }));
  };

  const playTrack = (track: Track, newQueue?: Track[]) => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    let q = queue;
    let idx = queueIndex;

    if (newQueue) {
      q = newQueue;
      setQueue(newQueue);
      idx = newQueue.findIndex(t => t.id === track.id);
      if (idx === -1) {
        q = [track, ...newQueue];
        setQueue(q);
        idx = 0;
      }
    } else {
      idx = queue.findIndex(t => t.id === track.id);
      if (idx === -1) {
        q = [...queue, track];
        setQueue(q);
        idx = q.length - 1;
      }
    }

    setQueueIndex(idx);
    setCurrentTrack(track);
    setDuration(track.duration);
    setCurrentTime(0);
    setIsPlaying(true);

    audioEngine.playTrack(track, 0, settingsRef.current.crossfadeSecs);
    incrementPlayCount(track.id);

    // Auto-resolve synchronized lyrics if missing
    if (!track.lyrics || track.lyrics.length === 0) {
      lyricsService.getLyricsForTrack(track.title, track.artist, track.duration).then(resolvedLyrics => {
        if (resolvedLyrics && resolvedLyrics.length > 0) {
          setCurrentTrack(prev => (prev && prev.id === track.id ? { ...prev, lyrics: resolvedLyrics } : prev));
          setTracks(prevTracks => prevTracks.map(t => t.id === track.id ? { ...t, lyrics: resolvedLyrics } : t));
        }
      }).catch(() => {});
    }
  };

  const togglePlayPause = () => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    if (!currentTrack) {
      if (tracks.length > 0) {
        playTrack(tracks[0]);
      }
      return;
    }

    audioEngine.ensureAudioUnlocked();

    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
    } else {
      if (audioEngine.isCurrentTrackLoaded()) {
        audioEngine.resume();
      } else {
        audioEngine.playTrack(currentTrack, currentTimeRef.current || 0, settingsRef.current.crossfadeSecs);
      }
      setIsPlaying(true);
    }
  };

  const nextTrack = () => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    const { queue, queueIndex, shuffle, tracks, currentTrack } = stateRef.current;
    let effectiveQueue = queue.length > 0 ? queue : tracks;
    if (effectiveQueue.length <= 1 && tracks.length > 1) {
      effectiveQueue = tracks;
    }
    if (effectiveQueue.length === 0) return;

    // Find real position of current track in effectiveQueue
    const curIdx = currentTrack ? effectiveQueue.findIndex(t => t.id === currentTrack.id) : queueIndex;
    const baseIdx = curIdx !== -1 ? curIdx : queueIndex;

    let nextIdx = baseIdx + 1;
    if (shuffle === 'all' && effectiveQueue.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * effectiveQueue.length);
      } while (nextIdx === baseIdx && effectiveQueue.length > 1);
    } else if (nextIdx >= effectiveQueue.length) {
      // Reached the last track: strictly wrap around to index 0 (the FIRST song)!
      nextIdx = 0;
    }

    const nextTr = effectiveQueue[nextIdx];
    if (!nextTr) return;

    setQueue(effectiveQueue);
    setQueueIndex(nextIdx);
    setCurrentTrack(nextTr);
    setDuration(nextTr.duration);
    setCurrentTime(0);
    setIsPlaying(true);
    audioEngine.playTrack(nextTr, 0, settingsRef.current.crossfadeSecs);
    incrementPlayCount(nextTr.id);
  };

  const prevTrack = () => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    const { queue, queueIndex, tracks, currentTrack } = stateRef.current;
    let effectiveQueue = queue.length > 0 ? queue : tracks;
    if (effectiveQueue.length <= 1 && tracks.length > 1) {
      effectiveQueue = tracks;
    }
    if (effectiveQueue.length === 0) return;

    if (currentTimeRef.current > 3) {
      audioEngine.seek(0);
      currentTimeRef.current = 0;
      setCurrentTime(0);
      return;
    }

    const curIdx = currentTrack ? effectiveQueue.findIndex(t => t.id === currentTrack.id) : queueIndex;
    const baseIdx = curIdx !== -1 ? curIdx : queueIndex;

    let prevIdx = baseIdx - 1;
    if (prevIdx < 0) {
      prevIdx = effectiveQueue.length - 1;
    }

    const prevTr = effectiveQueue[prevIdx];
    if (!prevTr) return;

    setQueue(effectiveQueue);
    setQueueIndex(prevIdx);
    setCurrentTrack(prevTr);
    setDuration(prevTr.duration);
    setCurrentTime(0);
    setIsPlaying(true);
    audioEngine.playTrack(prevTr, 0, settingsRef.current.crossfadeSecs);
    incrementPlayCount(prevTr.id);
  };

  const seek = (seconds: number) => {
    currentTimeRef.current = seconds;
    setCurrentTime(seconds);
    audioEngine.seek(seconds);
  };

  const setVolume = (val: number) => {
    setVolumeState(val);
    if (isMuted && val > 0) {
      setIsMuted(false);
    }
    audioEngine.setVolume(val);
  };

  const toggleMute = () => {
    const newMute = !isMuted;
    setIsMuted(newMute);
    audioEngine.setMute(newMute);
  };

  const toggleFavorite = (trackId: string) => {
    setTracks(prev => prev.map(t => {
      if (t.id === trackId) {
        const updatedFav = !t.isFavorite;
        // Also update Favourites playlist
        setPlaylists(plList => plList.map(pl => {
          if (pl.id === 'playlist-favorites') {
            const has = pl.trackIds.includes(trackId);
            const newTrackIds = updatedFav
              ? (has ? pl.trackIds : [...pl.trackIds, trackId])
              : pl.trackIds.filter(id => id !== trackId);
            return { ...pl, trackIds: newTrackIds, updatedAt: Date.now() };
          }
          return pl;
        }));
        return { ...t, isFavorite: updatedFav };
      }
      return t;
    }));

    if (currentTrack?.id === trackId) {
      setCurrentTrack(prev => prev ? { ...prev, isFavorite: !prev.isFavorite } : null);
    }
  };

  const reorderQueue = (startIndex: number, endIndex: number) => {
    setQueue(prev => {
      const result = Array.from(prev);
      const [removed] = result.splice(startIndex, 1);
      result.splice(endIndex, 0, removed);
      return result;
    });
  };

  const removeFromQueue = (index: number) => {
    setQueue(prev => prev.filter((_, i) => i !== index));
    if (index < queueIndex) {
      setQueueIndex(queueIndex - 1);
    }
  };

  const clearQueue = () => {
    if (currentTrack) {
      setQueue([currentTrack]);
      setQueueIndex(0);
    } else {
      setQueue([]);
      setQueueIndex(0);
    }
  };

  const addToQueue = (track: Track) => {
    setQueue(prev => [...prev, track]);
  };

  const playNext = (track: Track) => {
    setQueue(prev => {
      const newQ = [...prev];
      newQ.splice(queueIndex + 1, 0, track);
      return newQ;
    });
  };

  // Equalizer actions
  const setEQPreset = (preset: EQPreset) => {
    setEqualizer(prev => {
      const mode = prev.bandMode || '10-band';
      const presetBands = mode === '10-band' 
        ? (EQ_PRESETS_10[preset] || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
        : (EQ_PRESETS_5[preset] || [0, 0, 0, 0, 0]);
      return {
        ...prev,
        enabled: true,
        preset,
        bands: [...presetBands],
      };
    });
  };

  const setEQBand = (bandIndex: number, gain: number) => {
    setEqualizer(prev => {
      const newBands = [...prev.bands];
      newBands[bandIndex] = gain;
      return {
        ...prev,
        enabled: true,
        preset: 'Custom',
        bands: newBands,
      };
    });
  };

  const setEQBandMode = (bandMode: '5-band' | '10-band') => {
    setEqualizer(prev => {
      const presetBands = bandMode === '10-band'
        ? (EQ_PRESETS_10[prev.preset] || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
        : (EQ_PRESETS_5[prev.preset] || [0, 0, 0, 0, 0]);
      return {
        ...prev,
        bandMode,
        bands: [...presetBands],
      };
    });
  };

  const setBassBoost = (bassBoost: number) => {
    setEqualizer(prev => ({ ...prev, enabled: true, bassBoost }));
  };

  const setReverb = (reverb: number) => {
    setEqualizer(prev => ({ ...prev, enabled: true, reverb }));
  };

  const setStereoWidening = (stereoWidening: number) => {
    setEqualizer(prev => ({ ...prev, enabled: true, stereoWidening }));
  };

  const toggleDolbyAtmos = () => {
    setEqualizer(prev => ({ ...prev, dolbyAtmos: !prev.dolbyAtmos }));
  };

  const setDolbyProfile = (dolbyProfile: 'cinema' | 'music' | 'vocal') => {
    setEqualizer(prev => ({ ...prev, dolbyProfile }));
  };

  const setDolbyDialogueClarity = (dolbyDialogueClarity: number) => {
    setEqualizer(prev => ({ ...prev, dolbyDialogueClarity }));
  };

  const toggleEightDAudio = () => {
    setEqualizer(prev => ({ ...prev, eightDAudio: !prev.eightDAudio }));
  };

  const setEightDSpeed = (eightDSpeed: 'slow' | 'medium' | 'fast') => {
    setEqualizer(prev => ({ ...prev, eightDSpeed }));
  };

  const setEightDDistance = (eightDDistance: 'near' | 'medium' | 'far') => {
    setEqualizer(prev => ({ ...prev, eightDDistance }));
  };

  const setEightDMode = (eightDMode: 'orbit' | 'pendulum') => {
    setEqualizer(prev => ({ ...prev, eightDMode }));
  };

  const toggleEQEnabled = () => {
    setEqualizer(prev => ({ ...prev, enabled: !prev.enabled }));
  };

  const resetEQBands = () => {
    setEqualizer(prev => {
      const mode = prev.bandMode || '10-band';
      const count = mode === '5-band' ? 5 : 10;
      return {
        ...prev,
        preset: 'Normal',
        bands: new Array(count).fill(0),
      };
    });
  };

  const resetAllEQ = () => {
    setEqualizer(prev => {
      const mode = prev.bandMode || '10-band';
      const count = mode === '5-band' ? 5 : 10;
      return {
        ...prev,
        preset: 'Normal',
        bands: new Array(count).fill(0),
        bassBoost: 0,
        reverb: 0,
        stereoWidening: 0,
        dolbyAtmos: false,
        eightDAudio: false,
      };
    });
  };

  // Sleep Timer
  const startSleepTimer = (minutes: number, endOfTrack: boolean = false) => {
    setSleepTimer({
      minutes,
      remainingSeconds: minutes * 60,
      endOfTrack,
    });
  };

  const cancelSleepTimer = () => {
    setSleepTimer({
      minutes: null,
      remainingSeconds: null,
      endOfTrack: false,
    });
  };

  // Tracks & Playlists
  const addTracks = (newTracks: Track[]) => {
    setTracks(prev => {
      // Update any matching existing tracks with latest audioUrl and coverArt
      const updated = prev.map(p => {
        const matching = newTracks.find(n => n.id === p.id || n.title.toLowerCase().trim() === p.title.toLowerCase().trim());
        return matching ? { ...p, ...matching } : p;
      });
      const updatedIds = new Set(updated.map(t => t.id));
      const updatedTitles = new Set(updated.map(t => t.title.toLowerCase().trim()));
      const newItems = newTracks.filter(t => !updatedIds.has(t.id) && !updatedTitles.has(t.title.toLowerCase().trim()));
      return [...updated, ...newItems];
    });
    setQueue(prev => {
      const queueIds = new Set(prev.map(t => t.id));
      const toAdd = newTracks.filter(t => !queueIds.has(t.id));
      return [...prev, ...toAdd];
    });
  };

  const updateTrack = async (trackId: string, updates: Partial<Track>): Promise<boolean> => {
    // 1. Update in local tracks state immediately
    setTracks(prev => prev.map(t => (t.id === trackId || (t as any).fileId === trackId) ? { ...t, ...updates, hasCustomMetadata: true } : t));
    // 2. Update in currentTrack if matching
    if (currentTrack && (currentTrack.id === trackId || (currentTrack as any).fileId === trackId)) {
      setCurrentTrack(prev => prev ? { ...prev, ...updates, hasCustomMetadata: true } : null);
    }
    // 3. Update in queue
    setQueue(prev => prev.map(t => (t.id === trackId || (t as any).fileId === trackId) ? { ...t, ...updates, hasCustomMetadata: true } : t));
    // 4. Update in localStorage cache if exists
    try {
      const saved = localStorage.getItem('nova_cloud_channel_tracks_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const updated = parsed.map((t: Track) => (t.id === trackId || (t as any).fileId === trackId) ? { ...t, ...updates, hasCustomMetadata: true } : t);
          localStorage.setItem('nova_cloud_channel_tracks_v2', JSON.stringify(updated));
        }
      }
    } catch {}
    // 5. Send to server backend to persist across sessions
    try {
      const res = await fetch('/api/tracks/metadata/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trackId,
          title: updates.title,
          artist: updates.artist,
          album: updates.album,
          genre: updates.genre,
          year: updates.year,
          coverArt: updates.coverArt,
          lyrics: updates.lyrics,
          synthPreset: updates.synthPreset,
          isFavorite: updates.isFavorite,
        })
      });
      return res.ok;
    } catch {
      return true; // Still updated in client
    }
  };

  const deleteTrack = (trackId: string) => {
    deleteStoredTrack(trackId);
    setTracks(prev => prev.filter(t => t.id !== trackId && (t as any).fileId !== trackId));
    setQueue(prev => prev.filter(t => t.id !== trackId && (t as any).fileId !== trackId));
    if (currentTrack && (currentTrack.id === trackId || (currentTrack as any).fileId === trackId)) {
      nextTrack();
    }
    setPlaylists(prev => prev.map(p => ({
      ...p,
      trackIds: p.trackIds.filter(id => id !== trackId)
    })));
    try {
      const saved = localStorage.getItem('nova_cloud_channel_tracks_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const updated = parsed.filter((t: Track) => t.id !== trackId && (t as any).fileId !== trackId);
          localStorage.setItem('nova_cloud_channel_tracks_v2', JSON.stringify(updated));
        }
      }
    } catch {}
    try {
      fetch('/api/tracks/metadata/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackId, isHidden: true })
      }).catch(() => {});
    } catch {}
  };

  const createPlaylist = (name: string, description: string = '') => {
    const newPlaylist: Playlist = {
      id: `playlist-${Date.now()}`,
      name,
      description,
      coverArt: 'linear-gradient(135deg, #7C6EFF 0%, #EC4899 100%)',
      trackIds: [],
      isBuiltIn: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setPlaylists(prev => [...prev, newPlaylist]);
  };

  const deletePlaylist = (playlistId: string) => {
    setPlaylists(prev => prev.filter(p => p.id !== playlistId || p.isBuiltIn));
  };

  const addTrackToPlaylist = (playlistId: string, trackId: string) => {
    setPlaylists(prev => prev.map(p => {
      if (p.id === playlistId && !p.trackIds.includes(trackId)) {
        return { ...p, trackIds: [...p.trackIds, trackId], updatedAt: Date.now() };
      }
      return p;
    }));
  };

  const removeTrackFromPlaylist = (playlistId: string, trackId: string) => {
    setPlaylists(prev => prev.map(p => {
      if (p.id === playlistId) {
        return { ...p, trackIds: p.trackIds.filter(id => id !== trackId), updatedAt: Date.now() };
      }
      return p;
    }));
  };

  const reorderPlaylistTracks = (playlistId: string, startIndex: number, endIndex: number) => {
    setPlaylists(prev => prev.map(p => {
      if (p.id === playlistId) {
        const copy = Array.from(p.trackIds);
        const [removed] = copy.splice(startIndex, 1);
        copy.splice(endIndex, 0, removed);
        return { ...p, trackIds: copy, updatedAt: Date.now() };
      }
      return p;
    }));
  };

  const linkAudioFileToTrack = async (trackId: string, file: File) => {
    let targetTrack: Track | undefined = tracks.find(t => t.id === trackId);
    if (!targetTrack) {
      targetTrack = DEFAULT_TRACKS.find(t => t.id === trackId);
    }
    if (!targetTrack) return;

    const ext = file.name.split('.').pop()?.toLowerCase() || 'mp3';
    const updatedTrack: Track = {
      ...targetTrack,
      file,
      format: (ext as any) || targetTrack.format,
      bitRate: `${Math.round(file.size / 1024)} KB Master File`,
    };

    // Save audio blob into IndexedDB permanently so it works across reloads
    try {
      await saveTrackWithAudio(updatedTrack, file, updatedTrack.coverArt);
    } catch (e) {
      console.warn('Failed to save track in IndexedDB:', e);
    }

    setTracks(prev => {
      const idx = prev.findIndex(t => t.id === trackId);
      if (idx !== -1) {
        const copy = [...prev];
        copy[idx] = updatedTrack;
        return copy;
      }
      return [updatedTrack, ...prev];
    });

    setQueue(prev => prev.map(t => t.id === trackId ? updatedTrack : t));

    // Play user's real song immediately
    setCurrentTrack(updatedTrack);
    audioEngine.playTrack(updatedTrack);
    setIsPlaying(true);
  };

  // Settings
  const updateTheme = (theme: SettingsState['theme']) => {
    setSettings(prev => ({ ...prev, theme }));
  };

  const updateAccentColor = (accentColor: string) => {
    setSettings(prev => ({ ...prev, accentColor }));
  };

  const updateCrossfade = (crossfadeSecs: number) => {
    setSettings(prev => ({ ...prev, crossfadeSecs }));
  };

  const toggleGapless = () => {
    setSettings(prev => ({ ...prev, gapless: !prev.gapless }));
  };

  const updateSettings = (partial: Partial<SettingsState>) => {
    setSettings(prev => ({ ...prev, ...partial }));
  };

  const clearCache = () => {
    setTracks(DEFAULT_TRACKS);
    setPlaylists(INITIAL_PLAYLISTS);
    localStorage.removeItem('nova_tracks');
    localStorage.removeItem('nova_playlists');
    clearTracksCatalog();
    clearAllAudioStorage();
  };

  const contextValue = useMemo(() => ({
    tracks,
    playlists,
    currentTrack,
    isPlaying,
    get currentTime() {
      return currentTimeRef.current;
    },
    duration,
    volume,
    isMuted,
    shuffle,
    repeat,
    queue,
    queueIndex,
    equalizer,
    settings,
    sleepTimer,

    nowPlayingOpen,
    setNowPlayingOpen,
    equalizerOpen,
    setEqualizerOpen,
    queueOpen,
    setQueueOpen,
    lyricsOpen,
    setLyricsOpen,
    lockScreenOpen,
    setLockScreenOpen,
    notificationShadeOpen,
    setNotificationShadeOpen,
    sleepTimerOpen,
    setSleepTimerOpen,
    scannerOpen,
    setScannerOpen,
    playlistModalOpen,
    setPlaylistModalOpen,
    customizerOpen,
    setCustomizerOpen,
    carModeOpen,
    setCarModeOpen,
    iemModalOpen,
    setIEMModalOpen,
    iemSoundStage,
    updateIEMSoundStage,

    playTrack,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seek,
    setVolume,
    toggleMute,
    toggleFavorite,
    setShuffle,
    setRepeat,
    reorderQueue,
    removeFromQueue,
    clearQueue,
    addToQueue,
    playNext,

    setEQPreset,
    setEQBand,
    setEQBandMode,
    setBassBoost,
    setReverb,
    setStereoWidening,
    toggleDolbyAtmos,
    setDolbyProfile,
    setDolbyDialogueClarity,
    toggleEightDAudio,
    setEightDSpeed,
    setEightDDistance,
    setEightDMode,
    toggleEQEnabled,
    resetEQBands,
    resetAllEQ,

    startSleepTimer,
    cancelSleepTimer,

    addTracks,
    updateTrack,
    deleteTrack,
    downloadTrack,
    deleteDownloadedTrack,
    downloadedTrackIds,
    isDownloading,
    createPlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    reorderPlaylistTracks,
    linkAudioFileToTrack,

    updateTheme,
    updateAccentColor,
    updateCrossfade,
    toggleGapless,
    clearCache,
    updateSettings,

    isInstallable,
    promptInstall,
    requestNotificationPermission,
    notificationPermission,
  }), [
    tracks,
    playlists,
    currentTrack,
    isPlaying,
    duration,
    volume,
    isMuted,
    shuffle,
    repeat,
    queue,
    queueIndex,
    equalizer,
    settings,
    sleepTimer,
    nowPlayingOpen,
    equalizerOpen,
    queueOpen,
    lyricsOpen,
    lockScreenOpen,
    notificationShadeOpen,
    sleepTimerOpen,
    scannerOpen,
    playlistModalOpen,
    customizerOpen,
    carModeOpen,
    downloadedTrackIds,
    isDownloading,
    isInstallable,
    notificationPermission,
  ]);

  return (
    <PlayerContext.Provider value={contextValue}>
      <PlayerTimeContext.Provider value={currentTime}>
        {children}
      </PlayerTimeContext.Provider>
    </PlayerContext.Provider>
  );
};

export const usePlayer = () => {
  const context = useContext(PlayerContext);
  if (!context) {
    throw new Error('usePlayer must be used within a PlayerProvider');
  }
  return context;
};
