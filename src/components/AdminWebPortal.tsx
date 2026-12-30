import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Lock,
  Sparkles,
  Music,
  Edit3,
  Image as ImageIcon,
  Save,
  RefreshCw,
  Search,
  Eye,
  EyeOff,
  Star,
  Zap,
  CheckCircle2,
  AlertCircle,
  Upload,
  Volume2,
  Play,
  Pause,
  Bell,
  HardDrive,
  Shield,
  Check,
  X,
  FileText,
  Radio,
  ArrowLeft,
  Copy,
  Trash2,
  Users,
  Mail,
  Download,
  Clock,
  Sun,
  Moon,
  Settings,
  LayoutGrid,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, query, where, limit, onSnapshot } from 'firebase/firestore';
import { auth, db, ADMIN_OWNER_EMAIL } from '../lib/firebase';
import {
  signInAdminWithGoogle,
  exchangeAdminFirebaseToken,
  getAuthHeaders,
  logoutSession,
  checkCurrentSession,
} from '../services/memberAuthService';
import { AdminMembersPanel } from './AdminMembersPanel';
import { LibraryTrendChart, FormatDonutChart } from './AdminGlassCharts';
import { ProgressActionButton } from './MotionPrimitives';
import { Track } from '../types';
import warmGlassBg from '../assets/images/admin_glass_warm_1798579848552.jpg';
import darkGlassBg from '../assets/images/admin_glass_dark_1798579847050.jpg';

type GlassTheme = 'light' | 'dark';
type AdminTab = 'overview' | 'songs' | 'upload' | 'poster' | 'users' | 'telegram' | 'settings';

interface AdminStats {
  totalTracks: number;
  visibleTracks: number;
  hiddenTracks: number;
  featuredTracks: number;
  customMetadataCount: number;
  cachedFilesCount: number;
  cacheSizeBytes: number;
  cacheSizeMB: string;
  channelId: string;
  botConnected: boolean;
  telegramTokenStatus?: 'ok' | 'unauthorized' | 'unknown';
  telegramBotUsername?: string;
  lastTelegramSyncError?: string | null;
  lastTelegramScanRange?: string;
  lastRealMessageId?: number;
  isDeepScanning?: boolean;
  scanProgress?: {
    active: boolean;
    mode: 'recent' | 'full' | '';
    scanned: number;
    total: number;
    found: number;
    maxId: number;
    minId: number;
    startedAt: number;
  };
  serverUptime: number;
  membersTotalCount?: number;
  membersActiveCount?: number;
  membersBlockedCount?: number;
  emailConfigured?: boolean;
  emailSender?: string;
  lastTelegramSyncAt?: number;
  lastTelegramAddedCount?: number;
  newestTrack?: { id: string; title: string; artist: string; dateAdded: number } | null;
}

interface Announcement {
  title?: string;
  text: string;
  imageUrl?: string;
  linkUrl?: string;
  enabled: boolean;
  type: string;
  eventDate?: string;
  updatedAt: number;
}

interface AdminWebPortalProps {
  onBackToApp?: () => void;
}

const ALPHABETS = ['ALL', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];
const THEME_STORAGE_KEY = 'nova_admin_glass_theme';

function readInitialGlassTheme(): GlassTheme {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return stored === 'dark' ? 'dark' : 'light';
}

export const AdminWebPortal: React.FC<AdminWebPortalProps> = ({ onBackToApp }) => {
  // Glass Theme ('light' = Warm Light Glass, 'dark' = Dark Smoked Glass)
  const [glassTheme, setGlassTheme] = useState<GlassTheme>(readInitialGlassTheme);
  const isLight = glassTheme === 'light';

  const applyGlassTheme = (next: GlassTheme) => {
    setGlassTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
  };

  // Auth state (verified against real server session & Firebase Auth)
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [firebaseAdminReady, setFirebaseAdminReady] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);
  const [pendingRequestsCount, setPendingRequestsCount] = useState<number>(0);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const [isDownloadingZip, setIsDownloadingZip] = useState<boolean>(false);

  const showToast = (type: 'success' | 'error' | 'info', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  };

  // Active Tab
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');

  // Core Data
  const [tracks, setTracks] = useState<Track[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [announcement, setAnnouncement] = useState<Announcement>({
    title: 'Special Celebration',
    text: '',
    imageUrl: '',
    enabled: false,
    type: 'special',
    eventDate: '2026-11-04',
    updatedAt: 0,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  // Songs Filters & Sorting
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedLetter, setSelectedLetter] = useState<string>('ALL');
  const [sortOption, setSortOption] = useState<'az' | 'za' | 'artist' | 'recent'>('az');
  const [statusFilter, setStatusFilter] = useState<'all' | 'visible' | 'hidden' | 'featured'>('all');

  // Audio Preview Monitor
  const [previewTrackId, setPreviewTrackId] = useState<string | null>(null);
  const [isPlayingPreview, setIsPlayingPreview] = useState<boolean>(false);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  // Track Edit Modal
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [editTitle, setEditTitle] = useState<string>('');
  const [editArtist, setEditArtist] = useState<string>('');
  const [editAlbum, setEditAlbum] = useState<string>('');
  const [editGenre, setEditGenre] = useState<string>('');
  const [editYear, setEditYear] = useState<string>('');
  const [editCoverArt, setEditCoverArt] = useState<string>('');
  const [editIsHidden, setEditIsHidden] = useState<boolean>(false);
  const [editIsFeatured, setEditIsFeatured] = useState<boolean>(false);
  const [editLyricsText, setEditLyricsText] = useState<string>('');
  const [isUploadingCover, setIsUploadingCover] = useState<boolean>(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveMessage, setSaveMessage] = useState<string>('');

  // Song Upload Tab State
  const [uploadAudioFile, setUploadAudioFile] = useState<File | null>(null);
  const [uploadCoverFile, setUploadCoverFile] = useState<File | null>(null);
  const [uploadCoverPreview, setUploadCoverPreview] = useState<string>('');
  const [newTitle, setNewTitle] = useState<string>('');
  const [newArtist, setNewArtist] = useState<string>('');
  const [newAlbum, setNewAlbum] = useState<string>('');
  const [newGenre, setNewGenre] = useState<string>('Assamese & Bollywood');
  const [isUploadingTrack, setIsUploadingTrack] = useState<boolean>(false);
  const [uploadStatusMsg, setUploadStatusMsg] = useState<{ type: 'idle' | 'loading' | 'success' | 'error'; text: string }>({
    type: 'idle',
    text: '',
  });

  // Event Poster Tab State
  const [posterTitle, setPosterTitle] = useState<string>('Special Celebration');
  const [posterWishText, setPosterWishText] = useState<string>('');
  const [posterImageUrl, setPosterImageUrl] = useState<string>('');
  const [posterDate, setPosterDate] = useState<string>('2026-11-04');
  const [posterEnabled, setPosterEnabled] = useState<boolean>(false);
  const [isSavingPoster, setIsSavingPoster] = useState<boolean>(false);
  const [posterSaveMsg, setPosterSaveMsg] = useState<string>('');
  const [isUploadingPosterMedia, setIsUploadingPosterMedia] = useState<boolean>(false);

  // Miscellaneous
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);

  // Fetch admin data
  const loadAdminData = async () => {
    setIsLoading(true);
    try {
      const authHeaders = getAuthHeaders();
      const [tracksRes, statsRes, annRes] = await Promise.all([
        fetch('/api/telegram/tracks?admin=true', { credentials: 'include', headers: authHeaders }),
        fetch('/api/admin/stats', { credentials: 'include', headers: authHeaders }),
        fetch('/api/announcement'),
      ]);

      if (tracksRes && tracksRes.ok) {
        const data = await tracksRes.json();
        setTracks(data.tracks || []);
      }
      if (statsRes && statsRes.ok) {
        const sData = await statsRes.json();
        setStats(sData.stats || null);
      }
      if (annRes && annRes.ok) {
        const aData = await annRes.json();
        if (aData.announcement) {
          setAnnouncement(aData.announcement);
          setPosterTitle(aData.announcement.title || 'Special Celebration');
          setPosterWishText(aData.announcement.wishText || aData.announcement.text || '');
          setPosterImageUrl(aData.announcement.imageUrl || '');
          setPosterDate(aData.announcement.eventDate || '2026-11-04');
          setPosterEnabled(Boolean(aData.announcement.enabled));
        }
      }
    } catch (err) {
      console.error('Failed to load admin data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (
        fbUser &&
        fbUser.emailVerified &&
        fbUser.email?.toLowerCase() === ADMIN_OWNER_EMAIL
      ) {
        setFirebaseAdminReady(true);
        try {
          await exchangeAdminFirebaseToken();
          setIsAuthenticated(true);
        } catch {}
      } else {
        setFirebaseAdminReady(false);
      }
    });

    checkCurrentSession()
      .then((session) => {
        if (session && session.role === 'admin') {
          setIsAuthenticated(true);
        }
      })
      .catch(() => {});

    return () => unsub();
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      loadAdminData();
    }
  }, [isAuthenticated]);

  // Live Firestore pending access requests count for Overview & Members badge
  useEffect(() => {
    if (!firebaseAdminReady) {
      setPendingRequestsCount(0);
      return;
    }
    const q = query(
      collection(db, 'accessRequests'),
      where('status', '==', 'pending'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => setPendingRequestsCount(snap.size),
      () => setPendingRequestsCount(0)
    );
    return () => unsub();
  }, [firebaseAdminReady]);

  // Audio preview cleanup
  useEffect(() => {
    return () => {
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
        audioPreviewRef.current.src = '';
      }
    };
  }, []);

  const handlePlayPreview = (track: Track) => {
    if (previewTrackId === track.id && isPlayingPreview) {
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause();
        setIsPlayingPreview(false);
      }
      return;
    }

    if (!audioPreviewRef.current) {
      audioPreviewRef.current = new Audio();
    }

    const audioUrl = track.audioUrl || `/api/telegram/audio?file_id=${(track as any).fileId || track.id}`;
    audioPreviewRef.current.src = audioUrl;
    audioPreviewRef.current
      .play()
      .then(() => {
        setPreviewTrackId(track.id);
        setIsPlayingPreview(true);
      })
      .catch((e) => {
        console.warn('Audio preview playback error:', e);
      });

    audioPreviewRef.current.onended = () => {
      setIsPlayingPreview(false);
      setPreviewTrackId(null);
    };
  };

  const handleGoogleAdminLogin = async () => {
    setIsAuthenticating(true);
    setAuthError(null);
    try {
      await signInAdminWithGoogle();
      setFirebaseAdminReady(true);
      setIsAuthenticated(true);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Google sign-in failed. Please use the owner account.'
      );
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleLockSession = async () => {
    localStorage.removeItem('nova_admin_auth');
    sessionStorage.removeItem('nova_studio_auth');
    await logoutSession();
    setFirebaseAdminReady(false);
    setIsAuthenticated(false);
  };

  const pollScanStatusUntilDone = async () => {
    for (let i = 0; i < 180; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      try {
        const sRes = await fetch('/api/telegram/sync-status', {
          credentials: 'include',
          headers: getAuthHeaders(),
        });
        if (!sRes.ok) break;
        const sData = await sRes.json().catch(() => null);
        if (!sData) break;
        setStats((prev) =>
          prev
            ? {
                ...prev,
                isDeepScanning: Boolean(sData.isDeepScanning),
                scanProgress: sData.scanProgress,
                telegramTokenStatus: sData.telegramTokenStatus,
                telegramBotUsername: sData.telegramBotUsername,
                lastTelegramSyncError: sData.lastTelegramSyncError,
                lastTelegramScanRange: sData.lastTelegramScanRange,
                lastTelegramSyncAt: sData.lastTelegramSyncAt,
                lastTelegramAddedCount: sData.lastTelegramAddedCount,
                lastRealMessageId: sData.lastRealMessageId,
                totalTracks: sData.totalTracks ?? prev.totalTracks,
              }
            : prev
        );
        if (!sData.isDeepScanning) {
          await loadAdminData();
          if (sData.lastTelegramSyncError) {
            showToast('error', `Vault scan stopped: ${sData.lastTelegramSyncError}`);
          } else {
            showToast(
              'success',
              `Full scan done: +${sData.lastTelegramAddedCount ?? 0} new song(s). Total: ${sData.totalTracks ?? tracks.length}.`
            );
          }
          return;
        }
      } catch {
        break;
      }
    }
  };

  const handleSyncTelegram = async (mode: 'recent' | 'full' = 'recent') => {
    setIsSyncing(true);
    try {
      const endpoint = mode === 'full' ? '/api/telegram/sync-vault?mode=full' : '/api/telegram/sync';
      const res = await fetch(endpoint, {
        method: mode === 'full' ? 'GET' : 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('error', data?.error || 'Sync failed. Please sign in again.');
        await loadAdminData();
        return;
      }
      if (mode === 'full') {
        if (!data?.success) {
          showToast('error', data?.error || 'Could not start full vault scan.');
          await loadAdminData();
        } else {
          showToast('info', data?.alreadyRunning ? 'Full scan is already running — tracking progress...' : 'Full Telegram vault scan started — tracking progress...');
          pollScanStatusUntilDone().catch(() => {});
        }
      } else {
        await loadAdminData();
        if (data?.syncInProgress) {
          showToast('info', 'A vault scan is already running. Please wait for it to finish.');
        } else if (!data?.success || data?.error || data?.lastTelegramSyncError) {
          showToast('error', data?.error || data?.lastTelegramSyncError || 'Telegram sync reported an error.');
        } else {
          const added = Number(data?.addedCount ?? 0);
          const rangeNote = data?.lastTelegramScanRange ? ` (${data.lastTelegramScanRange})` : '';
          showToast('success', `Quick Scan done: +${added} new song(s)${rangeNote}. Total: ${data?.count ?? tracks.length}.`);
        }
      }
    } catch (e) {
      console.error('Telegram sync error:', e);
      showToast('error', 'Network error while syncing Telegram.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDownloadSourceZip = async () => {
    setIsDownloadingZip(true);
    try {
      const res = await fetch('/download/source', {
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        showToast('error', 'Could not download source ZIP. Make sure you are signed in as owner.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nova-player-source.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('success', 'Source ZIP downloaded.');
    } catch {
      showToast('error', 'Network error downloading source ZIP.');
    } finally {
      setIsDownloadingZip(false);
    }
  };

  const handleOpenEditModal = (track: Track) => {
    setEditingTrack(track);
    setEditTitle(track.title);
    setEditArtist(track.artist);
    setEditAlbum(track.album || '');
    setEditGenre(track.genre || 'Indie');
    setEditYear(track.year ? String(track.year) : '2026');
    setEditCoverArt(track.coverArt || '');
    setEditIsHidden(Boolean(track.isHidden));
    setEditIsFeatured(Boolean(track.isFeatured));

    if (track.lyrics && track.lyrics.length > 0) {
      const formatted = track.lyrics
        .map((l) => {
          const m = Math.floor(l.time / 60);
          const s = Math.floor(l.time % 60);
          const ms = Math.floor((l.time % 1) * 100);
          return `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(2, '0')}] ${l.text}`;
        })
        .join('\n');
      setEditLyricsText(formatted);
    } else {
      setEditLyricsText('');
    }

    setSaveStatus('idle');
    setSaveMessage('');
  };

  const handleImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingCover(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch('/api/admin/upload-image', {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            dataUrl: reader.result as string,
            filename: file.name,
          }),
        });
        const data = await res.json();
        if (res.ok && data.url) {
          setEditCoverArt(data.url);
          showToast('success', 'Cover image uploaded.');
        } else {
          showToast('error', 'Failed to upload cover: ' + (data.error || 'Unknown error'));
        }
      } catch {
        showToast('error', 'Image upload failed.');
      } finally {
        setIsUploadingCover(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveTrack = async () => {
    if (!editingTrack) return;
    setSaveStatus('saving');
    setSaveMessage('Saving changes...');

    let parsedLyrics: Array<{ time: number; text: string }> | undefined = undefined;
    if (editLyricsText.trim()) {
      const lines = editLyricsText.split('\n');
      const result: Array<{ time: number; text: string }> = [];
      for (const line of lines) {
        const match = line.match(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)/);
        if (match) {
          const mins = parseInt(match[1], 10);
          const secs = parseInt(match[2], 10);
          const millis = match[3] ? parseInt(match[3].padEnd(3, '0').slice(0, 3), 10) : 0;
          result.push({
            time: mins * 60 + secs + millis / 1000,
            text: match[4] || '',
          });
        } else if (line.trim()) {
          result.push({ time: result.length * 4, text: line.trim() });
        }
      }
      if (result.length > 0) parsedLyrics = result;
    }

    try {
      const res = await fetch('/api/tracks/metadata/update', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          trackId: editingTrack.id,
          title: editTitle.trim(),
          artist: editArtist.trim(),
          album: editAlbum.trim(),
          genre: editGenre.trim(),
          year: parseInt(editYear, 10) || 2026,
          coverArt: editCoverArt.trim(),
          isHidden: editIsHidden,
          isFeatured: editIsFeatured,
          lyrics: parsedLyrics,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setSaveStatus('saved');
        setSaveMessage('Track updated successfully!');
        setTracks((prev) => prev.map((t) => (t.id === editingTrack.id ? { ...t, ...data.track } : t)));
        setTimeout(() => {
          setEditingTrack(null);
          loadAdminData();
        }, 900);
      } else {
        setSaveStatus('error');
        setSaveMessage(data.error || 'Failed to update track');
      }
    } catch {
      setSaveStatus('error');
      setSaveMessage('Network error saving track');
    }
  };

  const handleDeleteTrack = (trackId: string, trackTitle: string) => {
    setConfirmDialog({
      title: 'Delete song?',
      message: `Remove "${trackTitle}" from NOVA library? This cannot be undone.`,
      confirmLabel: 'Delete song',
      danger: true,
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          const res = await fetch(`/api/tracks/${trackId}`, {
            method: 'DELETE',
            credentials: 'include',
            headers: getAuthHeaders(),
          });
          if (res.ok) {
            setTracks((prev) => prev.filter((t) => t.id !== trackId));
            if (previewTrackId === trackId && audioPreviewRef.current) {
              audioPreviewRef.current.pause();
              setIsPlayingPreview(false);
              setPreviewTrackId(null);
            }
            showToast('success', `Deleted "${trackTitle}".`);
          } else {
            showToast('error', 'Could not delete track. Please try again.');
          }
        } catch {
          showToast('error', 'Network error while deleting track.');
        }
      },
    });
  };

  const readFileAsDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const handleAudioUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadAudioFile) {
      showToast('error', 'Please select an audio file (MP3, M4A, FLAC, WAV).');
      return;
    }

    setIsUploadingTrack(true);
    setUploadStatusMsg({ type: 'loading', text: 'Reading audio file and encoding for station...' });

    try {
      const audioBase64 = await readFileAsDataUrl(uploadAudioFile);
      let coverBase64 = '';
      if (uploadCoverFile) {
        coverBase64 = await readFileAsDataUrl(uploadCoverFile);
      }

      setUploadStatusMsg({ type: 'loading', text: 'Uploading to NOVA station and indexing in library...' });

      const res = await fetch('/api/admin/upload-audio', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          dataUrl: audioBase64,
          filename: uploadAudioFile.name,
          title: newTitle.trim() || uploadAudioFile.name.replace(/\.[^/.]+$/, ''),
          artist: newArtist.trim() || 'NOVA Artist',
          album: newAlbum.trim() || 'Cloud Master',
          genre: newGenre.trim() || 'Assamese & Bollywood',
          coverArt: coverBase64 || uploadCoverPreview || undefined,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success && data.track) {
        setUploadStatusMsg({ type: 'success', text: `Success! "${data.track.title}" is now uploaded and LIVE in the app.` });
        setUploadAudioFile(null);
        setUploadCoverFile(null);
        setUploadCoverPreview('');
        setNewTitle('');
        setNewArtist('');
        setNewAlbum('');

        try {
          const savedTracksRaw = localStorage.getItem('nova_tracks');
          const currentTracksList: Track[] = savedTracksRaw ? JSON.parse(savedTracksRaw) : [];
          if (!currentTracksList.some((t) => t.id === data.track.id)) {
            localStorage.setItem('nova_tracks', JSON.stringify([data.track, ...currentTracksList]));
          }
        } catch {}

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('nova-cloud-tracks-updated', { detail: [data.track] }));
        }

        await loadAdminData();
      } else {
        setUploadStatusMsg({ type: 'error', text: data.error || 'Upload failed. Check format or size.' });
      }
    } catch (err: any) {
      setUploadStatusMsg({ type: 'error', text: 'Network failure during upload: ' + (err?.message || 'Check connection') });
    } finally {
      setIsUploadingTrack(false);
    }
  };

  const handleSavePoster = async () => {
    setIsSavingPoster(true);
    setPosterSaveMsg('Saving poster state...');

    try {
      const res = await fetch('/api/admin/announcement', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          enabled: posterEnabled,
          title: posterTitle.trim(),
          text: posterWishText.trim(),
          wishText: posterWishText.trim(),
          imageUrl: posterImageUrl.trim(),
          eventDate: posterDate.trim(),
          type: 'special',
        }),
      });

      if (res.ok) {
        const msg = posterEnabled ? 'Live: Event Poster is ON and visible in app.' : 'Event Poster is turned OFF.';
        setPosterSaveMsg(msg);
        showToast('success', msg);
        setAnnouncement((prev) => ({
          ...prev,
          enabled: posterEnabled,
          title: posterTitle.trim(),
          text: posterWishText.trim(),
          imageUrl: posterImageUrl.trim(),
          eventDate: posterDate.trim(),
          updatedAt: Date.now(),
        }));
        setTimeout(() => setPosterSaveMsg(''), 3000);
      } else {
        const errData = await res.json().catch(() => ({}));
        const msg = errData?.error || 'Failed to update event poster.';
        setPosterSaveMsg(msg);
        showToast('error', msg);
      }
    } catch {
      setPosterSaveMsg('Network error updating poster.');
      showToast('error', 'Network error updating poster.');
    } finally {
      setIsSavingPoster(false);
    }
  };

  const handleUploadPosterMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingPosterMedia(true);
    const formData = new FormData();
    formData.append('media', file);

    fetch('/api/admin/upload-media', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: formData,
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.url) {
          setPosterImageUrl(data.url);
          showToast('success', 'Poster media uploaded.');
        } else {
          showToast('error', data.error || 'Image upload failed.');
        }
      })
      .catch(() => showToast('error', 'Image upload failed.'))
      .finally(() => setIsUploadingPosterMedia(false));
  };

  const filteredTracks = useMemo(() => {
    return tracks
      .filter((t) => {
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchesTitle = t.title.toLowerCase().includes(q);
          const matchesArtist = t.artist.toLowerCase().includes(q);
          const matchesAlbum = t.album.toLowerCase().includes(q);
          const matchesGenre = (t.genre || '').toLowerCase().includes(q);
          if (!matchesTitle && !matchesArtist && !matchesAlbum && !matchesGenre) return false;
        }
        if (selectedLetter !== 'ALL') {
          const firstChar = t.title.trim().charAt(0).toUpperCase();
          if (firstChar !== selectedLetter) return false;
        }
        if (statusFilter === 'visible' && t.isHidden) return false;
        if (statusFilter === 'hidden' && !t.isHidden) return false;
        if (statusFilter === 'featured' && !t.isFeatured) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortOption === 'az') return a.title.localeCompare(b.title);
        if (sortOption === 'za') return b.title.localeCompare(a.title);
        if (sortOption === 'artist') return a.artist.localeCompare(b.artist);
        return (b.dateAdded || 0) - (a.dateAdded || 0);
      });
  }, [tracks, searchQuery, selectedLetter, statusFilter, sortOption]);

  const handleCopyAdminUrl = () => {
    const url = typeof window !== 'undefined' ? `${window.location.origin}/admin` : '';
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedUrl(true);
    showToast('success', 'Admin link copied to clipboard.');
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  // Design Token Maps for Warm Light Glass & Dark Smoked Glass
  const activeBg = isLight ? warmGlassBg : darkGlassBg;
  const shellCls = isLight
    ? 'bg-white/46 border border-white/75 shadow-[0_24px_60px_rgba(31,38,135,0.12)] backdrop-blur-2xl'
    : 'bg-white/[0.06] border border-white/[0.14] shadow-[0_24px_64px_rgba(0,0,0,0.48)] backdrop-blur-2xl';
  const cardCls = isLight
    ? 'bg-white/58 border border-white/75 shadow-[0_12px_32px_rgba(31,38,135,0.06)] backdrop-blur-xl'
    : 'bg-white/[0.06] border border-white/[0.12] shadow-[0_16px_40px_rgba(0,0,0,0.34)] backdrop-blur-xl';
  const subRowCls = isLight
    ? 'bg-white/48 border border-slate-900/[0.07]'
    : 'bg-white/[0.04] border border-white/[0.09]';
  const modalCls = isLight
    ? 'bg-white/92 border border-white/80 text-slate-900 shadow-[0_24px_60px_rgba(15,23,42,0.2)] backdrop-blur-2xl'
    : 'bg-[#0F1420]/95 border border-white/15 text-white shadow-[0_24px_64px_rgba(0,0,0,0.62)] backdrop-blur-2xl';
  const inputCls = isLight
    ? 'bg-white/72 border border-slate-900/12 text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-blue-600'
    : 'bg-white/[0.06] border border-white/14 text-white placeholder:text-white/40 focus:outline-none focus:border-blue-400';
  const ghostBtnCls = isLight
    ? 'bg-white/62 hover:bg-white/88 border border-slate-900/10 text-slate-800'
    : 'bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-white/85';
  const primaryBtnCls = isLight
    ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-[0_6px_16px_rgba(37,99,235,0.28)]'
    : 'bg-blue-500 hover:bg-blue-400 text-white shadow-[0_6px_18px_rgba(59,130,246,0.3)]';
  const headingText = isLight ? 'text-slate-900' : 'text-white';
  const mutedText = isLight ? 'text-slate-600' : 'text-white/55';
  const subtleText = isLight ? 'text-slate-500' : 'text-white/42';

  const navItems: Array<{
    id: AdminTab;
    label: string;
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Overview', shortLabel: 'Home', icon: LayoutGrid },
    { id: 'songs', label: 'Songs (A–Z)', shortLabel: 'Songs', icon: Music },
    { id: 'upload', label: 'Upload Song', shortLabel: 'Upload', icon: Upload },
    { id: 'poster', label: 'Event Poster', shortLabel: 'Poster', icon: Bell },
    { id: 'users', label: 'Members', shortLabel: 'Members', icon: Users, badge: pendingRequestsCount },
    { id: 'telegram', label: 'Telegram CDN', shortLabel: 'CDN', icon: Radio },
    { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
  ];

  // Shared Fixed Ambient Backdrop Layer
  const AmbientBackdrop = () => (
    <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
      <img
        src={activeBg}
        alt=""
        aria-hidden="true"
        className="w-full h-full object-cover scale-[1.04] transition-opacity duration-500"
      />
      <div
        className={`absolute inset-0 transition-colors duration-300 ${
          isLight ? 'bg-[#F5EFE6]/25' : 'bg-[#050811]/55'
        }`}
      />
    </div>
  );

  // 1. Frosted Glass Login Screen
  if (!isAuthenticated) {
    return (
      <div
        className={`h-[100dvh] w-full relative overflow-y-auto overflow-x-hidden flex flex-col items-center p-4 py-8 select-none ${
          isLight ? 'text-slate-900' : 'text-white'
        }`}
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        <AmbientBackdrop />

        {/* Quick theme toggle top-right */}
        <div className="relative z-10 w-full max-w-md flex justify-end mb-4">
          <button
            type="button"
            onClick={() => applyGlassTheme(isLight ? 'dark' : 'light')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-xl transition-colors whitespace-nowrap ${ghostBtnCls}`}
            aria-label="Toggle glass theme"
          >
            {isLight ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span>{isLight ? 'Dark Glass' : 'Light Glass'}</span>
          </button>
        </div>

        <div className={`w-full max-w-md my-auto rounded-[28px] p-7 sm:p-8 relative z-10 ${shellCls}`}>
          <div className="text-center space-y-3">
            <div className={`w-14 h-14 rounded-2xl mx-auto flex items-center justify-center ${primaryBtnCls}`}>
              <Shield className="w-7 h-7" />
            </div>

            <div className={`text-[11px] font-semibold uppercase tracking-[0.16em] ${subtleText}`}>
              NOVA Control Center
            </div>

            <h1 className={`text-2xl font-bold tracking-tight ${headingText}`}>
              Owner Sign In
            </h1>
            <p className={`text-xs ${mutedText}`}>
              Owner & Lead Engineer · Sourav Phukan
            </p>
          </div>

          {authError && (
            <div
              className={`mt-5 p-3 rounded-2xl border text-xs font-medium flex items-center gap-2 ${
                isLight
                  ? 'bg-rose-500/12 border-rose-600/25 text-rose-900'
                  : 'bg-rose-500/15 border-rose-400/30 text-rose-200'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          <div className="mt-6 space-y-4">
            <button
              onClick={handleGoogleAdminLogin}
              disabled={isAuthenticating}
              className={`w-full min-h-[46px] px-4 rounded-2xl transition-all flex items-center justify-center gap-2.5 text-sm font-semibold active:scale-[0.98] disabled:opacity-60 ${primaryBtnCls}`}
            >
              <Shield className="w-4 h-4" />
              <span>{isAuthenticating ? 'Verifying...' : 'Sign in with Google'}</span>
            </button>

            <p className={`text-[11px] text-center leading-relaxed ${subtleText}`}>
              Authorized account:{' '}
              <span className={`font-mono ${isLight ? 'text-slate-800' : 'text-white/80'}`}>
                {ADMIN_OWNER_EMAIL}
              </span>
            </p>
          </div>

          {onBackToApp && (
            <button
              onClick={onBackToApp}
              className={`mt-6 w-full py-2 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${mutedText} hover:${headingText}`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Music Player</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // 2. Authenticated Glassy Dashboard V2 Shell
  return (
    <div
      className={`h-[100dvh] w-full relative overflow-y-auto overflow-x-hidden font-sans select-none ${
        isLight ? 'text-slate-900' : 'text-white'
      }`}
      style={{ WebkitOverflowScrolling: 'touch' }}
    >
      <AmbientBackdrop />

      <div className="relative z-10 max-w-[1440px] mx-auto px-3 sm:px-6 pt-3 sm:pt-5 pb-24 lg:pb-8 flex gap-4 min-h-full items-start">
        {/* DESKTOP FLOATING LEFT ICON RAIL */}
        <aside
          aria-label="Admin Navigation"
          className={`hidden lg:flex flex-col items-center justify-between py-4 px-2 rounded-[28px] sticky top-5 min-h-[calc(100dvh-2.5rem)] w-[66px] shrink-0 ${shellCls}`}
        >
          <div className="flex flex-col items-center gap-2">
            {/* Brand glyph */}
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              title="NOVA Admin Overview"
              className={`w-11 h-11 rounded-2xl flex items-center justify-center mb-3 transition-transform hover:scale-[1.04] ${primaryBtnCls}`}
            >
              <Music className="w-5 h-5" />
            </button>

            {navItems.slice(0, 6).map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition-all ${
                    isActive
                      ? isLight
                        ? 'bg-slate-900 text-white shadow-md'
                        : 'bg-white text-slate-950 shadow-md'
                      : isLight
                      ? 'text-slate-600 hover:text-slate-900 hover:bg-white/65'
                      : 'text-white/60 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px]" />
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold flex items-center justify-center tabular-nums shadow">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              title="Settings & Appearance"
              aria-label="Settings"
              className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-all ${
                activeTab === 'settings'
                  ? isLight
                    ? 'bg-slate-900 text-white shadow-md'
                    : 'bg-white text-slate-950 shadow-md'
                  : isLight
                  ? 'text-slate-600 hover:text-slate-900 hover:bg-white/65'
                  : 'text-white/60 hover:text-white hover:bg-white/10'
              }`}
            >
              <Settings className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={handleLockSession}
              title="Lock Admin Session"
              aria-label="Lock"
              className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-colors ${
                isLight
                  ? 'text-rose-600 hover:bg-rose-500/15'
                  : 'text-rose-300 hover:bg-rose-500/20'
              }`}
            >
              <Lock className="w-[18px] h-[18px]" />
            </button>
          </div>
        </aside>

        {/* MAIN COLUMN */}
        <div className="flex-1 min-w-0 space-y-4">
          {/* FLOATING TOP BAR (Single compact row) */}
          <header
            className={`sticky top-3 z-30 rounded-full px-3 sm:px-4 py-2 flex items-center justify-between gap-2 sm:gap-3 ${shellCls}`}
          >
            {/* Left: Greeting pill */}
            <div className="flex items-center gap-2.5 min-w-0 shrink-0">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                  isLight ? 'bg-slate-900 text-white' : 'bg-white text-slate-950'
                }`}
              >
                S
              </div>
              <div className="min-w-0">
                <div className={`text-xs sm:text-sm font-semibold whitespace-nowrap truncate ${headingText}`}>
                  Welcome, Sourav
                </div>
              </div>
            </div>

            {/* Center: Global Search (desktop/tablet) */}
            <div className="hidden md:flex relative flex-1 max-w-md mx-2">
              <Search
                className={`w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${subtleText}`}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (activeTab !== 'songs' && e.target.value.trim().length > 0) {
                    setActiveTab('songs');
                  }
                }}
                placeholder="Search songs, singers, albums..."
                className={`w-full h-9 pl-9 pr-4 rounded-full text-xs transition-colors ${inputCls}`}
              />
            </div>

            {/* Right: Theme Switcher + Player App + Lock */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => applyGlassTheme(isLight ? 'dark' : 'light')}
                title={isLight ? 'Switch to Dark Smoked Glass' : 'Switch to Warm Light Glass'}
                aria-label="Toggle glass theme"
                className={`h-8 px-2.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${ghostBtnCls}`}
              >
                {isLight ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{isLight ? 'Dark' : 'Light'}</span>
              </button>

              {onBackToApp && (
                <button
                  type="button"
                  onClick={onBackToApp}
                  className={`hidden sm:inline-flex h-8 px-3 rounded-full text-xs font-semibold items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${ghostBtnCls}`}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Player</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleLockSession}
                title="Lock Admin Session"
                className={`lg:hidden h-8 w-8 rounded-full inline-flex items-center justify-center transition-colors shrink-0 ${
                  isLight
                    ? 'bg-rose-500/12 text-rose-700 hover:bg-rose-500/20'
                    : 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                }`}
                aria-label="Lock"
              >
                <Lock className="w-3.5 h-3.5" />
              </button>
            </div>
          </header>

          {/* AUDIO PREVIEW MONITOR BAR */}
          {previewTrackId && (
            <div className={`rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 ${cardCls}`}>
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${primaryBtnCls}`}>
                  <Volume2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className={`text-xs font-semibold truncate ${headingText}`}>
                    Previewing: {tracks.find((t) => t.id === previewTrackId)?.title || 'Audio Stream'}
                  </div>
                  <div className={`text-[11px] truncate ${subtleText}`}>
                    {tracks.find((t) => t.id === previewTrackId)?.artist || 'Studio Monitor'} · 48kHz Bus
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (audioPreviewRef.current) {
                      if (isPlayingPreview) {
                        audioPreviewRef.current.pause();
                        setIsPlayingPreview(false);
                      } else {
                        audioPreviewRef.current.play();
                        setIsPlayingPreview(true);
                      }
                    }
                  }}
                  className={`h-8 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap ${primaryBtnCls}`}
                >
                  {isPlayingPreview ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isPlayingPreview ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (audioPreviewRef.current) {
                      audioPreviewRef.current.pause();
                      audioPreviewRef.current.src = '';
                    }
                    setPreviewTrackId(null);
                    setIsPlayingPreview(false);
                  }}
                  className={`w-8 h-8 rounded-xl inline-flex items-center justify-center transition-colors ${ghostBtnCls}`}
                  aria-label="Close preview"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* MAIN FLOATING GLASS CONTENT STAGE */}
          <main className={`rounded-[28px] p-4 sm:p-6 lg:p-7 space-y-6 ${shellCls}`}>
            {/* ================= TAB: OVERVIEW ================= */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                {/* Page Title Row */}
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h1 className={`text-2xl font-bold tracking-tight ${headingText}`}>
                      Overview
                    </h1>
                    <p className={`text-xs mt-1 ${mutedText}`}>
                      Catalog growth · private members · Telegram vault sync
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleSyncTelegram('recent')}
                      disabled={isSyncing}
                      className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-60 ${ghostBtnCls}`}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                      <span>{isSyncing ? 'Syncing...' : 'Sync Telegram'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('upload')}
                      className={`min-h-[38px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${primaryBtnCls}`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Song</span>
                    </button>
                  </div>
                </div>

                {/* Pending Requests Alert Banner */}
                {pendingRequestsCount > 0 && (
                  <div
                    className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isLight
                        ? 'bg-amber-500/14 border-amber-600/30 text-amber-950'
                        : 'bg-amber-500/12 border-amber-400/30 text-amber-100'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          isLight ? 'bg-amber-500/25 text-amber-900' : 'bg-amber-400/20 text-amber-300'
                        }`}
                      >
                        <Users className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold tabular-nums">
                          {pendingRequestsCount} pending access {pendingRequestsCount === 1 ? 'request' : 'requests'}
                        </div>
                        <div className={`text-xs ${isLight ? 'text-amber-900/75' : 'text-amber-100/70'}`}>
                          Review and approve to email their 1-device access code automatically.
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('users')}
                      className="min-h-[38px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors shrink-0 whitespace-nowrap"
                    >
                      Review Requests
                    </button>
                  </div>
                )}

                {/* 4 Glass KPI Cards */}
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
                  <button
                    type="button"
                    onClick={() => setActiveTab('users')}
                    className={`p-5 rounded-3xl text-left transition-all hover:scale-[1.01] ${cardCls}`}
                  >
                    <div className={`flex items-center justify-between text-xs font-medium mb-3 ${mutedText}`}>
                      <span>Pending Requests</span>
                      <AlertCircle
                        className={`w-4 h-4 ${
                          pendingRequestsCount > 0
                            ? isLight ? 'text-amber-600' : 'text-amber-400'
                            : subtleText
                        }`}
                      />
                    </div>
                    <div
                      className={`text-3xl font-bold tabular-nums leading-none ${
                        pendingRequestsCount > 0
                          ? isLight ? 'text-amber-700' : 'text-amber-300'
                          : headingText
                      }`}
                    >
                      {pendingRequestsCount}
                    </div>
                    <div className={`text-[11px] mt-2 ${subtleText}`}>
                      {pendingRequestsCount > 0 ? 'Waiting for approval' : 'All caught up'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('users')}
                    className={`p-5 rounded-3xl text-left transition-all hover:scale-[1.01] ${cardCls}`}
                  >
                    <div className={`flex items-center justify-between text-xs font-medium mb-3 ${mutedText}`}>
                      <span>Private Members</span>
                      <Users className={`w-4 h-4 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                    </div>
                    <div className={`text-3xl font-bold tabular-nums leading-none ${headingText}`}>
                      {stats?.membersActiveCount ?? 0}
                    </div>
                    <div className={`text-[11px] mt-2 tabular-nums ${subtleText}`}>
                      <span className={isLight ? 'text-emerald-700 font-semibold' : 'text-emerald-400 font-semibold'}>
                        {stats?.membersActiveCount ?? 0} active
                      </span>
                      {' · '}
                      <span>{stats?.membersBlockedCount ?? 0} blocked</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('songs')}
                    className={`p-5 rounded-3xl text-left transition-all hover:scale-[1.01] ${cardCls}`}
                  >
                    <div className={`flex items-center justify-between text-xs font-medium mb-3 ${mutedText}`}>
                      <span>Catalog Tracks</span>
                      <Music className={`w-4 h-4 ${isLight ? 'text-indigo-600' : 'text-indigo-400'}`} />
                    </div>
                    <div className={`text-3xl font-bold tabular-nums leading-none ${headingText}`}>
                      {stats?.totalTracks ?? tracks.length}
                    </div>
                    <div className={`text-[11px] mt-2 tabular-nums ${subtleText}`}>
                      <span className={isLight ? 'text-blue-700 font-semibold' : 'text-blue-300 font-semibold'}>
                        {stats?.visibleTracks ?? tracks.length} visible
                      </span>
                      {' · '}
                      <span>{stats?.hiddenTracks ?? 0} hidden</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('telegram')}
                    className={`p-5 rounded-3xl text-left transition-all hover:scale-[1.01] ${cardCls}`}
                  >
                    <div className={`flex items-center justify-between text-xs font-medium mb-3 ${mutedText}`}>
                      <span>Audio Cache</span>
                      <HardDrive className={`w-4 h-4 ${isLight ? 'text-teal-600' : 'text-teal-400'}`} />
                    </div>
                    <div className={`text-3xl font-bold tabular-nums leading-none ${headingText}`}>
                      {stats?.cachedFilesCount ?? 0}
                    </div>
                    <div className={`text-[11px] mt-2 tabular-nums ${subtleText}`}>
                      {stats?.cacheSizeMB || '0'} MB stored locally
                    </div>
                  </button>
                </div>

                {/* 2-Column Real Data Charts Row */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-7">
                    <LibraryTrendChart tracks={tracks} isLight={isLight} />
                  </div>
                  <div className="lg:col-span-5">
                    <FormatDonutChart tracks={tracks} isLight={isLight} />
                  </div>
                </div>

                {/* Bottom Operational Row */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className={`p-5 rounded-3xl space-y-3 ${cardCls}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className={`text-xs font-semibold flex items-center gap-2 ${headingText}`}>
                        <Radio className={`w-4 h-4 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                        <span>Latest Telegram Track</span>
                      </div>
                      <span
                        className={`text-[11px] font-semibold ${
                          stats?.botConnected
                            ? isLight ? 'text-emerald-700' : 'text-emerald-400'
                            : isLight ? 'text-rose-700' : 'text-rose-400'
                        }`}
                      >
                        {stats?.botConnected ? 'Bot Connected' : 'Bot Offline'}
                      </span>
                    </div>

                    <div>
                      <div className={`text-base font-bold truncate ${headingText}`}>
                        {stats?.newestTrack?.title || 'No recent track'}
                      </div>
                      <div className={`text-xs truncate ${mutedText}`}>
                        {stats?.newestTrack?.artist || 'Upload to your Telegram channel to sync'}
                      </div>
                    </div>

                    <div
                      className={`flex items-center justify-between gap-2 text-[11px] pt-2.5 border-t ${
                        isLight ? 'border-slate-900/[0.08] text-slate-600' : 'border-white/[0.08] text-white/50'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3 h-3" />
                        Last sync: {stats?.lastTelegramSyncAt ? new Date(stats.lastTelegramSyncAt).toLocaleTimeString() : 'Waiting'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSyncTelegram('recent')}
                        disabled={isSyncing}
                        className={`font-semibold inline-flex items-center gap-1 whitespace-nowrap ${
                          isLight ? 'text-blue-700 hover:text-blue-800' : 'text-blue-300 hover:text-blue-200'
                        }`}
                      >
                        <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
                      </button>
                    </div>
                  </div>

                  <div className={`p-5 rounded-3xl space-y-3 ${cardCls}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className={`text-xs font-semibold flex items-center gap-2 ${headingText}`}>
                        <Mail className={`w-4 h-4 ${isLight ? 'text-indigo-600' : 'text-indigo-400'}`} />
                        <span>Email & Event Banner</span>
                      </div>
                      <span
                        className={`text-[11px] font-semibold ${
                          posterEnabled
                            ? isLight ? 'text-emerald-700' : 'text-emerald-400'
                            : subtleText
                        }`}
                      >
                        Poster {posterEnabled ? 'LIVE' : 'OFF'}
                      </span>
                    </div>

                    <div>
                      <div className={`text-base font-bold truncate ${headingText}`}>
                        {stats?.emailConfigured ? 'Auto-Email Ready' : 'Gmail SMTP Not Set'}
                      </div>
                      <div className={`text-xs truncate ${mutedText}`}>
                        {stats?.emailSender || 'Add GMAIL_USER secret for automatic emails'}
                      </div>
                    </div>

                    <div
                      className={`flex items-center justify-between gap-2 text-[11px] pt-2.5 border-t ${
                        isLight ? 'border-slate-900/[0.08] text-slate-600' : 'border-white/[0.08] text-white/50'
                      }`}
                    >
                      <span className="truncate">{announcement.title || posterTitle || 'No active event banner'}</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('poster')}
                        className={`font-semibold shrink-0 whitespace-nowrap ${
                          isLight ? 'text-blue-700 hover:text-blue-800' : 'text-blue-300 hover:text-blue-200'
                        }`}
                      >
                        Manage Poster
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ================= TAB: SONGS (A–Z) ================= */}
            {activeTab === 'songs' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <h2 className={`text-xl font-bold tracking-tight ${headingText}`}>Songs Library</h2>
                    <p className={`text-xs mt-0.5 tabular-nums ${mutedText}`}>
                      {filteredTracks.length} of {tracks.length} tracks shown
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('upload')}
                    className={`min-h-[38px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto ${primaryBtnCls}`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Song</span>
                  </button>
                </div>

                {/* Alphabet Filter Bar */}
                <div className={`p-1.5 rounded-2xl flex items-center gap-1 overflow-x-auto no-scrollbar ${cardCls}`}>
                  {ALPHABETS.map((letter) => (
                    <button
                      key={letter}
                      type="button"
                      onClick={() => setSelectedLetter(letter)}
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 ${
                        selectedLetter === letter
                          ? isLight
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-950'
                          : isLight
                          ? 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                          : 'text-white/55 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      {letter}
                    </button>
                  ))}
                </div>

                {/* Search / Filter / Sort Bar */}
                <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
                  <div className="relative flex-1">
                    <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${subtleText}`} />
                    <input
                      type="text"
                      placeholder="Search song title, singer, album..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className={`w-full min-h-[40px] pl-10 pr-4 rounded-xl text-xs ${inputCls}`}
                    />
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'visible', label: 'Active' },
                      { id: 'hidden', label: 'Hidden' },
                      { id: 'featured', label: 'Featured' },
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setStatusFilter(st.id as any)}
                        className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          statusFilter === st.id ? primaryBtnCls : ghostBtnCls
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <select
                    value={sortOption}
                    onChange={(e) => setSortOption(e.target.value as any)}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${inputCls}`}
                  >
                    <option value="az" className="text-slate-900">Sort: A to Z</option>
                    <option value="za" className="text-slate-900">Sort: Z to A</option>
                    <option value="artist" className="text-slate-900">Sort: By Singer</option>
                    <option value="recent" className="text-slate-900">Sort: Recently Added</option>
                  </select>
                </div>

                {/* Song List */}
                {isLoading ? (
                  <div className={`py-20 text-center space-y-2 rounded-3xl ${cardCls}`}>
                    <RefreshCw className={`w-6 h-6 animate-spin mx-auto ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                    <p className={`text-xs ${mutedText}`}>Loading songs from station repository...</p>
                  </div>
                ) : filteredTracks.length === 0 ? (
                  <div className={`py-16 text-center space-y-2 rounded-3xl ${cardCls}`}>
                    <Music className={`w-8 h-8 mx-auto ${subtleText}`} />
                    <p className={`text-sm font-semibold ${headingText}`}>No songs found</p>
                    <p className={`text-xs ${mutedText}`}>Try picking ALL in the alphabet filter or clearing your search.</p>
                  </div>
                ) : (
                  <div className={`rounded-3xl overflow-hidden divide-y ${cardCls} ${isLight ? 'divide-slate-900/[0.07]' : 'divide-white/[0.08]'}`}>
                    {filteredTracks.map((track, idx) => {
                      const isPreviewPlaying = previewTrackId === track.id && isPlayingPreview;
                      const format =
                        track.format?.toUpperCase() ||
                        (track.audioUrl?.includes('.m4a')
                          ? 'M4A'
                          : track.audioUrl?.includes('.flac')
                          ? 'FLAC'
                          : 'MP3');

                      return (
                        <div
                          key={track.id}
                          className={`p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            track.isHidden ? 'opacity-65' : ''
                          } ${isLight ? 'hover:bg-white/55' : 'hover:bg-white/[0.04]'}`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span className={`font-mono text-xs tabular-nums w-6 text-center shrink-0 ${subtleText}`}>
                              {idx + 1}
                            </span>

                            <div
                              className={`relative w-12 h-12 rounded-xl overflow-hidden shrink-0 border group ${
                                isLight ? 'bg-slate-200 border-slate-900/10' : 'bg-slate-800 border-white/10'
                              }`}
                            >
                              {track.coverArt ? (
                                <img
                                  src={track.coverArt}
                                  alt={track.title}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <div className={`w-full h-full flex items-center justify-center ${subtleText}`}>
                                  <Music className="w-5 h-5" />
                                </div>
                              )}

                              <button
                                type="button"
                                onClick={() => handlePlayPreview(track)}
                                className="absolute inset-0 bg-black/55 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity"
                                title="Play audio preview"
                              >
                                {isPreviewPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                              </button>
                            </div>

                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className={`text-sm font-semibold truncate ${headingText}`}>{track.title}</h4>
                                <span className={`text-[10px] font-mono font-semibold ${isLight ? 'text-blue-700' : 'text-blue-300'}`}>
                                  · {format}
                                </span>
                                {track.isFeatured && (
                                  <span className={`text-[10px] font-semibold inline-flex items-center gap-0.5 ${isLight ? 'text-amber-700' : 'text-amber-300'}`}>
                                    <Star className="w-3 h-3 fill-current" /> Featured
                                  </span>
                                )}
                                {track.isHidden && (
                                  <span className={`text-[10px] font-semibold ${subtleText}`}>· Hidden</span>
                                )}
                              </div>
                              <div className={`text-xs truncate ${mutedText}`}>
                                <span className="font-medium">{track.artist}</span>
                                {' · '}
                                <span>{track.album || 'Single'}</span>
                                {' · '}
                                <span>{track.genre || 'Indie'}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                            <button
                              type="button"
                              onClick={() => handlePlayPreview(track)}
                              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                                isPreviewPlaying ? primaryBtnCls : ghostBtnCls
                              }`}
                            >
                              {isPreviewPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                              <span className="hidden md:inline">{isPreviewPlaying ? 'Playing' : 'Listen'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(track)}
                              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${primaryBtnCls}`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteTrack(track.id, track.title)}
                              className={`min-h-[34px] w-9 rounded-xl border inline-flex items-center justify-center transition-colors ${
                                isLight
                                  ? 'border-slate-900/12 text-slate-500 hover:text-rose-700 hover:border-rose-500/35 hover:bg-rose-50'
                                  : 'border-white/12 text-white/55 hover:text-rose-300 hover:border-rose-400/35 hover:bg-rose-500/15'
                              }`}
                              title="Delete song from NOVA"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ================= TAB: UPLOAD SONG ================= */}
            {activeTab === 'upload' && (
              <div className="max-w-2xl mx-auto space-y-5">
                <div className={`p-6 rounded-3xl space-y-5 ${cardCls}`}>
                  <div>
                    <h3 className={`text-xl font-bold tracking-tight flex items-center gap-2 ${headingText}`}>
                      <Upload className={`w-5 h-5 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                      <span>Upload Song to NOVA Cloud</span>
                    </h3>
                    <p className={`text-xs mt-1 ${mutedText}`}>
                      Upload MP3, M4A, FLAC, or WAV directly into your library.
                    </p>
                  </div>

                  {uploadStatusMsg.text && (
                    <div
                      className={`p-3.5 rounded-2xl border text-xs font-medium flex items-center gap-2 ${
                        uploadStatusMsg.type === 'success'
                          ? isLight
                            ? 'bg-emerald-500/12 border-emerald-600/25 text-emerald-900'
                            : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                          : uploadStatusMsg.type === 'loading'
                          ? isLight
                            ? 'bg-blue-500/12 border-blue-600/25 text-blue-900'
                            : 'bg-blue-500/15 border-blue-400/30 text-blue-200'
                          : isLight
                          ? 'bg-rose-500/12 border-rose-600/25 text-rose-900'
                          : 'bg-rose-500/15 border-rose-400/30 text-rose-200'
                      }`}
                    >
                      {uploadStatusMsg.type === 'loading' ? (
                        <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                      ) : uploadStatusMsg.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{uploadStatusMsg.text}</span>
                    </div>
                  )}

                  <form onSubmit={handleAudioUploadSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className={`text-xs font-semibold ${headingText}`}>Audio File</label>
                      <label
                        className={`border-2 border-dashed rounded-2xl p-6 flex flex-col items-center justify-center cursor-pointer transition-colors ${
                          isLight
                            ? 'border-slate-900/18 bg-white/45 hover:bg-white/75 hover:border-blue-600'
                            : 'border-white/18 bg-white/[0.03] hover:bg-white/[0.06] hover:border-blue-400'
                        }`}
                      >
                        <Music className={`w-8 h-8 mb-2 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                        <span className={`text-xs font-semibold text-center ${headingText}`}>
                          {uploadAudioFile ? uploadAudioFile.name : 'Choose audio file (MP3, M4A, FLAC, WAV)'}
                        </span>
                        <span className={`text-[11px] mt-1 ${subtleText}`}>
                          {uploadAudioFile
                            ? `${(uploadAudioFile.size / (1024 * 1024)).toFixed(2)} MB`
                            : 'Lossless FLAC, 24-bit M4A, or 320kbps MP3'}
                        </span>
                        <input
                          type="file"
                          accept="audio/*,.mp3,.m4a,.flac,.wav"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              setUploadAudioFile(file);
                              if (!newTitle) setNewTitle(file.name.replace(/\.[^/.]+$/, ''));
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>

                    <div className="space-y-1">
                      <label className={`text-xs font-semibold ${headingText}`}>Song Title</label>
                      <input
                        type="text"
                        placeholder="e.g. Tu Kya Jaane"
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        required
                        className={`w-full min-h-[42px] px-3.5 rounded-xl text-xs ${inputCls}`}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className={`text-xs font-semibold ${headingText}`}>Singer / Artist</label>
                        <input
                          type="text"
                          placeholder="e.g. Zubeen Garg"
                          value={newArtist}
                          onChange={(e) => setNewArtist(e.target.value)}
                          required
                          className={`w-full min-h-[42px] px-3.5 rounded-xl text-xs ${inputCls}`}
                        />
                      </div>

                      <div className="space-y-1">
                        <label className={`text-xs font-semibold ${headingText}`}>Album / Collection</label>
                        <input
                          type="text"
                          placeholder="e.g. Single"
                          value={newAlbum}
                          onChange={(e) => setNewAlbum(e.target.value)}
                          className={`w-full min-h-[42px] px-3.5 rounded-xl text-xs ${inputCls}`}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className={`text-xs font-semibold ${headingText}`}>Genre</label>
                      <input
                        type="text"
                        placeholder="e.g. Assamese Folk, Romantic, Bollywood"
                        value={newGenre}
                        onChange={(e) => setNewGenre(e.target.value)}
                        className={`w-full min-h-[42px] px-3.5 rounded-xl text-xs ${inputCls}`}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className={`text-xs font-semibold ${headingText}`}>Cover Poster Artwork (Optional)</label>
                      <div className="flex items-center gap-3 flex-wrap">
                        <label className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${ghostBtnCls}`}>
                          <ImageIcon className={`w-4 h-4 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                          <span>{uploadCoverFile ? 'Change Poster' : 'Choose Poster Image'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                setUploadCoverFile(file);
                                const r = new FileReader();
                                r.onload = () => setUploadCoverPreview(r.result as string);
                                r.readAsDataURL(file);
                              }
                            }}
                            className="hidden"
                          />
                        </label>
                        {uploadCoverPreview && (
                          <div className="flex items-center gap-2">
                            <img src={uploadCoverPreview} alt="Preview" className="w-10 h-10 rounded-xl object-cover border border-white/30" />
                            <span className={`text-[11px] ${mutedText}`}>Ready to upload</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isUploadingTrack || !uploadAudioFile}
                      className={`w-full min-h-[46px] px-4 rounded-2xl disabled:opacity-50 text-xs font-semibold transition-all active:scale-[0.98] flex items-center justify-center gap-2 ${primaryBtnCls}`}
                    >
                      {isUploadingTrack ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Uploading & Processing Song...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4" />
                          <span>Publish Song to Station</span>
                        </>
                      )}
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* ================= TAB: EVENT POSTER ================= */}
            {activeTab === 'poster' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className={`p-6 rounded-3xl space-y-5 ${cardCls}`}>
                  <div>
                    <h3 className={`text-xl font-bold tracking-tight flex items-center gap-2 ${headingText}`}>
                      <Bell className={`w-5 h-5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />
                      <span>Event Poster Manager</span>
                    </h3>
                    <p className={`text-xs mt-1 ${mutedText}`}>
                      Control the live event poster banner displayed inside the listener app.
                    </p>
                  </div>

                  {/* Master ON / OFF Switch */}
                  <div className={`p-4 rounded-2xl flex items-center justify-between gap-3 ${subRowCls}`}>
                    <div>
                      <div className={`text-xs font-semibold ${headingText}`}>Banner Visibility</div>
                      <div className={`text-[11px] ${subtleText}`}>Turn banner ON or OFF for all listeners</div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setPosterEnabled(!posterEnabled)}
                      className={`min-h-[38px] px-4 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                        posterEnabled
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          : isLight
                          ? 'bg-slate-900/10 text-slate-700 hover:bg-slate-900/15'
                          : 'bg-white/10 text-white/75 hover:bg-white/15'
                      }`}
                    >
                      {posterEnabled ? 'LIVE (ON)' : 'HIDDEN (OFF)'}
                    </button>
                  </div>

                  <div className="space-y-1">
                    <label className={`text-xs font-semibold ${headingText}`}>Celebration / Event Title</label>
                    <input
                      type="text"
                      placeholder="e.g. Happy Bihu or Happy New Year"
                      value={posterTitle}
                      onChange={(e) => setPosterTitle(e.target.value)}
                      className={`w-full min-h-[42px] px-3.5 rounded-xl text-xs ${inputCls}`}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className={`text-xs font-semibold ${headingText}`}>Wish Message / Subtitle</label>
                    <textarea
                      rows={3}
                      placeholder="Wishing everyone joy, melodies, and peace..."
                      value={posterWishText}
                      onChange={(e) => setPosterWishText(e.target.value)}
                      className={`w-full p-3.5 rounded-xl text-xs ${inputCls}`}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className={`text-xs font-semibold ${headingText}`}>Event Date</label>
                    <input
                      type="date"
                      value={posterDate}
                      onChange={(e) => setPosterDate(e.target.value)}
                      className={`w-full min-h-[42px] px-3.5 rounded-xl text-xs ${inputCls}`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className={`text-xs font-semibold ${headingText}`}>Poster Media / Graphic</label>
                    <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                      <label className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 shrink-0 ${ghostBtnCls}`}>
                        <Upload className={`w-3.5 h-3.5 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                        <span>{isUploadingPosterMedia ? 'Uploading...' : 'Upload'}</span>
                        <input type="file" accept="image/*" onChange={handleUploadPosterMedia} className="hidden" />
                      </label>
                      <input
                        type="text"
                        placeholder="Or paste image URL https://..."
                        value={posterImageUrl}
                        onChange={(e) => setPosterImageUrl(e.target.value)}
                        className={`flex-1 min-w-0 min-h-[40px] px-3 rounded-xl text-xs ${inputCls}`}
                      />
                    </div>
                  </div>

                  {posterSaveMsg && (
                    <div
                      className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 ${
                        isLight
                          ? 'bg-emerald-500/12 border-emerald-600/25 text-emerald-900'
                          : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{posterSaveMsg}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleSavePoster}
                    disabled={isSavingPoster}
                    className={`w-full min-h-[46px] px-4 rounded-2xl text-xs font-semibold transition-all active:scale-[0.98] flex items-center justify-center gap-2 ${primaryBtnCls}`}
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSavingPoster ? 'Saving Poster...' : 'Save & Publish Poster'}</span>
                  </button>
                </div>

                {/* Live Mobile Mockup Preview */}
                <div className={`p-6 rounded-3xl space-y-4 flex flex-col items-center ${cardCls}`}>
                  <div className="w-full flex items-center justify-between gap-2">
                    <span className={`text-xs font-semibold uppercase tracking-wider ${subtleText}`}>
                      Live App Preview
                    </span>
                    <span
                      className={`text-[11px] font-semibold ${
                        posterEnabled
                          ? isLight ? 'text-emerald-700' : 'text-emerald-400'
                          : isLight ? 'text-rose-700' : 'text-rose-400'
                      }`}
                    >
                      {posterEnabled ? 'Visible' : 'Hidden'}
                    </span>
                  </div>

                  <div className="w-full max-w-sm rounded-[32px] bg-[#0B0F18] border border-white/15 p-4 shadow-2xl">
                    <div className="w-20 h-1.5 bg-white/15 rounded-full mx-auto mb-4" />
                    {posterEnabled ? (
                      <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950/60 to-slate-950 border border-white/12 p-4 space-y-3">
                        {posterImageUrl ? (
                          <img
                            src={posterImageUrl}
                            alt="Event poster"
                            className="w-full h-36 object-cover rounded-xl border border-white/10"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-full h-24 rounded-xl bg-blue-500/15 border border-blue-400/25 flex items-center justify-center text-blue-300">
                            <Sparkles className="w-7 h-7" />
                          </div>
                        )}
                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-300 mb-1">
                            Special Celebration
                          </div>
                          <h4 className="text-sm font-bold text-white truncate">
                            {posterTitle || 'Happy Celebration'}
                          </h4>
                          <p className="text-xs text-white/70 line-clamp-2 mt-0.5">
                            {posterWishText || 'Warm wishes from NOVA station to all listeners.'}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="py-12 text-center text-white/40 space-y-1">
                        <Bell className="w-7 h-7 mx-auto opacity-40" />
                        <p className="text-xs font-semibold text-white/60">Event Poster is OFF</p>
                        <p className="text-[11px]">Clean home screen without banner</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ================= TAB: MEMBERS & APPROVALS ================= */}
            {activeTab === 'users' && (
              <AdminMembersPanel
                firebaseReady={firebaseAdminReady}
                onRequireGoogleSignIn={handleGoogleAdminLogin}
                themeMode={glassTheme}
              />
            )}

            {/* ================= TAB: TELEGRAM CDN ================= */}
            {activeTab === 'telegram' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className={`p-6 rounded-3xl space-y-4 ${cardCls}`}>
                  <div className={`flex items-center gap-2 text-base font-bold ${headingText}`}>
                    <Radio className={`w-4 h-4 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                    <span>Telegram Bot & Channel</span>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className={`flex justify-between gap-2 p-3 rounded-xl ${subRowCls}`}>
                      <span className={mutedText}>Channel ID</span>
                      <span className={`font-mono font-semibold ${headingText}`}>{stats?.channelId || '-1003542494794'}</span>
                    </div>
                    <div className={`flex justify-between gap-2 p-3 rounded-xl ${subRowCls}`}>
                      <span className={mutedText}>Bot Status</span>
                      <span
                        className={`font-semibold ${
                          stats?.telegramTokenStatus === 'ok'
                            ? isLight ? 'text-emerald-700' : 'text-emerald-400'
                            : stats?.telegramTokenStatus === 'unauthorized' || !stats?.botConnected
                            ? isLight ? 'text-rose-700' : 'text-rose-400'
                            : isLight ? 'text-amber-700' : 'text-amber-400'
                        }`}
                      >
                        {stats?.telegramTokenStatus === 'ok'
                          ? `Connected${stats?.telegramBotUsername ? ` (@${stats.telegramBotUsername})` : ''}`
                          : stats?.telegramTokenStatus === 'unauthorized'
                          ? 'Unauthorized (401)'
                          : !stats?.botConnected
                          ? 'Token Missing'
                          : 'Unverified'}
                      </span>
                    </div>
                    <div className={`flex justify-between gap-2 p-3 rounded-xl ${subRowCls}`}>
                      <span className={mutedText}>Last Scan Range</span>
                      <span className={`font-mono font-semibold truncate max-w-[60%] ${headingText}`}>
                        {stats?.lastTelegramScanRange || '—'}
                      </span>
                    </div>
                  </div>

                  {stats?.lastTelegramSyncError && (
                    <div className={`p-3 rounded-xl text-[11px] flex items-start gap-2 border ${isLight ? 'bg-rose-50/80 border-rose-200 text-rose-800' : 'bg-rose-500/15 border-rose-500/30 text-rose-200'}`}>
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="leading-snug">{stats.lastTelegramSyncError}</span>
                    </div>
                  )}

                  {stats?.isDeepScanning && stats?.scanProgress && stats.scanProgress.total > 0 && (
                    <div className={`p-3 rounded-xl space-y-1.5 ${subRowCls}`}>
                      <div className={`flex items-center justify-between text-[11px] font-semibold tabular-nums ${headingText}`}>
                        <span>Scanning channel ({stats.scanProgress.mode === 'full' ? 'Full Vault' : 'Quick'})...</span>
                        <span>{stats.scanProgress.scanned}/{stats.scanProgress.total} · +{stats.scanProgress.found} found</span>
                      </div>
                      <div className={`h-1.5 rounded-full overflow-hidden ${isLight ? 'bg-black/10' : 'bg-white/10'}`}>
                        <div
                          className="h-full bg-gradient-to-r from-blue-500 to-teal-400 transition-all duration-300"
                          style={{ width: `${Math.min(100, Math.round((stats.scanProgress.scanned / stats.scanProgress.total) * 100))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <ProgressActionButton
                      busy={isSyncing}
                      disabled={Boolean(stats?.isDeepScanning)}
                      onClick={() => handleSyncTelegram('recent')}
                      busyLabel="Syncing..."
                      barClassName="bg-white/25"
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${primaryBtnCls}`}
                      idleContent={
                        <>
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Quick Scan</span>
                        </>
                      }
                    />

                    <ProgressActionButton
                      busy={Boolean(stats?.isDeepScanning)}
                      progress={
                        stats?.scanProgress && stats.scanProgress.total > 0
                          ? (stats.scanProgress.scanned / stats.scanProgress.total) * 100
                          : null
                      }
                      disabled={isSyncing}
                      onClick={() => handleSyncTelegram('full')}
                      busyLabel="Scanning..."
                      barClassName={isLight ? 'bg-blue-500/20' : 'bg-blue-400/25'}
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${ghostBtnCls}`}
                      idleContent={
                        <>
                          <Radio className="w-3.5 h-3.5" />
                          <span>Full Vault Scan</span>
                        </>
                      }
                    />
                  </div>

                  <div className={`text-[11px] flex items-center justify-between gap-2 pt-1 tabular-nums ${subtleText}`}>
                    <span>Last sync: {stats?.lastTelegramSyncAt ? new Date(stats.lastTelegramSyncAt).toLocaleTimeString() : 'Waiting'} (+{stats?.lastTelegramAddedCount ?? 0})</span>
                    <span className="truncate max-w-[55%]">Newest: {stats?.newestTrack?.title || '—'}</span>
                  </div>
                </div>

                <div className={`p-6 rounded-3xl space-y-4 ${cardCls}`}>
                  <div className={`flex items-center gap-2 text-base font-bold ${headingText}`}>
                    <HardDrive className={`w-4 h-4 ${isLight ? 'text-teal-600' : 'text-teal-400'}`} />
                    <span>Local Audio Cache</span>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className={`flex justify-between gap-2 p-3 rounded-xl ${subRowCls}`}>
                      <span className={mutedText}>Cached Tracks</span>
                      <span className={`font-mono font-semibold tabular-nums ${headingText}`}>{stats?.cachedFilesCount || 0} files</span>
                    </div>
                    <div className={`flex justify-between gap-2 p-3 rounded-xl ${subRowCls}`}>
                      <span className={mutedText}>Disk Size</span>
                      <span className={`font-mono font-semibold tabular-nums ${headingText}`}>{stats?.cacheSizeMB || '0'} MB</span>
                    </div>
                    <div className={`flex justify-between gap-2 p-3 rounded-xl ${subRowCls}`}>
                      <span className={mutedText}>Cache Health</span>
                      <span className={`font-semibold ${isLight ? 'text-emerald-700' : 'text-emerald-400'}`}>Operational</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await fetch('/api/admin/prewarm', {
                            method: 'POST',
                            credentials: 'include',
                            headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
                            body: JSON.stringify({}),
                          });
                          if (res.ok) {
                            showToast('success', 'Background prewarming started for all tracks.');
                          } else {
                            showToast('error', 'Could not start prewarming.');
                          }
                        } catch {
                          showToast('error', 'Network error starting prewarming.');
                        }
                      }}
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 ${ghostBtnCls}`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Prewarm Songs</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadSourceZip}
                      disabled={isDownloadingZip}
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60 ${ghostBtnCls}`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isDownloadingZip ? 'Downloading...' : 'Source ZIP'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ================= TAB: SETTINGS & APPEARANCE ================= */}
            {activeTab === 'settings' && (
              <div className="space-y-6 max-w-4xl">
                <div>
                  <h2 className={`text-2xl font-bold tracking-tight ${headingText}`}>Settings</h2>
                  <p className={`text-xs mt-1 ${mutedText}`}>
                    Switch between Warm Light Glass and Dark Smoked Glass · manage owner access
                  </p>
                </div>

                {/* Glass Theme Switcher Cards */}
                <div className={`p-5 sm:p-6 rounded-3xl space-y-4 ${cardCls}`}>
                  <div>
                    <h3 className={`text-sm font-bold ${headingText}`}>Dashboard Glass Theme</h3>
                    <p className={`text-xs mt-0.5 ${mutedText}`}>
                      Saved automatically in this browser. Also switchable anytime from the top bar.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Option 1: Warm Light Glass */}
                    <button
                      type="button"
                      onClick={() => {
                        applyGlassTheme('light');
                        showToast('info', 'Switched to Warm Light Glass theme.');
                      }}
                      className={`group rounded-2xl overflow-hidden text-left border-2 transition-all ${
                        isLight
                          ? 'border-blue-600 shadow-[0_12px_28px_rgba(37,99,235,0.2)]'
                          : 'border-white/15 hover:border-white/35'
                      }`}
                    >
                      <div className="relative h-28 overflow-hidden">
                        <img src={warmGlassBg} alt="Warm Light Glass preview" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 p-3 flex flex-col justify-between bg-[#F5EFE6]/15">
                          <div className="flex items-center justify-between">
                            <span className="h-2.5 w-16 rounded-full bg-white/75 backdrop-blur-md" />
                            {isLight && (
                              <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center">
                                <Check className="w-3 h-3" />
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div className="h-10 rounded-xl bg-white/65 border border-white/80 backdrop-blur-md" />
                            <div className="h-10 rounded-xl bg-white/65 border border-white/80 backdrop-blur-md" />
                            <div className="h-10 rounded-xl bg-blue-600/80 border border-white/60 backdrop-blur-md" />
                          </div>
                        </div>
                      </div>
                      <div className={`p-3.5 flex items-center justify-between gap-2 ${isLight ? 'bg-white/80' : 'bg-white/[0.06]'}`}>
                        <div>
                          <div className={`text-sm font-semibold flex items-center gap-1.5 ${headingText}`}>
                            <Sun className="w-4 h-4 text-amber-500" />
                            <span>Warm Light Glass</span>
                          </div>
                          <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                            Frosted white daylight glass · blue accents
                          </div>
                        </div>
                        <span className={`text-[11px] font-semibold shrink-0 ${isLight ? 'text-blue-600' : subtleText}`}>
                          {isLight ? 'Active' : 'Use'}
                        </span>
                      </div>
                    </button>

                    {/* Option 2: Dark Smoked Glass */}
                    <button
                      type="button"
                      onClick={() => {
                        applyGlassTheme('dark');
                        showToast('info', 'Switched to Dark Smoked Glass theme.');
                      }}
                      className={`group rounded-2xl overflow-hidden text-left border-2 transition-all ${
                        !isLight
                          ? 'border-blue-400 shadow-[0_12px_28px_rgba(59,130,246,0.28)]'
                          : 'border-slate-900/12 hover:border-slate-900/25'
                      }`}
                    >
                      <div className="relative h-28 overflow-hidden">
                        <img src={darkGlassBg} alt="Dark Smoked Glass preview" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 p-3 flex flex-col justify-between bg-slate-950/30">
                          <div className="flex items-center justify-between">
                            <span className="h-2.5 w-16 rounded-full bg-white/25 backdrop-blur-md" />
                            {!isLight && (
                              <span className="w-5 h-5 rounded-full bg-blue-500 text-white flex items-center justify-center">
                                <Check className="w-3 h-3" />
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div className="h-10 rounded-xl bg-white/12 border border-white/20 backdrop-blur-md" />
                            <div className="h-10 rounded-xl bg-white/12 border border-white/20 backdrop-blur-md" />
                            <div className="h-10 rounded-xl bg-blue-500/70 border border-white/20 backdrop-blur-md" />
                          </div>
                        </div>
                      </div>
                      <div className={`p-3.5 flex items-center justify-between gap-2 ${isLight ? 'bg-white/80' : 'bg-white/[0.06]'}`}>
                        <div>
                          <div className={`text-sm font-semibold flex items-center gap-1.5 ${headingText}`}>
                            <Moon className="w-4 h-4 text-blue-400" />
                            <span>Dark Smoked Glass</span>
                          </div>
                          <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                            Deep studio bokeh · matches NOVA player
                          </div>
                        </div>
                        <span className={`text-[11px] font-semibold shrink-0 ${!isLight ? 'text-blue-400' : subtleText}`}>
                          {!isLight ? 'Active' : 'Use'}
                        </span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Owner Account & Admin Tools */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className={`p-5 rounded-3xl space-y-3 ${cardCls}`}>
                    <h3 className={`text-sm font-bold flex items-center gap-2 ${headingText}`}>
                      <Shield className={`w-4 h-4 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                      <span>Owner Account</span>
                    </h3>
                    <div className={`p-3 rounded-xl text-xs space-y-1 ${subRowCls}`}>
                      <div className={subtleText}>Authorized Google Email</div>
                      <div className={`font-mono font-semibold break-all ${headingText}`}>{ADMIN_OWNER_EMAIL}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleCopyAdminUrl}
                        className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${ghostBtnCls}`}
                      >
                        {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedUrl ? 'Copied Link' : 'Copy Admin Link'}</span>
                      </button>
                      {onBackToApp && (
                        <button
                          type="button"
                          onClick={onBackToApp}
                          className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${ghostBtnCls}`}
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Open Player App</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className={`p-5 rounded-3xl space-y-3 ${cardCls}`}>
                    <h3 className={`text-sm font-bold flex items-center gap-2 ${headingText}`}>
                      <Download className={`w-4 h-4 ${isLight ? 'text-teal-600' : 'text-teal-400'}`} />
                      <span>Owner Source Backup</span>
                    </h3>
                    <p className={`text-xs leading-relaxed ${mutedText}`}>
                      Download the clean project archive for GitHub or Android Studio APK builds (authenticated owner only).
                    </p>
                    <button
                      type="button"
                      onClick={handleDownloadSourceZip}
                      disabled={isDownloadingZip}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60 ${primaryBtnCls}`}
                    >
                      <Download className="w-4 h-4" />
                      <span>{isDownloadingZip ? 'Preparing ZIP...' : 'Download Source Code ZIP'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      {/* MOBILE FLOATING BOTTOM GLASS DOCK */}
      <nav
        aria-label="Mobile Admin Navigation"
        className={`lg:hidden fixed bottom-3 left-3 right-3 z-40 rounded-full px-1.5 py-1.5 flex items-center justify-between gap-1 overflow-x-auto no-scrollbar ${shellCls}`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex-1 min-w-[46px] py-1.5 px-1 rounded-full flex flex-col items-center justify-center gap-0.5 transition-all whitespace-nowrap ${
                isActive
                  ? isLight
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-white text-slate-950 shadow-sm'
                  : isLight
                  ? 'text-slate-600'
                  : 'text-white/65'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[10px] font-semibold leading-none">{item.shortLabel}</span>
              {item.badge && item.badge > 0 ? (
                <span className="absolute top-0.5 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-amber-500 text-slate-950 text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* ================= EDIT TRACK MODAL ================= */}
      {editingTrack && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm">
          <div className={`w-full max-w-2xl rounded-3xl p-6 space-y-5 max-h-[90vh] overflow-y-auto ${modalCls}`}>
            <div className={`flex items-center justify-between border-b pb-3 ${isLight ? 'border-slate-900/10' : 'border-white/12'}`}>
              <div className="flex items-center gap-2">
                <Edit3 className={`w-4 h-4 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                <h3 className={`text-sm font-bold ${headingText}`}>Edit Song Details & Cover Art</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingTrack(null)}
                className={`p-1.5 rounded-xl transition-colors ${isLight ? 'text-slate-500 hover:bg-slate-900/5' : 'text-white/55 hover:bg-white/10'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="space-y-2 flex flex-col items-center">
                <span className={`text-xs font-semibold self-start ${headingText}`}>Cover Poster</span>
                <div className={`w-32 h-32 rounded-2xl overflow-hidden border relative group ${isLight ? 'bg-slate-200 border-slate-900/10' : 'bg-slate-800 border-white/12'}`}>
                  {editCoverArt ? (
                    <img src={editCoverArt} alt="Cover Preview" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <div className={`w-full h-full flex flex-col items-center justify-center text-xs ${subtleText}`}>
                      <ImageIcon className="w-8 h-8 mb-1" />
                      <span>No poster</span>
                    </div>
                  )}

                  <label className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center text-white text-[11px] font-semibold cursor-pointer transition-opacity">
                    <Upload className="w-5 h-5 mb-1" />
                    <span>{isUploadingCover ? 'Uploading...' : 'Upload Image'}</span>
                    <input type="file" accept="image/*" onChange={handleImageFileUpload} className="hidden" />
                  </label>
                </div>

                <div className="w-full space-y-1">
                  <label className={`text-[10px] block ${subtleText}`}>Poster URL</label>
                  <input
                    type="text"
                    placeholder="https://..."
                    value={editCoverArt}
                    onChange={(e) => setEditCoverArt(e.target.value)}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-[11px] ${inputCls}`}
                  />
                </div>
              </div>

              <div className="md:col-span-2 space-y-3">
                <div className="space-y-1">
                  <label className={`text-xs font-semibold ${headingText}`}>Song Title</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl text-xs ${inputCls}`}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className={`text-xs font-semibold ${headingText}`}>Singer / Artist</label>
                    <input
                      type="text"
                      value={editArtist}
                      onChange={(e) => setEditArtist(e.target.value)}
                      className={`w-full px-3 py-2 rounded-xl text-xs ${inputCls}`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className={`text-xs font-semibold ${headingText}`}>Album</label>
                    <input
                      type="text"
                      value={editAlbum}
                      onChange={(e) => setEditAlbum(e.target.value)}
                      className={`w-full px-3 py-2 rounded-xl text-xs ${inputCls}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className={`text-xs font-semibold ${headingText}`}>Genre</label>
                    <input
                      type="text"
                      value={editGenre}
                      onChange={(e) => setEditGenre(e.target.value)}
                      className={`w-full px-3 py-2 rounded-xl text-xs ${inputCls}`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className={`text-xs font-semibold ${headingText}`}>Release Year</label>
                    <input
                      type="text"
                      value={editYear}
                      onChange={(e) => setEditYear(e.target.value)}
                      className={`w-full px-3 py-2 rounded-xl text-xs ${inputCls}`}
                    />
                  </div>
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditIsHidden(!editIsHidden)}
                    className={`flex-1 min-h-[38px] px-3 rounded-xl text-xs font-semibold border transition-colors flex items-center justify-center gap-1.5 ${
                      editIsHidden
                        ? isLight
                          ? 'bg-rose-500/12 border-rose-600/30 text-rose-800'
                          : 'bg-rose-500/20 border-rose-400/35 text-rose-200'
                        : ghostBtnCls
                    }`}
                  >
                    {editIsHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{editIsHidden ? 'Hidden' : 'Visible'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditIsFeatured(!editIsFeatured)}
                    className={`flex-1 min-h-[38px] px-3 rounded-xl text-xs font-semibold border transition-colors flex items-center justify-center gap-1.5 ${
                      editIsFeatured
                        ? isLight
                          ? 'bg-amber-500/15 border-amber-600/30 text-amber-900'
                          : 'bg-amber-500/20 border-amber-400/35 text-amber-200'
                        : ghostBtnCls
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${editIsFeatured ? 'fill-current' : ''}`} />
                    <span>{editIsFeatured ? 'Featured' : 'Regular'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className={`space-y-1 pt-2 border-t ${isLight ? 'border-slate-900/10' : 'border-white/12'}`}>
              <label className={`text-xs font-semibold flex items-center gap-1.5 ${headingText}`}>
                <FileText className={`w-3.5 h-3.5 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
                <span>Lyrics (Synced LRC or Plain Lines)</span>
              </label>
              <textarea
                rows={3}
                value={editLyricsText}
                onChange={(e) => setEditLyricsText(e.target.value)}
                placeholder="Paste lyrics..."
                className={`w-full p-3 rounded-xl text-xs font-mono ${inputCls}`}
              />
            </div>

            {saveMessage && (
              <div
                className={`p-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                  saveStatus === 'saved'
                    ? isLight ? 'bg-emerald-500/12 text-emerald-900' : 'bg-emerald-500/20 text-emerald-200'
                    : saveStatus === 'error'
                    ? isLight ? 'bg-rose-500/12 text-rose-900' : 'bg-rose-500/20 text-rose-200'
                    : isLight ? 'bg-blue-500/12 text-blue-900' : 'bg-blue-500/20 text-blue-200'
                }`}
              >
                {saveStatus === 'saved' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                <span>{saveMessage}</span>
              </div>
            )}

            <div className={`flex items-center justify-end gap-2 pt-2 border-t ${isLight ? 'border-slate-900/10' : 'border-white/12'}`}>
              <button
                type="button"
                onClick={() => setEditingTrack(null)}
                className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold ${ghostBtnCls}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveTrack}
                disabled={saveStatus === 'saving'}
                className={`min-h-[38px] px-5 rounded-xl text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60 ${primaryBtnCls}`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saveStatus === 'saving' ? 'Saving...' : 'Save & Publish'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= IN-APP CONFIRMATION MODAL ================= */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm">
          <div className={`w-full max-w-sm rounded-3xl p-6 space-y-4 ${modalCls}`}>
            <h3 className={`text-base font-bold ${headingText}`}>{confirmDialog.title}</h3>
            <p className={`text-xs leading-relaxed ${mutedText}`}>{confirmDialog.message}</p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold ${ghostBtnCls}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDialog.onConfirm}
                className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold text-white ${
                  confirmDialog.danger ? 'bg-rose-600 hover:bg-rose-500' : primaryBtnCls
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= TOAST NOTIFICATION ================= */}
      {toast && (
        <div
          className={`fixed bottom-20 lg:bottom-5 right-4 z-[60] max-w-xs sm:max-w-sm px-4 py-3 rounded-2xl border shadow-2xl backdrop-blur-2xl flex items-center gap-2.5 text-xs font-semibold ${
            isLight ? 'bg-white/92 text-slate-900' : 'bg-[#0F1420]/95 text-white'
          } ${
            toast.type === 'success'
              ? isLight ? 'border-emerald-600/35' : 'border-emerald-400/40'
              : toast.type === 'error'
              ? isLight ? 'border-rose-600/35' : 'border-rose-400/40'
              : isLight ? 'border-blue-600/35' : 'border-blue-400/40'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              toast.type === 'success'
                ? 'bg-emerald-500'
                : toast.type === 'error'
                ? 'bg-rose-500'
                : 'bg-blue-500'
            }`}
          />
          <span className="flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className={subtleText}
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
