import express, { Request, Response } from 'express';
import path from 'path';
import https from 'https';
import fs from 'fs';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { createServer as createViteServer } from 'vite';
import { TELEGRAM_VAULT_TRACKS } from './src/data/telegramRecoveredTracks';

const PORT = 3000;
const ADMIN_OWNER_EMAIL = 'souravphukan36@gmail.com';
let FIREBASE_PROJECT_ID = 'mimetic-rhythm-hpthm';
try {
  const fbCfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(fbCfgPath)) {
    const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf-8'));
    if (fbCfg?.projectId) FIREBASE_PROJECT_ID = String(fbCfg.projectId);
  }
} catch {}
const rawEnvToken = (process.env.TELEGRAM_BOT_TOKEN || '').replace(/\s+/g, '');
const isEnvTokenValidFormat = /^\d+:[\w-]+$/.test(rawEnvToken);
let TELEGRAM_BOT_TOKEN = isEnvTokenValidFormat ? rawEnvToken : '';
const rawEnvChannel = (process.env.TELEGRAM_CHANNEL_ID || '').trim();
let TELEGRAM_CHANNEL_ID = rawEnvChannel
  ? (rawEnvChannel.startsWith('100') ? `-${rawEnvChannel}` : rawEnvChannel)
  : '-1003542494794';
let telegramTokenStatus: 'ok' | 'unauthorized' | 'unknown' = 'unknown';

// High-speed disk cache directories (Spotify-grade edge caching)
const CACHE_DIR = path.join(process.cwd(), '.cache');
const AUDIO_CACHE_DIR = path.join(CACHE_DIR, 'audio');
const IMAGE_CACHE_DIR = path.join(CACHE_DIR, 'images');
const UPLOADS_DIR = path.join(process.cwd(), '.cache', 'uploads');

try {
  fs.mkdirSync(AUDIO_CACHE_DIR, { recursive: true });
  fs.mkdirSync(IMAGE_CACHE_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
} catch (e) {
  console.warn('Cache directory creation notice:', e);
}

const TELEGRAM_CONFIG_FILE = path.join(CACHE_DIR, 'telegram_config.json');
try {
  if (!isEnvTokenValidFormat && fs.existsSync(TELEGRAM_CONFIG_FILE)) {
    const savedCfg = JSON.parse(fs.readFileSync(TELEGRAM_CONFIG_FILE, 'utf-8'));
    if (savedCfg?.botToken && typeof savedCfg.botToken === 'string' && /^\d+:[\w-]+$/.test(savedCfg.botToken.trim())) {
      TELEGRAM_BOT_TOKEN = savedCfg.botToken.trim();
    }
    if (!rawEnvChannel && savedCfg?.channelId && typeof savedCfg.channelId === 'string') {
      TELEGRAM_CHANNEL_ID = savedCfg.channelId.trim();
    }
  }
  if (rawEnvToken && !isEnvTokenValidFormat) {
    console.warn('[Telegram Config] TELEGRAM_BOT_TOKEN env value is invalid (missing ":"), using fallback config until fixed in Secrets.');
  }
} catch {}

function detectAudioContentType(filePath: string): string {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);
    // Check for ID3 or MP3 sync word
    if (buf.subarray(0, 3).toString() === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) {
      return 'audio/mpeg';
    }
    // Check for MP4 / M4A (ftyp box at offset 4)
    if (buf.subarray(4, 8).toString() === 'ftyp') {
      return 'audio/mp4';
    }
  } catch {}
  return filePath.endsWith('.mp3') ? 'audio/mpeg' : 'audio/mp4';
}

const LOCAL_AUDIO_MAP: Record<string, string> = {
  'CQACAgUAAyEFAATTJi5KAAMEaqBCEBwPUmlyqTcWfoipPLVtC7kAAjc3AAL02QABVW7eevC-lMmhPQQ': 'arz-kiya-hai.mp3',
  'CQACAgUAAyEFAATTJi5KAAMFaqBCLba3K3viyRgu4Na7ln7vukQAAjg3AAL02QABVQevV5-sQ44CPQQ': 'aaoge-tum-kabhi.wav',
  'CQACAgUAAyEFAATTJi5KAAMHaqA-VHWYNBEJ_i_dtgh3LG1RjWQAAsAhAAKZfgFVbci9y_dlFhM9BA': 'choo-lo.wav',
  'CQACAgUAAyEFAATTJi5KAAMLaqEdV_mpw1IVSY0lKkmjEGXmKNgAAkkiAAKZfglVTyWcug4Tcw09BA': 'kaahe-mose.wav',
  'CQACAgUAAyEFAATTJi5KAAMMaqFGvSgVq_6LXDs30BNu8iVQ3R0AAqsiAAKZfglV4rXjZQ0AAd0ePQQ': 'raabta.wav',
  'CQACAgUAAyEFAATTJi5KAAMNaqJrxdBQOWhCzraO4FYFiM1HUisAAmkkAAJ43xhVYlNm0ZoiGFY9BA': 'somewhere-only-we-know.wav',
  'CQACAgUAAyEFAATTJi5KAAMOaqMDbAUB0e5k6cBY53pwmcm3BiwAAmMmAAJ43xhVxq0mPZaPE2M9BA': 'jo-tum-mere-ho.wav',
  'CQACAgUAAyEFAATTJi5KAAMWaqVQiNi6tERj-EPLcypjLCrbFrwAAtMgAAJSFSlVOlDM6c3xj1U9BA': 'dil-jhoom.wav',
  'CQACAgUAAyEFAATTJi5KAAMXaqVdbmnRLq_no5gt3551AAF-tzh8AAL_IAACUhUpVV_Toj7i_CxKPQQ': 'halka-halka-suroor.wav',
  'CQACAgUAAyEFAATTJi5KAAMoaqZjza0SgOWhP0ZLPgvjOlIFFwADFSEAAuafMVXIdun-EpLwaz0E': 'qismat-badaldi-vekhi.wav',
  'CQACAgUAAyEFAATTJi5KAAMPaqdEbjkP-BkClAG8uhUChRhEYboAAioiAAJ43yBVc65XGg18R5g9BA': 'surili-akhiyon-wale.wav',
  'CQACAgUAAyEFAATTJi5KAAMRaqdEciBcq_Oi6ITxKHZivW1iJFIAAmYiAAJ43yBVJY3mvGlpvE89BA': 'bairan.wav',
  'CQACAgUAAyEFAATTJi5KAAMSaqdEc68fEiSv-jsP130j9ZTGCuMAAgshAAJSFSFVxnJpxksfpto9BA': 'faasle.wav',
  'CQACAgUAAyEFAATTJi5KAAMUaqdEdKDph_plO7RTOtiXusbUqdoAAlwhAAJSFSFVOggH_w3abN89BA': 'come-and-get-your-love.wav',
  'CQACAgUAAyEFAATTJi5KAAMVaqdEdMsNp8Vug3QuEDGvOLI0dm0AAjQfAAJSFSlVAvE-l__Lo4w9BA': 'the-last-letter.wav',
  'CQACAgUAAyEFAATTJi5KAAMpaqZwvPiQMJL6J98RQ3pt-xzbTtYAAj4iAALmnzlVYvW0CUMSrJU9BA': 'black-star.wav',
  'CQACAgUAAyEFAATTJi5KAAMraqg_Q81zYqQjIIcB8OUFr672NkoAAl4hAAJOMkhVtiQNHA_O3Uo9BA': 'muntazir.wav'
};

function findAudioCacheFile(fileId?: string, filePath?: string): { path: string; contentType: string } | null {
  // 1. Direct local master audio check in public/audio/ (100% reliable, zero network latency)
  if (fileId && LOCAL_AUDIO_MAP[fileId]) {
    const filename = LOCAL_AUDIO_MAP[fileId];
    const candidatePaths = [
      path.join(AUDIO_CACHE_DIR, filename),
      path.join(process.cwd(), '.cache', 'audio', filename),
      path.join(process.cwd(), 'public', 'audio', filename),
      path.join(process.cwd(), 'dist', 'audio', filename)
    ];
    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        return { path: p, contentType: p.endsWith('.mp3') ? 'audio/mpeg' : (p.endsWith('.wav') ? 'audio/wav' : 'audio/mp4') };
      }
    }
  }

  // 2. Check disk cache in .cache/audio/
  const ids: string[] = [];
  if (fileId) ids.push(fileId);
  if (filePath) ids.push(filePath);

  for (const id of ids) {
    const hash = crypto.createHash('md5').update(id).digest('hex');
    const m4aPath = path.join(AUDIO_CACHE_DIR, `${hash}.m4a`);
    const mp3Path = path.join(AUDIO_CACHE_DIR, `${hash}.mp3`);
    if (fs.existsSync(m4aPath)) {
      return { path: m4aPath, contentType: detectAudioContentType(m4aPath) };
    }
    if (fs.existsSync(mp3Path)) {
      return { path: mp3Path, contentType: detectAudioContentType(mp3Path) };
    }
  }
  return null;
}

function getAudioCachePath(fileId: string, filePath?: string): string {
  const hash = crypto.createHash('md5').update(fileId || filePath || 'audio').digest('hex');
  const isM4a = (filePath && (filePath.endsWith('.m4a') || filePath.includes('file_3') || filePath.includes('file_4') || filePath.includes('file_6'))) ||
                (fileId && (fileId.includes('.m4a') || fileId.includes('Aaoge') || fileId.includes('Choo') || fileId.includes('Raabta')));
  return path.join(AUDIO_CACHE_DIR, `${hash}${isM4a ? '.m4a' : '.mp3'}`);
}

function getImageCachePath(fileId: string): string {
  const hash = crypto.createHash('md5').update(fileId).digest('hex');
  return path.join(IMAGE_CACHE_DIR, `${hash}.jpg`);
}

// Preset baseline of verified songs uploaded in the Telegram channel (100% playable via new bot)
const BASE_TRACKS = [
  {
    id: "tg-tu-kya-jaane",
    fileId: "CQACAgUAAyEFAATTJi5KAAMyazIIfcdmfp7qQBrCzoF3XZ4QQIIAAj4iAAK0qxlWH5sLqNb111E9BA",
    title: "Tu Kya Jaane",
    artist: "A.R. Rahman",
    album: "Amar Singh Chamkila",
    duration: 256,
    format: "m4a",
    coverArt: "/covers/tu-kya-jaane.jpg",
    audioUrl: "/api/telegram/audio?file_id=CQACAgUAAyEFAATTJi5KAAMyazIIfcdmfp7qQBrCzoF3XZ4QQIIAAj4iAAK0qxlWH5sLqNb111E9BA",
    synthPreset: "acoustic",
    genre: "Soulful / Bollywood Classical",
    folder: "NOVA Private Library / A.R. Rahman",
    year: 2024,
    bitRate: "320 kbps (Telegram Cloud Master)",
    playCount: 18,
    isFavorite: true,
    dateAdded: 1791193305000,
    lyrics: [
      { time: 0, text: "♪ (Lush acoustic melody & soul-stirring ambience) ♪" },
      { time: 15, text: "Tu kya jaane mere dil ka haal..." },
      { time: 45, text: "Kyun rota hai yeh har ek raat..." },
      { time: 75, text: "♪ (Emotional vocal crescendo & warm harmonies) ♪" },
      { time: 115, text: "Tu kya jaane..." }
    ]
  },
  {
    id: "tg-tu-bata",
    fileId: "CQACAgUAAyEFAATTJi5KAAMzazIHGJ3FphdmlRfuBiVwtj66-4UAAj8iAAK0qxlWl6Rahi2hVtU9BA",
    title: "Tu Bata",
    artist: "AFTAB",
    album: "Tu Bata - Single",
    duration: 160,
    format: "m4a",
    coverArt: "/covers/tu-bata.jpg",
    audioUrl: "/api/telegram/audio?file_id=CQACAgUAAyEFAATTJi5KAAMzazIHGJ3FphdmlRfuBiVwtj66-4UAAj8iAAK0qxlWl6Rahi2hVtU9BA",
    synthPreset: "acoustic",
    genre: "Indie Acoustic / Pop",
    folder: "NOVA Private Library / AFTAB",
    year: 2024,
    bitRate: "320 kbps (Telegram Cloud Master)",
    playCount: 12,
    isFavorite: true,
    dateAdded: 1791193307000,
    lyrics: [
      { time: 0, text: "♪ (Gentle guitar chords & warm vocals) ♪" },
      { time: 10, text: "Tu bata, kya tera bhi dil dukhta hai..." },
      { time: 40, text: "Kyun yeh raaste juda hone lage..." }
    ]
  },
  {
    id: "tg-husn",
    fileId: "CQACAgUAAyEFAATTJi5KAAM0azIIeT532ed-K9ZIZEcDZwg_Z7oAAkAiAAK0qxlWlFxPlgHQnxk9BA",
    title: "Husn",
    artist: "Anuv Jain",
    album: "Husn - Single",
    duration: 217,
    format: "m4a",
    coverArt: "/covers/husn.jpg",
    audioUrl: "/api/telegram/audio?file_id=CQACAgUAAyEFAATTJi5KAAM0azIIeT532ed-K9ZIZEcDZwg_Z7oAAkAiAAK0qxlWlFxPlgHQnxk9BA",
    synthPreset: "acoustic",
    genre: "Indie Acoustic / Poetry",
    folder: "NOVA Private Library / Anuv Jain",
    year: 2023,
    bitRate: "320 kbps (Telegram Cloud Master)",
    playCount: 45,
    isFavorite: true,
    dateAdded: 1791193310000,
    lyrics: [
      { time: 0, text: "♪ (Acoustic fingerpicking & soulful piano) ♪" },
      { time: 12, text: "Dekho deewane aaye hain..." },
      { time: 30, text: "Husn tera taareefein kare..." },
      { time: 60, text: "Par hum toh bas teri aankhon mein doobe..." }
    ]
  },
  {
    id: "tg-inaam",
    fileId: "CQACAgUAAyEFAATTJi5KAAM1azIId94LgMwUClh0SeJJtY1XnfsAAkEiAAK0qxlWdluZubR_yf89BA",
    title: "Inaam",
    artist: "Anuv Jain",
    album: "Inaam - Single",
    duration: 257,
    format: "m4a",
    coverArt: "/covers/inaam.jpg",
    audioUrl: "/api/telegram/audio?file_id=CQACAgUAAyEFAATTJi5KAAM1azIId94LgMwUClh0SeJJtY1XnfsAAkEiAAK0qxlWdluZubR_yf89BA",
    synthPreset: "acoustic",
    genre: "Indie Acoustic / Melancholy",
    folder: "NOVA Private Library / Anuv Jain",
    year: 2024,
    bitRate: "320 kbps (Telegram Cloud Master)",
    playCount: 22,
    isFavorite: true,
    dateAdded: 1791193313000,
    lyrics: [
      { time: 0, text: "♪ (Gentle acoustic resonance & storytelling) ♪" },
      { time: 15, text: "Inaam mein mila yeh dard tera..." },
      { time: 45, text: "Kyun har khwaab adhura sa reh gaya..." }
    ]
  },
  {
    id: "tg-gul",
    fileId: "CQACAgUAAyEFAATTJi5KAAM2azIIddIMJ-9E5D6oBI6qNgMek3YAAkIiAAK0qxlWFvz8OyZ4-ew9BA",
    title: "Gul",
    artist: "Anuv Jain",
    album: "Gul - Single",
    duration: 217,
    format: "m4a",
    coverArt: "/covers/gul.jpg",
    audioUrl: "/api/telegram/audio?file_id=CQACAgUAAyEFAATTJi5KAAM2azIIddIMJ-9E5D6oBI6qNgMek3YAAkIiAAK0qxlWFvz8OyZ4-ew9BA",
    synthPreset: "acoustic",
    genre: "Indie Acoustic / Poetry",
    folder: "NOVA Private Library / Anuv Jain",
    year: 2021,
    bitRate: "320 kbps (Telegram Cloud Master)",
    playCount: 38,
    isFavorite: true,
    dateAdded: 1791193315000,
    lyrics: [
      { time: 0, text: "♪ (Uplifting acoustic guitar & melodic whistling) ♪" },
      { time: 14, text: "Gulshan mein gul khile hain jaise..." },
      { time: 38, text: "Teri muskaan se mehek uthe hain raste..." }
    ]
  },
  {
    id: "tg-baarishein",
    fileId: "CQACAgUAAyEFAATTJi5KAAM3azIIcwH9JS9qLDaDH-9XaRg19hsAAkMiAAK0qxlWM0npGRLQDoc9BA",
    title: "Baarishein",
    artist: "Anuv Jain",
    album: "Baarishein - Single",
    duration: 207,
    format: "m4a",
    coverArt: "/covers/baarishein.jpg",
    audioUrl: "/api/telegram/audio?file_id=CQACAgUAAyEFAATTJi5KAAM3azIIcwH9JS9qLDaDH-9XaRg19hsAAkMiAAK0qxlWM0npGRLQDoc9BA",
    synthPreset: "acoustic",
    genre: "Indie Acoustic / Poetry",
    folder: "NOVA Private Library / Anuv Jain",
    year: 2018,
    bitRate: "320 kbps (Telegram Cloud Master)",
    playCount: 52,
    isFavorite: true,
    dateAdded: 1791193318000,
    lyrics: [
      { time: 0, text: "♪ (Gentle acoustic strumming & rain ambience) ♪" },
      { time: 10, text: "Hawaayein le rahi hain karwatein..." },
      { time: 30, text: "Yeh baarishein keh rahi hain daastan..." },
      { time: 60, text: "Tujhse judi har baat yaad aane lagi..." }
    ]
  },
  {
    id: "tg-baarishein-acoustic",
    fileId: "CQACAgUAAyEFAATTJi5KAAM4azIIcabpME_iLK8cf6mhXtQcXm8AAkQiAAK0qxlW4rB5iYVUeUs9BA",
    title: "Baarishein (Acoustic)",
    artist: "Anuv Jain",
    album: "Baarishein (Live Acoustic Session)",
    duration: 209,
    format: "m4a",
    coverArt: "/covers/baarishein-acoustic.jpg",
    audioUrl: "/api/telegram/audio?file_id=CQACAgUAAyEFAATTJi5KAAM4azIIcabpME_iLK8cf6mhXtQcXm8AAkQiAAK0qxlW4rB5iYVUeUs9BA",
    synthPreset: "acoustic",
    genre: "Raw Acoustic / Studio Session",
    folder: "NOVA Private Library / Anuv Jain",
    year: 2022,
    bitRate: "320 kbps (Telegram Cloud Master)",
    playCount: 29,
    isFavorite: false,
    dateAdded: 1791193321000,
    lyrics: [
      { time: 0, text: "♪ (Raw acoustic fingerpicking & studio warmth) ♪" },
      { time: 15, text: "Kyun yeh baarishein mujhko rulaayein..." }
    ]
  },
  {
    id: "tg-antariksh",
    fileId: "CQACAgUAAyEFAATTJi5KAAM5azIIb5R7aEJVMuXE9MePr7pzFioAAkUiAAK0qxlWNvgx-twhNGs9BA",
    title: "Antariksh",
    artist: "Anuv Jain",
    album: "Antariksh - Single",
    duration: 165,
    format: "m4a",
    coverArt: "/covers/antariksh.jpg",
    audioUrl: "/api/telegram/audio?file_id=CQACAgUAAyEFAATTJi5KAAM5azIIb5R7aEJVMuXE9MePr7pzFioAAkUiAAK0qxlWNvgx-twhNGs9BA",
    synthPreset: "acoustic",
    genre: "Indie Space Acoustic / Poetry",
    folder: "NOVA Private Library / Anuv Jain",
    year: 2023,
    bitRate: "320 kbps (Telegram Cloud Master)",
    playCount: 19,
    isFavorite: true,
    dateAdded: 1791193324000,
    lyrics: [
      { time: 0, text: "♪ (Dreamy acoustic guitar harmonics & stellar warmth) ♪" },
      { time: 12, text: "Antariksh ke taaron mein dhoonda tujhe..." },
      { time: 35, text: "Kahin door ek roshni si jali..." }
    ]
  }
];

const baseIds = new Set(BASE_TRACKS.map(t => t.id));
const baseTitles = new Set(BASE_TRACKS.map(t => t.title.toLowerCase().trim()));
const extraVault = TELEGRAM_VAULT_TRACKS.filter((t: any) => !baseIds.has(t.id) && !baseTitles.has(t.title.toLowerCase().trim()));
export const ALL_BASE_TRACKS = [...BASE_TRACKS, ...extraVault];

// In-memory track store that dynamically includes all 150 vault songs and any uploads
let dynamicTracks: any[] = [...ALL_BASE_TRACKS];
let lastTelegramUpdateId = 0;
let lastRealMessageId = 0;
let telegramBotUsername = '';
let lastTelegramSyncError: string | null = null;
let lastTelegramScanRange = '';
let botTempMessageIds = new Set<number>();
let scanProgress: {
  active: boolean;
  mode: 'recent' | 'full' | '';
  scanned: number;
  total: number;
  found: number;
  maxId: number;
  minId: number;
  startedAt: number;
} = {
  active: false,
  mode: '',
  scanned: 0,
  total: 0,
  found: 0,
  maxId: 0,
  minId: 0,
  startedAt: 0,
};

const TRACKS_DB_PATH = path.join(CACHE_DIR, 'tracks_db.json');
const TRACKS_METADATA_PATH = path.join(CACHE_DIR, 'tracks_metadata.json');

// Interface for custom track overrides (Step 1 Foundation)
export interface TrackOverride {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  coverArt?: string;
  lyrics?: Array<{ time: number; text: string }>;
  isFavorite?: boolean;
  isHidden?: boolean;
  isFeatured?: boolean;
  synthPreset?: string;
  updatedAt?: number;
}

// In-memory store for track overrides: trackId -> TrackOverride
let trackOverrides: Record<string, TrackOverride> = {};

// Load persisted track overrides
function loadTrackOverrides() {
  try {
    if (fs.existsSync(TRACKS_METADATA_PATH)) {
      const raw = fs.readFileSync(TRACKS_METADATA_PATH, 'utf-8');
      const data = JSON.parse(raw);
      if (typeof data === 'object' && data !== null) {
        trackOverrides = data;
        console.log(`[Metadata Engine] Loaded ${Object.keys(trackOverrides).length} custom track overrides`);
      }
    }
  } catch (e) {
    console.warn('[Metadata Engine] Could not load tracks_metadata.json:', e);
  }
}

// Save track overrides to disk
function saveTrackOverrides() {
  try {
    fs.writeFileSync(TRACKS_METADATA_PATH, JSON.stringify(trackOverrides, null, 2), 'utf-8');
    console.log(`[Metadata Engine] Saved ${Object.keys(trackOverrides).length} custom track overrides to disk`);
  } catch (e) {
    console.warn('[Metadata Engine] Could not save tracks_metadata.json:', e);
  }
}

// Helper: Apply metadata overrides onto any track object
function applyTrackOverrides(track: any): any {
  if (!track || !track.id) return track;
  const override = trackOverrides[track.id];
  if (!override) return track;

  return {
    ...track,
    title: override.title !== undefined && override.title.trim() !== '' ? override.title.trim() : track.title,
    artist: override.artist !== undefined && override.artist.trim() !== '' ? override.artist.trim() : track.artist,
    album: override.album !== undefined && override.album.trim() !== '' ? override.album.trim() : track.album,
    genre: override.genre !== undefined && override.genre.trim() !== '' ? override.genre.trim() : track.genre,
    year: override.year !== undefined ? override.year : track.year,
    coverArt: override.coverArt !== undefined && override.coverArt.trim() !== '' ? override.coverArt.trim() : track.coverArt,
    lyrics: override.lyrics !== undefined && Array.isArray(override.lyrics) && override.lyrics.length > 0 ? override.lyrics : track.lyrics,
    isFavorite: override.isFavorite !== undefined ? override.isFavorite : track.isFavorite,
    isHidden: override.isHidden !== undefined ? override.isHidden : false,
    isFeatured: override.isFeatured !== undefined ? override.isFeatured : false,
    synthPreset: override.synthPreset !== undefined ? override.synthPreset : track.synthPreset,
    hasCustomMetadata: true,
    lastMetadataUpdated: override.updatedAt || undefined,
  };
}

// Load metadata overrides right away
loadTrackOverrides();

// Load persisted tracks and offset on startup
try {
  if (fs.existsSync(TRACKS_DB_PATH)) {
    const dbData = JSON.parse(fs.readFileSync(TRACKS_DB_PATH, 'utf-8'));
    if (Array.isArray(dbData.tracks)) {
      // Merge with ALL_BASE_TRACKS to ensure all 150 vault songs are always present
      const existingIds = new Set(ALL_BASE_TRACKS.map(t => t.id));
      const newTracks = dbData.tracks
        .filter((t: any) => !existingIds.has(t.id))
        .map((t: any) => {
          if (t?.fileId && typeof t?.audioUrl === 'string' && t.audioUrl.startsWith('https://api.telegram.org/file/bot')) {
            return { ...t, audioUrl: `/api/telegram/audio?file_id=${encodeURIComponent(t.fileId)}` };
          }
          return t;
        });
      dynamicTracks = [...newTracks, ...ALL_BASE_TRACKS];
    }
    if (dbData.lastUpdateId) {
      lastTelegramUpdateId = dbData.lastUpdateId;
    }
    if (typeof dbData.lastRealMessageId === 'number' && dbData.lastRealMessageId > 0) {
      lastRealMessageId = dbData.lastRealMessageId;
    }
    if (Array.isArray(dbData.botTempMessageIds)) {
      botTempMessageIds = new Set(dbData.botTempMessageIds.filter((n: any) => typeof n === 'number').slice(-25000));
    }
  }
} catch (e) {
  console.warn('Could not load tracks DB:', e);
}

let saveDbTimer: NodeJS.Timeout | null = null;
function writeTracksDbNow() {
  try {
    const tmpPath = `${TRACKS_DB_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify({
      lastUpdateId: lastTelegramUpdateId,
      lastRealMessageId,
      botTempMessageIds: Array.from(botTempMessageIds).slice(-25000),
      tracks: dynamicTracks
    }));
    fs.renameSync(tmpPath, TRACKS_DB_PATH);
  } catch (e) {
    console.warn('Could not save tracks DB:', e);
  }
}

function saveTracksDb(immediate = false) {
  if (immediate) {
    if (saveDbTimer) {
      clearTimeout(saveDbTimer);
      saveDbTimer = null;
    }
    writeTracksDbNow();
    return;
  }
  if (saveDbTimer) return;
  saveDbTimer = setTimeout(() => {
    saveDbTimer = null;
    writeTracksDbNow();
  }, 800);
}

// Cache resolved Telegram file_paths so we don't spam getFile API
const filePathCache: Record<string, string> = {
  // Verified Telegram Cloud Audio File Paths (Current Active CDN Mapping)
  'CQACAgUAAyEFAATTJi5KAAMEaqBCEBwPUmlyqTcWfoipPLVtC7kAAjc3AAL02QABVW7eevC-lMmhPQQ': 'music/file_146',    // Arz Kiya Hai (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMFaqBCLba3K3viyRgu4Na7ln7vukQAAjg3AAL02QABVQevV5-sQ44CPQQ': 'music/file_151',    // Aaoge Tum Kabhi (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMHaqA-VHWYNBEJ_i_dtgh3LG1RjWQAAsAhAAKZfgFVbci9y_dlFhM9BA': 'music/file_150',    // Choo Lo (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMLaqEdV_mpw1IVSY0lKkmjEGXmKNgAAkkiAAKZfglVTyWcug4Tcw09BA': 'music/file_152',    // Kaahe Mose (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMMaqFGvSgVq_6LXDs30BNu8iVQ3R0AAqsiAAKZfglV4rXjZQ0AAd0ePQQ': 'music/file_153',    // Raabta (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMNaqJrxdBQOWhCzraO4FYFiM1HUisAAmkkAAJ43xhVYlNm0ZoiGFY9BA': 'music/file_155',    // Somewhere Only We Know (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMOaqMDbAUB0e5k6cBY53pwmcm3BiwAAmMmAAJ43xhVxq0mPZaPE2M9BA': 'music/file_154',    // Jo Tum Mere Ho (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMWaqVQiNi6tERj-EPLcypjLCrbFrwAAtMgAAJSFSlVOlDM6c3xj1U9BA': 'music/file_156',    // Dil Jhoom (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMXaqVdbmnRLq_no5gt3551AAF-tzh8AAL_IAACUhUpVV_Toj7i_CxKPQQ': 'music/file_157',    // Nadaan Parinde (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMoaqZjza0SgOWhP0ZLPgvjOlIFFwADFSEAAuafMVXIdun-EpLwaz0E': 'music/file_158',    // Kaash Aisa Hota (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMPaqdEbjkP-BkClAG8uhUChRhEYboAAioiAAJ43yBVc65XGg18R5g9BA': 'music/file_159',    // Surili Akhiyon Wale (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMRaqdEciBcq_Oi6ITxKHZivW1iJFIAAmYiAAJ43yBVJY3mvGlpvE89BA': 'music/file_160',    // Bairan (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMSaqdEc68fEiSv-jsP130j9ZTGCuMAAgshAAJSFSFVxnJpxksfpto9BA': 'music/file_161',    // Faasle (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMUaqdEdKDph_plO7RTOtiXusbUqdoAAlwhAAJSFSFVOggH_w3abN89BA': 'music/file_149',    // Kaise Hua (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMVaqdEdMsNp8Vug3QuEDGvOLI0dm0AAjQfAAJSFSlVAvE-l__Lo4w9BA': 'music/file_148',    // Come And Get Your Love (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMpaqZwvPiQMJL6J98RQ3pt-xzbTtYAAj4iAALmnzlVYvW0CUMSrJU9BA': 'music/file_162',    // Black Star (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMraqg_Q81zYqQjIIcB8OUFr672NkoAAl4hAAJOMkhVtiQNHA_O3Uo9BA': 'music/file_147',    // Muntazir (.m4a)

  // Real Uploaded Song Picture / Thumbnails
  'AAMCBQADIQUABNMmLkoAAwdqoD5UdZg0EQn-L922CHcsbVGNZAACwCEAApl-AVVtyL3L92UWEwEAB20AAz0E': 'thumbnails/file_87.jpg',
  'AAMCBQADIQUABNMmLkoAAwtqoR1X-anDUhVJjSUqSaMQZeYo2AACSSIAApl-CVVPJZy6DhNzDQEAB20AAz0E': 'thumbnails/file_93.jpg',
  'AAMCBQADIQUABNMmLkoAAwxqoUa9KBWr_otcOzfQE27yJVDdHQACqyIAApl-CVXiteNlDQAB3R4BAAdtAAM9BA': 'thumbnails/file_88.jpg',
  'AAMCBQADIQUABNMmLkoAAw1qomvF0FA5aELOto7gVgWIzUdSKwACaSQAAnjfGFViU2bRmiIYVgEAB20AAz0E': 'thumbnails/file_91.jpg',
  'AAMCBQADIQUABNMmLkoAAw5qowNsBQHR7mTpwFjnenCZybcGLAACYyYAAnjfGFXGrSY9lo8TYwEAB20AAz0E': 'thumbnails/file_92.jpg',
  'AAMCBQADIQUABNMmLkoAAxZqpVCI2Lq0RGP4Q8tzKmMsKtsWvAAC0yAAAlIVKVU6UMzpzfGPVQEAB20AAz0E': 'thumbnails/file_90.jpg',
  'AAMCBQADIQUABNMmLkoAAxdqp0R5rJybi7fY-8PO0Ojxyt3ILgAC_yAAAlIVKVVf06I-4vwsSgEAB20AAz0E': 'thumbnails/file_89.jpg',
  'AAMCBQADIQUABNMmLkoAAxdqpV1uadEur-ejmC3fnnUAAX63OHwAAv8gAAJSFSlVX9OiPuL8LEoBAAdtAAM9BA': 'thumbnails/file_89.jpg',
  'AAMCBQADIQUABNMmLkoAAw9qp0RuOQ_4GQKUAby6FQKFGERhugACKiIAAnjfIFVzrlcaDXxHmAEAB20AAz0E': 'thumbnails/file_96.jpg',
  'AAMCBQADIQUABNMmLkoAAxFqp0RyIFyr86LohPEodmK9bWIkUgACZiIAAnjfIFUljea8aWm8TwEAB20AAz0E': 'thumbnails/file_97.jpg',
  'AAMCBQADIQUABNMmLkoAAxJqp0Rzrx8SJK_6Ow_XfSP1lMYK4wACCyEAAlIVIVXGcmnGSx-m2gEAB20AAz0E': 'thumbnails/file_94.jpg',
  'AAMCBQADIQUABNMmLkoAAxRqp0R0oOmH-mU7tFM62Je6xtSp2gACXCEAAlIVIVU6CAf_Ddps3wEAB20AAz0E': 'thumbnails/file_98.jpg',
  'AAMCBQADIQUABNMmLkoAAxVqp0R0yw2nxW6DdC4QMa84sjR2bQACNB8AAlIVKVUC8T6X_8ujjAEAB20AAz0E': 'thumbnails/file_95.jpg',
  'AAMCBQADIQUABNMmLkoAAylqpnC8-JAwkvon3xFDem37HNtO1gACPiIAAuafOVVi9bQJQxKslQEAB20AAz0E': 'thumbnails/file_100.jpg',
  'AAMCBQADIQUABNMmLkoAAytqqD9DzXNipCMghwHw5QWvrvY2SgACXiEAAk4ySFW2JA0cD87dSgEAB20AAz0E': 'thumbnails/file_99.jpg'
};

const tooBigFileIds = new Set<string>([
  'CQACAgUAAyEFAATTJi5KAAOTazIHssoRq5NlN3Pt83u6yVUhAdcAArghAAJHJFlXikMwxtA2Igk9BA'
]);

const RESOLVED_PATHS_CACHE_FILE = path.join(CACHE_DIR, 'resolved_tg_paths.json');
const BUNDLED_PATHS_FILE = path.join(process.cwd(), 'src', 'data', 'telegramFilePaths.json');

try {
  if (fs.existsSync(BUNDLED_PATHS_FILE)) {
    const bundled = JSON.parse(fs.readFileSync(BUNDLED_PATHS_FILE, 'utf-8'));
    if (bundled?.resolved && typeof bundled.resolved === 'object') {
      Object.assign(filePathCache, bundled.resolved);
    }
    if (Array.isArray(bundled?.too_big)) {
      bundled.too_big.forEach((id: string) => tooBigFileIds.add(id));
    }
  }
  if (fs.existsSync(RESOLVED_PATHS_CACHE_FILE)) {
    const cached = JSON.parse(fs.readFileSync(RESOLVED_PATHS_CACHE_FILE, 'utf-8'));
    if (cached?.resolved && typeof cached.resolved === 'object') {
      Object.assign(filePathCache, cached.resolved);
    }
    if (Array.isArray(cached?.too_big)) {
      cached.too_big.forEach((id: string) => tooBigFileIds.add(id));
    }
  }
} catch {}

let persistPathTimer: NodeJS.Timeout | null = null;
function schedulePersistResolvedPaths() {
  if (persistPathTimer) return;
  persistPathTimer = setTimeout(() => {
    persistPathTimer = null;
    try {
      fs.writeFileSync(
        RESOLVED_PATHS_CACHE_FILE,
        JSON.stringify({ resolved: filePathCache, too_big: Array.from(tooBigFileIds) }, null, 2),
        'utf-8'
      );
    } catch {}
  }, 2000);
}

const telegramHttpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 32,
  maxFreeSockets: 16,
  timeout: 15000
});

const telegramPrewarmAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 2,
  maxFreeSockets: 2,
  timeout: 20000
});

// Explicit MIME type mapping for high-fidelity audio playback across Chrome/Android/iOS
const fileMimeCache: Record<string, string> = {
  'CQACAgUAAyEFAATTJi5KAAMEaqBCEBwPUmlyqTcWfoipPLVtC7kAAjc3AAL02QABVW7eevC-lMmhPQQ': 'audio/mpeg', // Arz Kiya Hai (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMFaqBCLba3K3viyRgu4Na7ln7vukQAAjg3AAL02QABVQevV5-sQ44CPQQ': 'audio/mp4',  // Aaoge Tum Kabhi (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMHaqA-VHWYNBEJ_i_dtgh3LG1RjWQAAsAhAAKZfgFVbci9y_dlFhM9BA': 'audio/mp4',  // Choo Lo (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMLaqEdV_mpw1IVSY0lKkmjEGXmKNgAAkkiAAKZfglVTyWcug4Tcw09BA': 'audio/mpeg', // Kaahe Mose (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMMaqFGvSgVq_6LXDs30BNu8iVQ3R0AAqsiAAKZfglV4rXjZQ0AAd0ePQQ': 'audio/mp4',  // Raabta (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMNaqJrxdBQOWhCzraO4FYFiM1HUisAAmkkAAJ43xhVYlNm0ZoiGFY9BA': 'audio/mpeg', // Somewhere Only We Know (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMOaqMDbAUB0e5k6cBY53pwmcm3BiwAAmMmAAJ43xhVxq0mPZaPE2M9BA': 'audio/mp4',  // Jo Tum Mere Ho (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMWaqVQiNi6tERj-EPLcypjLCrbFrwAAtMgAAJSFSlVOlDM6c3xj1U9BA': 'audio/mp4',  // Dil Jhoom (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMXaqVdbmnRLq_no5gt3551AAF-tzh8AAL_IAACUhUpVV_Toj7i_CxKPQQ': 'audio/mp4',  // Nadaan Parinde (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMoaqZjza0SgOWhP0ZLPgvjOlIFFwADFSEAAuafMVXIdun-EpLwaz0E': 'audio/mp4',  // Kaash Aisa Hota (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMPaqdEbjkP-BkClAG8uhUChRhEYboAAioiAAJ43yBVc65XGg18R5g9BA': 'audio/mp4',  // Surili Akhiyon Wale (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMRaqdEciBcq_Oi6ITxKHZivW1iJFIAAmYiAAJ43yBVJY3mvGlpvE89BA': 'audio/mpeg', // Bairan (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMSaqdEc68fEiSv-jsP130j9ZTGCuMAAgshAAJSFSFVxnJpxksfpto9BA': 'audio/mp4',  // Faasle (.m4a)
  'CQACAgUAAyEFAATTJi5KAAMUaqdEdKDph_plO7RTOtiXusbUqdoAAlwhAAJSFSFVOggH_w3abN89BA': 'audio/mpeg', // Kaise Hua (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMVaqdEdMsNp8Vug3QuEDGvOLI0dm0AAjQfAAJSFSlVAvE-l__Lo4w9BA': 'audio/mpeg', // Come And Get Your Love (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMpaqZwvPiQMJL6J98RQ3pt-xzbTtYAAj4iAALmnzlVYvW0CUMSrJU9BA': 'audio/mpeg', // Black Star (.mp3)
  'CQACAgUAAyEFAATTJi5KAAMraqg_Q81zYqQjIIcB8OUFr672NkoAAl4hAAJOMkhVtiQNHA_O3Uo9BA': 'audio/mp4',  // Muntazir (.m4a)
  'music/file_70': 'audio/mpeg',
  'music/file_71': 'audio/mp4',
  'music/file_72.m4a': 'audio/mp4',
  'music/file_73.mp3': 'audio/mpeg',
  'music/file_74.m4a': 'audio/mp4',
  'music/file_75.mp3': 'audio/mpeg',
  'music/file_76.m4a': 'audio/mp4',
  'music/file_77.m4a': 'audio/mp4',
  'music/file_78.m4a': 'audio/mp4',
  'music/file_79.m4a': 'audio/mp4',
  'music/file_80.m4a': 'audio/mp4',
  'music/file_81.mp3': 'audio/mpeg',
  'music/file_82.m4a': 'audio/mp4',
  'music/file_83.mp3': 'audio/mpeg',
  'music/file_84.mp3': 'audio/mpeg',
  'music/file_85.mp3': 'audio/mpeg',
  'music/file_86.m4a': 'audio/mp4'
};

const GENERIC_PLACEHOLDER_COVERS = new Set([
  'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=800&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=800&auto=format&fit=crop&q=80',
]);

function isPlaceholderCover(cover?: string): boolean {
  if (!cover || !cover.trim()) return true;
  const c = cover.trim();
  return GENERIC_PLACEHOLDER_COVERS.has(c) || c.startsWith('linear-gradient');
}

// Intelligent metadata cleaner for uploaded audio files: strips clutter while keeping real name & singer!
function cleanAudioMetadata(rawTitle: string, rawPerformer: string): { title: string; artist: string } {
  const cleanPiece = (val: string) =>
    (val || '')
      .replace(/\.(mp3|flac|wav|m4a|aac|ogg|opus|wma|mp4)$/i, '')
      .replace(/[_]+/g, ' ')
      .replace(/#\S+/g, ' ')
      .replace(/^\d{1,3}[\s._-]+(?=[A-Za-z\u0900-\u097F])/g, '')
      .replace(/[\[(]\s*(official\s*(music\s*)?(video|audio|visualizer)|lyric(al|s)?(\s*video)?|full\s*(song|video|audio)|hd|hq|4k|128\s*kbps|192\s*kbps|256\s*kbps|320\s*kbps|m4a|mp3|flac|wav|pagalworld|djpunjab|mr-jatt|songs\.pk|naasongs|downloadming|pendujatt|masstamilan|jiosaavn|gaana|spotify)\s*[\])]/gi, ' ')
      .replace(/\b(128kbps|320kbps|192kbps|256kbps|128k|320k|m4a_128k|mp3_320k|official audio|official video|lyric video|lyrical|pagalworld|pendujatt|djpunjab|mr-jatt|songs\.pk)\b/gi, ' ')
      .replace(/\s*\|\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s\-–—|:;,]+|[\s\-–—|:;,]+$/g, '')
      .trim();

  let title = cleanPiece(rawTitle);
  let artist = cleanPiece(rawPerformer);

  // Clean trailing "@channelname" handles from performer/title
  title = title.replace(/@[\w.]+/g, '').replace(/\s+/g, ' ').trim();
  artist = artist.replace(/@[\w.]+/g, '').replace(/\s+/g, ' ').trim();

  // If performer is missing/generic and title looks like "Artist - Song", split cleanly
  if ((!artist || artist.toLowerCase() === 'indie artist' || artist.toLowerCase() === 'unknown') && /\s[-–—]\s/.test(title)) {
    const parts = title.split(/\s[-–—]\s/);
    if (parts.length >= 2 && parts[0].trim().length >= 2 && parts.slice(1).join(' - ').trim().length >= 2) {
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    }
  }

  if (!title) title = 'Telegram Audio';
  if (!artist) artist = 'Indie Artist';

  return { title, artist };
}

function parseTelegramAudioDetails(msg: any, audio: any, midFallback?: number): {
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number;
} {
  const rawCaption = String(msg?.caption || '').trim();
  const captionFirstLine = rawCaption.split('\n')[0].trim();
  const captionLines = rawCaption.split('\n').map((l: string) => l.trim()).filter(Boolean);

  let album = '';
  let genre = '';
  for (const line of captionLines) {
    const albumMatch = line.match(/^(?:album|movie|film)\s*[:\-]\s*(.+)$/i);
    if (albumMatch && !album) album = albumMatch[1].trim().slice(0, 90);
    const genreMatch = line.match(/^(?:genre|mood|type|category)\s*[:\-]\s*(.+)$/i);
    if (genreMatch && !genre) genre = genreMatch[1].trim().slice(0, 50);
  }

  const fnameBase = String(audio?.file_name || '').replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim();
  const splitPair = (text: string): [string, string] | null => {
    if (!text) return null;
    const match = text.split(/\s[-–—]\s|\s\|\s/);
    if (match.length >= 2) {
      const a = match[0].trim();
      const b = match.slice(1).join(' - ').trim();
      if (a.length >= 2 && b.length >= 2) return [a, b];
    }
    if (text.includes('-')) {
      const parts = text.split('-');
      if (parts.length === 2 && parts[0].trim().length >= 2 && parts[1].trim().length >= 2) {
        return [parts[0].trim(), parts[1].trim()];
      }
    }
    return null;
  };

  const captionPair = splitPair(captionFirstLine);
  const filePair = splitPair(fnameBase);

  const rawPerformer =
    audio?.performer ||
    (captionPair ? captionPair[0] : '') ||
    (filePair ? filePair[0] : '') ||
    'Indie Artist';

  const rawTitle =
    audio?.title ||
    (captionPair ? captionPair[1] : '') ||
    (filePair ? filePair[1] : '') ||
    (captionFirstLine && captionFirstLine.length < 100 && !captionFirstLine.includes(':') ? captionFirstLine : '') ||
    fnameBase ||
    (midFallback ? `Track ${midFallback}` : 'Telegram Audio');

  const { title, artist } = cleanAudioMetadata(rawTitle, rawPerformer);
  const msgDateSec = msg?.forward_date || msg?.forward_origin?.date || msg?.date || Math.floor(Date.now() / 1000);
  const year = new Date(msgDateSec * 1000).getFullYear();

  return {
    title,
    artist,
    album: album || 'NOVA Private Library',
    genre: genre || 'Telegram Cloud Music',
    year,
  };
}

// Background artwork + album/genre/year enricher using free iTunes Search API (no key needed)
const artworkEnrichCache = new Map<string, { coverArt: string; album?: string; genre?: string; year?: number } | null>();
const ARTWORK_ENRICH_QUEUE: any[] = [];
let isEnrichingArtwork = false;

async function fetchExternalTrackArt(title: string, artist: string): Promise<{ coverArt: string; album?: string; genre?: string; year?: number } | null> {
  const cleanArtist = artist && artist.toLowerCase() !== 'indie artist' && artist.toLowerCase() !== 'unknown' ? artist : '';
  const term = `${title} ${cleanArtist}`.trim();
  if (!term || term.toLowerCase().startsWith('track ') || term.toLowerCase() === 'telegram audio') return null;

  const cacheKey = term.toLowerCase();
  if (artworkEnrichCache.has(cacheKey)) {
    return artworkEnrichCache.get(cacheKey) || null;
  }

  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=3`;
    const { statusCode, body } = await httpsGetJson(url, 6000);
    if (statusCode !== 200 || !body?.results || !Array.isArray(body.results) || body.results.length === 0) {
      artworkEnrichCache.set(cacheKey, null);
      return null;
    }

    const normTitle = title.toLowerCase();
    const normArtist = cleanArtist.toLowerCase();
    const best =
      body.results.find((r: any) => {
        const rt = String(r.trackName || '').toLowerCase();
        const ra = String(r.artistName || '').toLowerCase();
        return rt.includes(normTitle) && (!normArtist || ra.includes(normArtist) || normArtist.includes(ra));
      }) || body.results[0];

    const artUrl = String(best?.artworkUrl100 || '').replace(/100x100bb\.(jpg|png)$/i, '600x600bb.$1');
    if (!artUrl.startsWith('https://')) {
      artworkEnrichCache.set(cacheKey, null);
      return null;
    }

    const releaseYear = best?.releaseDate ? Number(String(best.releaseDate).slice(0, 4)) : undefined;
    const enriched = {
      coverArt: artUrl,
      album: best?.collectionName ? String(best.collectionName).trim() : undefined,
      genre: best?.primaryGenreName ? String(best.primaryGenreName).trim() : undefined,
      year: releaseYear && releaseYear > 1900 && releaseYear <= 2100 ? releaseYear : undefined,
    };
    if (artworkEnrichCache.size > 5000) {
      const firstKey = artworkEnrichCache.keys().next().value;
      if (firstKey) artworkEnrichCache.delete(firstKey);
    }
    artworkEnrichCache.set(cacheKey, enriched);
    return enriched;
  } catch {
    return null;
  }
}

function enqueueArtworkEnrichment(track: any) {
  if (!track || !track.id || !track.title) return;
  if (!isPlaceholderCover(track.coverArt)) return;
  if (ARTWORK_ENRICH_QUEUE.some(t => t.id === track.id)) return;
  ARTWORK_ENRICH_QUEUE.push(track);
  if (isEnrichingArtwork) return;

  isEnrichingArtwork = true;
  (async () => {
    let updatedAny = false;
    while (ARTWORK_ENRICH_QUEUE.length > 0) {
      const item = ARTWORK_ENRICH_QUEUE.shift();
      if (!item || !isPlaceholderCover(item.coverArt)) continue;
      const enriched = await fetchExternalTrackArt(item.title, item.artist);
      if (enriched?.coverArt) {
        item.coverArt = enriched.coverArt;
        if (enriched.album && (!item.album || item.album === 'NOVA Private Library')) {
          item.album = enriched.album;
        }
        if (enriched.genre && (!item.genre || item.genre === 'Telegram Cloud Music')) {
          item.genre = enriched.genre;
        }
        if (enriched.year) {
          item.year = enriched.year;
        }
        updatedAny = true;
        console.log(`[Metadata Enricher] Updated artwork & details for "${item.title}" by "${item.artist}"`);
      }
      await new Promise(r => setTimeout(r, 220));
    }
    if (updatedAny) {
      saveTracksDb();
    }
    isEnrichingArtwork = false;
  })().catch(() => {
    isEnrichingArtwork = false;
  });
}

function httpsGetJson(url: string, timeoutMs = 8000): Promise<{ statusCode: number; body: any }> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        agent: telegramHttpsAgent,
        headers: { 'User-Agent': 'curl/7.68.0' },
        timeout: timeoutMs,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw);
            resolve({ statusCode: res.statusCode || 200, body: parsed });
          } catch {
            resolve({ statusCode: res.statusCode || 500, body: { ok: false, raw } });
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
    });
    req.on('error', reject);
  });
}

async function resolveTelegramFilePath(fileId: string, forceFresh = false): Promise<string | null> {
  if (!fileId) return null;
  if (!forceFresh && filePathCache[fileId]) return filePathCache[fileId];
  if (tooBigFileIds.has(fileId)) return filePathCache[fileId] || null;

  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { statusCode, body } = await httpsGetJson(url, 8000);
      if (statusCode === 200 && body?.ok && body?.result?.file_path) {
        telegramTokenStatus = 'ok';
        filePathCache[fileId] = body.result.file_path;
        schedulePersistResolvedPaths();
        return body.result.file_path;
      }
      if (statusCode === 401) {
        telegramTokenStatus = 'unauthorized';
        break;
      }
      if (statusCode === 400 && String(body?.description || '').includes('file is too big')) {
        tooBigFileIds.add(fileId);
        schedulePersistResolvedPaths();
        return filePathCache[fileId] || null;
      }
      if (statusCode === 429 && body?.parameters?.retry_after) {
        await new Promise((r) => setTimeout(r, Math.min(5000, body.parameters.retry_after * 1000)));
        continue;
      }
      break;
    } catch {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }
  return filePathCache[fileId] || null;
}

const prewarmingSet = new Set<string>();

async function prewarmTrackCache(fileId: string, filePath?: string): Promise<void> {
  if (!fileId && !filePath) return;
  const key = fileId || filePath || '';
  if (prewarmingSet.has(key)) return;
  const cachedFilePath = getAudioCachePath(fileId, filePath);
  if (fs.existsSync(cachedFilePath)) return;

  prewarmingSet.add(key);
  let pathToUse = filePath;
  try {
    if (!pathToUse && fileId) {
      pathToUse = (await resolveTelegramFilePath(fileId)) || undefined;
    }
    if (!pathToUse) {
      prewarmingSet.delete(key);
      return;
    }
    await new Promise<void>((resolve) => {
      const telegramFileUrl = `https://api.telegram.org/file/bot${TELEGRAM_BOT_TOKEN}/${pathToUse}`;
      const tempPath = `${cachedFilePath}.prewarm.${Date.now()}`;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        prewarmingSet.delete(key);
        resolve();
      };
      const req = https.get(telegramFileUrl, { agent: telegramPrewarmAgent, timeout: 25000 }, (res) => {
        if (res.statusCode === 200) {
          const ws = fs.createWriteStream(tempPath);
          res.pipe(ws);
          ws.on('finish', () => {
            fs.rename(tempPath, cachedFilePath, (err) => {
              if (!err) {
                console.log(`[Pre-buffer Engine] Pre-buffered track to cache: ${pathToUse}`);
              }
              finish();
            });
          });
          ws.on('error', () => {
            try { fs.unlinkSync(tempPath); } catch {}
            finish();
          });
        } else {
          res.resume();
          finish();
        }
      });
      req.on('timeout', () => {
        req.destroy();
        try { fs.unlinkSync(tempPath); } catch {}
        finish();
      });
      req.on('error', () => {
        try { fs.unlinkSync(tempPath); } catch {}
        finish();
      });
    });
  } catch {
    prewarmingSet.delete(key);
  }
}

let isPrewarmingQueue = false;

function prewarmAllTracks() {
  if (isPrewarmingQueue) return;
  isPrewarmingQueue = true;
  setTimeout(async () => {
    try {
      // Warm only the newest 3 tracks sequentially on the low-priority agent so live playback never stalls
      for (const tr of dynamicTracks.slice(0, 3)) {
        if (tr.fileId) {
          await prewarmTrackCache(tr.fileId, tr.filePath);
        }
      }
    } finally {
      isPrewarmingQueue = false;
    }
  }, 1500);
}

let isFetchingUpdates = false;
let lastFetchTime = 0;
let lastTelegramSyncAt = 0;
let lastTelegramAddedCount = 0;

function isTelegramAudioMessage(msg: any): { audio: any; isAudio: boolean } {
  if (!msg) return { audio: null, isAudio: false };
  if (msg.audio) return { audio: msg.audio, isAudio: true };
  if (msg.voice) return { audio: msg.voice, isAudio: true };
  const doc = msg.document;
  if (!doc) return { audio: null, isAudio: false };
  const mime = String(doc.mime_type || '').toLowerCase();
  const fname = String(doc.file_name || '').toLowerCase();
  const isAudio =
    mime.startsWith('audio/') ||
    mime === 'application/ogg' ||
    mime === 'video/mp4' ||
    /\.(mp3|flac|wav|m4a|aac|ogg|opus|wma|mp4)$/i.test(fname);
  return { audio: isAudio ? doc : null, isAudio };
}

// O(1) track deduplication index so 10,000+ songs sync instantaneously
const trackByFileId = new Map<string, any>();
const trackByUniqueId = new Map<string, any>();
const trackByTitleArtist = new Map<string, any>();

function normTitleArtistKey(title: string, artist: string): string {
  const nt = (title || '').toLowerCase().trim();
  const na = (artist || '').toLowerCase().trim();
  if (!nt || nt === 'telegram audio' || nt.startsWith('track ')) return '';
  return `${nt}::${na}`;
}

function indexTrack(t: any) {
  if (!t) return;
  if (t.fileId) trackByFileId.set(t.fileId, t);
  if (t.fileUniqueId) trackByUniqueId.set(t.fileUniqueId, t);
  const ta = normTitleArtistKey(t.title, t.artist);
  if (ta && !trackByTitleArtist.has(ta)) trackByTitleArtist.set(ta, t);
}

function rebuildTrackIndex() {
  trackByFileId.clear();
  trackByUniqueId.clear();
  trackByTitleArtist.clear();
  for (const t of dynamicTracks) indexTrack(t);
}
rebuildTrackIndex();

function findExistingTrack(fileId: string, fileUniqueId: string, title: string, artist: string): any | null {
  if (fileId && trackByFileId.has(fileId)) return trackByFileId.get(fileId);
  if (fileUniqueId && trackByUniqueId.has(fileUniqueId)) return trackByUniqueId.get(fileUniqueId);
  const ta = normTitleArtistKey(title, artist);
  if (ta && trackByTitleArtist.has(ta)) return trackByTitleArtist.get(ta);
  return null;
}

function trackAlreadyExists(fileId: string, fileUniqueId: string, title: string, artist: string): boolean {
  return Boolean(findExistingTrack(fileId, fileUniqueId, title, artist));
}

async function verifyTelegramBot(customToken?: string): Promise<boolean> {
  const tokenToUse = customToken && /^\d+:[\w-]+$/.test(customToken) ? customToken : TELEGRAM_BOT_TOKEN;
  if (!tokenToUse) {
    telegramTokenStatus = 'unknown';
    lastTelegramSyncError = 'TELEGRAM_BOT_TOKEN is not configured on the server.';
    return false;
  }
  try {
    const { statusCode, body } = await httpsGetJson(`https://api.telegram.org/bot${tokenToUse}/getMe`, 7000);
    if (statusCode === 200 && body?.ok && body?.result) {
      telegramTokenStatus = 'ok';
      telegramBotUsername = body.result.username || telegramBotUsername;
      return true;
    }
    if (statusCode === 401) {
      telegramTokenStatus = 'unauthorized';
      lastTelegramSyncError = 'Telegram bot token was rejected (401 Unauthorized).';
      return false;
    }
    lastTelegramSyncError = body?.description || `Telegram getMe failed (HTTP ${statusCode}).`;
    return false;
  } catch (err: any) {
    lastTelegramSyncError = `Could not reach Telegram API: ${err?.message || 'network timeout'}`;
    return false;
  }
}

async function ingestTelegramAudioMessage(msg: any, midFallback?: number, insertFront = true): Promise<boolean> {
  const { audio, isAudio } = isTelegramAudioMessage(msg);
  if (!isAudio || !audio) return false;

  const fileId = audio.file_id;
  if (!fileId) return false;
  const fileUniqueId = audio.file_unique_id || '';

  const parsedDetails = parseTelegramAudioDetails(msg, audio, midFallback);
  const { title, artist, album, genre, year } = parsedDetails;
  const thumbFileId = audio.thumbnail?.file_id || audio.thumb?.file_id;

  const existing = findExistingTrack(fileId, fileUniqueId, title, artist);
  if (existing) {
    let enrichedExisting = false;
    // If Telegram message has a real thumbnail and stored track had a placeholder, upgrade picture!
    if (thumbFileId && isPlaceholderCover(existing.coverArt)) {
      existing.coverArt = `/api/telegram/image?file_id=${encodeURIComponent(thumbFileId)}`;
      enrichedExisting = true;
    }
    // Upgrade weak title/artist/album/genre if Telegram provides cleaner metadata
    if (
      (!existing.artist || existing.artist === 'Indie Artist') &&
      artist &&
      artist !== 'Indie Artist'
    ) {
      existing.artist = artist;
      enrichedExisting = true;
    }
    if (
      (!existing.album || existing.album === 'NOVA Private Library') &&
      album &&
      album !== 'NOVA Private Library'
    ) {
      existing.album = album;
      enrichedExisting = true;
    }
    if (
      (!existing.genre || existing.genre === 'Telegram Cloud Music') &&
      genre &&
      genre !== 'Telegram Cloud Music'
    ) {
      existing.genre = genre;
      enrichedExisting = true;
    }
    if (isPlaceholderCover(existing.coverArt)) {
      enqueueArtworkEnrichment(existing);
    }
    if (enrichedExisting) {
      saveTracksDb();
    }
    return false;
  }

  let mime = audio.mime_type || 'audio/mpeg';
  const lowerName = String(audio.file_name || '').toLowerCase();
  if (mime === 'audio/m4a' || mime === 'video/mp4' || lowerName.endsWith('.m4a') || lowerName.endsWith('.mp4')) {
    mime = 'audio/mp4';
  }
  fileMimeCache[fileId] = mime;

  let filePath = await resolveTelegramFilePath(fileId);
  if (!filePath) {
    filePath = '';
  } else {
    fileMimeCache[filePath] = mime;
  }

  const ext = (mime === 'audio/mp4' || lowerName.endsWith('.m4a')) ? 'm4a'
    : lowerName.endsWith('.flac') ? 'flac'
    : lowerName.endsWith('.wav') ? 'wav'
    : lowerName.endsWith('.ogg') || lowerName.endsWith('.opus') ? 'ogg'
    : 'mp3';

  const uniqueTrackId = `tg-${fileUniqueId || 'song-' + (msg.message_id || midFallback || Date.now()) || fileId.slice(-12)}`;
  const coverArt = thumbFileId
    ? `/api/telegram/image?file_id=${encodeURIComponent(thumbFileId)}`
    : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=800&auto=format&fit=crop&q=80';

  const audioUrl = filePath
    ? `/api/telegram/audio?file_id=${encodeURIComponent(fileId)}&path=${encodeURIComponent(filePath)}`
    : `/api/telegram/audio?file_id=${encodeURIComponent(fileId)}`;

  const msgDateSec = msg.forward_date || msg.forward_origin?.date || msg.date || Math.floor(Date.now() / 1000);
  const newTrack = {
    id: uniqueTrackId,
    fileId,
    fileUniqueId,
    filePath: filePath || undefined,
    title,
    artist,
    album,
    duration: audio.duration || 240,
    format: ext as any,
    coverArt,
    audioUrl,
    synthPreset: 'acoustic',
    genre,
    folder: `NOVA Private Library / ${artist}`,
    year,
    bitRate: ext === 'flac' ? 'Lossless FLAC (Telegram Cloud)' : '320 kbps (Telegram Cloud Master)',
    playCount: 0,
    isFavorite: false,
    dateAdded: msgDateSec * 1000,
    lyrics: [
      { time: 0, text: `♪ Now Playing ${title} by ${artist} ♪` }
    ]
  };

  if (insertFront) {
    dynamicTracks.unshift(newTrack);
  } else {
    dynamicTracks.push(newTrack);
  }
  indexTrack(newTrack);
  if (!thumbFileId) {
    enqueueArtworkEnrichment(newTrack);
  }
  console.log(`[Telegram Sync] Discovered new track: "${title}" by "${artist}" (album: "${album}", thumb: ${thumbFileId ? 'yes' : 'enriching'})`);
  prewarmTrackCache(fileId, filePath || undefined);
  return true;
}

// Helper: Query Telegram Bot API for new updates / files (read-only, never spams the channel)
async function fetchTelegramUpdates(customToken?: string, force = false): Promise<number> {
  const now = Date.now();
  if (!force && now - lastFetchTime < 60000) {
    return 0;
  }
  if (isFetchingUpdates) {
    return 0;
  }

  const tokenToUse = (customToken && !customToken.includes('8846538187') && !customToken.includes('8717270921')) ? customToken : TELEGRAM_BOT_TOKEN;
  if (!tokenToUse) {
    if (force) lastTelegramSyncError = 'TELEGRAM_BOT_TOKEN is not configured on the server.';
    return 0;
  }
  isFetchingUpdates = true;
  lastFetchTime = now;

  let addedCount = 0;
  try {
    const url = `https://api.telegram.org/bot${tokenToUse}/getUpdates?allowed_updates=["channel_post","message","edited_channel_post","edited_message"]&limit=100&offset=${lastTelegramUpdateId + 1}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    let res: any;
    try {
      res = await fetch(url, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }

    if (!res) return 0;
    const data = await res.json().catch(() => null) as any;
    if (!res.ok) {
      if (res.status === 401) {
        telegramTokenStatus = 'unauthorized';
        lastTelegramSyncError = 'Telegram bot token rejected (401 Unauthorized).';
      } else if (res.status === 409) {
        lastTelegramSyncError = 'Telegram webhook is active on this bot — getUpdates is blocked (409).';
      } else if (force) {
        lastTelegramSyncError = data?.description || `Telegram getUpdates failed (HTTP ${res.status}).`;
      }
      return 0;
    }

    telegramTokenStatus = 'ok';
    let updatesList: any[] = [];
    if (data?.ok && Array.isArray(data.result) && data.result.length > 0) {
      updatesList = data.result;
    } else {
      // Fallback: inspect latest 50 updates without advancing offset prematurely
      try {
        const fallbackUrl = `https://api.telegram.org/bot${tokenToUse}/getUpdates?allowed_updates=["channel_post","message","edited_channel_post","edited_message"]&limit=50&offset=-50`;
        const fbController = new AbortController();
        const fbTimer = setTimeout(() => fbController.abort(), 4500);
        try {
          const fbRes = await fetch(fallbackUrl, { signal: fbController.signal });
          if (fbRes.ok) {
            const fbData = await fbRes.json() as any;
            if (fbData.ok && Array.isArray(fbData.result)) {
              updatesList = fbData.result;
            }
          }
        } finally {
          clearTimeout(fbTimer);
        }
      } catch {}
    }

    if (updatesList.length > 0) {
      let hasUpdates = false;
      for (const item of updatesList) {
        if (item.update_id && item.update_id > lastTelegramUpdateId) {
          lastTelegramUpdateId = item.update_id;
          hasUpdates = true;
        }
        const msg = item.channel_post || item.message || item.edited_channel_post || item.edited_message;
        if (!msg) continue;
        if (msg.chat && String(msg.chat.id) === String(TELEGRAM_CHANNEL_ID) && typeof msg.message_id === 'number') {
          if (msg.message_id > lastRealMessageId) {
            lastRealMessageId = msg.message_id;
          }
        }
        const added = await ingestTelegramAudioMessage(msg, msg.message_id, true);
        if (added) {
          addedCount++;
          hasUpdates = true;
        }
      }
      if (hasUpdates) {
        saveTracksDb();
      }
      lastTelegramSyncAt = Date.now();
      if (addedCount > 0) {
        lastTelegramAddedCount = addedCount;
      }
    }
    if (lastTelegramSyncError && lastTelegramSyncError.includes('getUpdates')) {
      lastTelegramSyncError = null;
    }
  } catch (err: any) {
    if (err?.name !== 'AbortError' && !err?.message?.includes('aborted') && !err?.message?.includes('timeout')) {
      console.warn('Telegram updates check note:', err?.message || err);
      if (force) lastTelegramSyncError = `Telegram updates error: ${err?.message || err}`;
    }
  } finally {
    isFetchingUpdates = false;
  }
  return addedCount;
}

async function telegramPostJson(method: string, payload: Record<string, any>, timeoutMs = 8000): Promise<{ ok: boolean; status: number; data: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    return { ok: Boolean(res.ok && data?.ok), status: res.status, data };
  } catch (err: any) {
    return { ok: false, status: 0, data: { description: err?.message || 'network timeout' } };
  } finally {
    clearTimeout(timer);
  }
}

let isDeepScanning = false;
async function deepScanChannelVault(recentLimit?: number): Promise<{ addedCount: number; skippedAlreadyRunning?: boolean; error?: string | null; range?: string }> {
  if (isDeepScanning) {
    return { addedCount: 0, skippedAlreadyRunning: true, error: lastTelegramSyncError, range: lastTelegramScanRange };
  }
  if (!TELEGRAM_BOT_TOKEN) {
    const msg = 'TELEGRAM_BOT_TOKEN is not configured on the server.';
    lastTelegramSyncError = msg;
    return { addedCount: 0, error: msg };
  }

  isDeepScanning = true;
  const isRecent = Boolean(recentLimit && recentLimit > 0);
  console.log(`[Telegram Vault Scanner] Starting ${isRecent ? `recent (${recentLimit})` : 'full historical'} scan of channel...`);

  let addedCount = 0;
  let scanError: string | null = null;
  let rangeLabel = '';

  try {
    let tipId = Math.max(lastRealMessageId, 215);
    const ping = await telegramPostJson('sendMessage', {
      chat_id: TELEGRAM_CHANNEL_ID,
      text: 'sync_init',
      disable_notification: true,
    });

    if (ping.ok && ping.data?.result?.message_id) {
      telegramTokenStatus = 'ok';
      const pingId = Number(ping.data.result.message_id);
      botTempMessageIds.add(pingId);
      tipId = Math.max(1, pingId - 1);
      telegramPostJson('deleteMessage', { chat_id: TELEGRAM_CHANNEL_ID, message_id: pingId }).catch(() => {});
    } else if (ping.status === 401) {
      telegramTokenStatus = 'unauthorized';
      scanError = 'Telegram bot token rejected (401 Unauthorized).';
      lastTelegramSyncError = scanError;
      return { addedCount: 0, error: scanError };
    } else if (ping.status === 400 || ping.status === 403) {
      scanError = ping.data?.description || `Bot cannot access channel ${TELEGRAM_CHANNEL_ID} (HTTP ${ping.status}).`;
      lastTelegramSyncError = scanError;
      return { addedCount: 0, error: scanError };
    } else if (ping.status === 429) {
      const waitSec = Math.min(5, Number(ping.data?.parameters?.retry_after || 2));
      await new Promise(r => setTimeout(r, waitSec * 1000));
    }

    // Build candidate message IDs carefully so deleted bot pings/forwards never hide real songs
    const candidateIds: number[] = [];
    const seenCandidate = new Set<number>();
    const pushRange = (fromHigh: number, toLow: number) => {
      for (let mid = fromHigh; mid >= toLow && mid >= 1; mid--) {
        if (!botTempMessageIds.has(mid) && !seenCandidate.has(mid)) {
          seenCandidate.add(mid);
          candidateIds.push(mid);
        }
      }
    };

    if (isRecent) {
      const win = Math.max(40, recentLimit || 60);
      // 1) Always scan the newest channel tail to catch fresh uploads
      pushRange(tipId, Math.max(1, tipId - win));
      // 2) If previous scans created a deleted-ID gap above lastRealMessageId, also scan around lastRealMessageId
      if (lastRealMessageId > 0 && lastRealMessageId < tipId - win) {
        pushRange(Math.min(tipId - win - 1, lastRealMessageId + 40), Math.max(1, lastRealMessageId - 25));
      }
      // 3) Safety fallback: if lastRealMessageId is unknown and tipId is higher than 215, probe 260..190 too
      if (lastRealMessageId === 0 && tipId > 280) {
        pushRange(Math.min(tipId - win - 1, 280), 190);
      }
      rangeLabel = `#${tipId} → #${Math.max(1, tipId - win)}${lastRealMessageId > 0 && lastRealMessageId < tipId - win ? ` + #${lastRealMessageId}` : ''}`;
    } else {
      pushRange(tipId, 1);
      rangeLabel = `#${tipId} → #1`;
    }

    lastTelegramScanRange = rangeLabel;
    scanProgress = {
      active: true,
      mode: isRecent ? 'recent' : 'full',
      scanned: 0,
      total: candidateIds.length,
      found: 0,
      maxId: tipId,
      minId: candidateIds.length > 0 ? candidateIds[candidateIds.length - 1] : 1,
      startedAt: Date.now(),
    };

    console.log(`[Telegram Vault Scanner] Scanning ${candidateIds.length} candidate IDs (${rangeLabel})...`);
    let highestRealSeen = lastRealMessageId;
    let consecutive429 = 0;

    for (let i = 0; i < candidateIds.length; i++) {
      const mid = candidateIds[i];
      scanProgress.scanned = i + 1;

      let fwd = await telegramPostJson('forwardMessage', {
        chat_id: TELEGRAM_CHANNEL_ID,
        from_chat_id: TELEGRAM_CHANNEL_ID,
        message_id: mid,
        disable_notification: true,
      });

      if (!fwd.ok && fwd.status === 429) {
        consecutive429++;
        const waitSec = Math.min(8, Number(fwd.data?.parameters?.retry_after || 2));
        await new Promise(r => setTimeout(r, waitSec * 1000));
        fwd = await telegramPostJson('forwardMessage', {
          chat_id: TELEGRAM_CHANNEL_ID,
          from_chat_id: TELEGRAM_CHANNEL_ID,
          message_id: mid,
          disable_notification: true,
        });
        if (!fwd.ok && fwd.status === 429 && consecutive429 >= 3) {
          scanError = 'Telegram rate limit hit (429 Too Many Requests). Wait a minute and try again.';
          break;
        }
      } else if (fwd.ok) {
        consecutive429 = 0;
      } else if (fwd.status === 401) {
        telegramTokenStatus = 'unauthorized';
        scanError = 'Telegram bot token rejected (401 Unauthorized).';
        break;
      }

      if (fwd.ok && fwd.data?.result) {
        const msg = fwd.data.result;
        const tempMsgId = Number(msg.message_id);
        if (tempMsgId > 0) {
          botTempMessageIds.add(tempMsgId);
          telegramPostJson('deleteMessage', { chat_id: TELEGRAM_CHANNEL_ID, message_id: tempMsgId }).catch(() => {});
        }
        if (mid > highestRealSeen) {
          highestRealSeen = mid;
        }
        const added = await ingestTelegramAudioMessage(msg, mid, isRecent);
        if (added) {
          addedCount++;
          scanProgress.found = addedCount;
        }
      }

      // Pace gently to avoid Telegram 429 rate limits
      await new Promise(r => setTimeout(r, fwd.ok ? 80 : 35));
    }

    if (highestRealSeen > lastRealMessageId) {
      lastRealMessageId = highestRealSeen;
    }
    if (addedCount > 0 || highestRealSeen > 0) {
      saveTracksDb();
    }
    lastTelegramSyncAt = Date.now();
    lastTelegramAddedCount = addedCount;
    lastTelegramSyncError = scanError;
    console.log(`[Telegram Vault Scanner] Completed (${rangeLabel})! Added ${addedCount} new songs. Total dynamic tracks: ${dynamicTracks.length}`);
    return { addedCount, error: scanError, range: rangeLabel };
  } catch (err: any) {
    scanError = `Vault scan error: ${err?.message || err}`;
    lastTelegramSyncError = scanError;
    console.warn('[Telegram Vault Scanner] Error:', err);
    return { addedCount, error: scanError, range: rangeLabel };
  } finally {
    scanProgress.active = false;
    isDeepScanning = false;
  }
}

async function startServer() {
  const app = express();

  app.set('trust proxy', 1);

  const setSafeCorsHeaders = (req: Request, res: Response) => {
    const origin = req.headers.origin;
    if (origin && typeof origin === 'string') {
      const host = req.headers.host || '';
      const isTrusted =
        origin.includes(host) ||
        origin.endsWith('.run.app') ||
        origin.endsWith('.ai.studio') ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:') ||
        origin === 'capacitor://localhost' ||
        origin === 'https://localhost';
      if (isTrusted) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
      }
    }
    res.setHeader('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Range, Authorization, X-Admin-Token, X-Admin-Key, X-Device-Id');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
  };

  app.use((req, res, next) => {
    setSafeCorsHeaders(req, res);
    if (req.method === 'OPTIONS') {
      res.sendStatus(200);
      return;
    }
    next();
  });

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // Serve bundled acoustic master tracks with byte-range and audio/wav headers
  app.use('/audio', express.static(path.join(process.cwd(), 'public', 'audio'), {
    maxAge: '30d',
    immutable: true,
    setHeaders: (res, filePath) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Accept-Ranges', 'bytes');
      if (filePath.endsWith('.wav')) {
        res.setHeader('Content-Type', 'audio/wav');
      } else if (filePath.endsWith('.mp3')) {
        res.setHeader('Content-Type', 'audio/mpeg');
      } else if (filePath.endsWith('.m4a')) {
        res.setHeader('Content-Type', 'audio/mp4');
      }
    }
  }));

  // Serve custom user-uploaded files (album covers & audio tracks)
  app.use('/api/uploads', express.static(UPLOADS_DIR, {
    maxAge: '7d',
    immutable: true,
    setHeaders: (res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.setHeader('Access-Control-Expose-Headers', '*');
    }
  }));

  // Health check
  app.get('/api/health', (req: Request, res: Response) => {
    res.json({
      status: 'ok',
      channelId: TELEGRAM_CHANNEL_ID,
      trackCount: dynamicTracks.length,
      telegramTokenStatus
    });
  });

  // Manual or automatic deep vault synchronization endpoint (Admin only)
  app.get('/api/telegram/sync-vault', requireAdminAuth, (req: Request, res: Response) => {
    const mode = req.query.mode === 'full' ? undefined : 60;
    if (isDeepScanning) {
      res.json({
        success: true,
        alreadyRunning: true,
        mode: scanProgress.mode || (mode ? 'recent' : 'full'),
        message: 'A Telegram vault scan is already running.',
        currentTracks: dynamicTracks.length,
        scanProgress,
      });
      return;
    }
    if (!TELEGRAM_BOT_TOKEN) {
      lastTelegramSyncError = 'TELEGRAM_BOT_TOKEN is not configured on the server.';
      res.status(400).json({
        success: false,
        error: lastTelegramSyncError,
        currentTracks: dynamicTracks.length,
      });
      return;
    }
    deepScanChannelVault(mode).then(() => preCacheAllTracks()).catch(() => {});
    res.json({
      success: true,
      mode: mode ? 'recent' : 'full',
      message: mode ? 'Recent channel scan started in background' : 'Full Telegram vault scan started in background',
      currentTracks: dynamicTracks.length,
    });
  });

  app.get('/api/telegram/sync-status', requireAdminAuth, (_req: Request, res: Response) => {
    res.json({
      success: true,
      isDeepScanning,
      telegramTokenStatus,
      telegramBotUsername,
      lastTelegramSyncAt,
      lastTelegramAddedCount,
      lastTelegramSyncError,
      lastTelegramScanRange,
      lastRealMessageId,
      totalTracks: dynamicTracks.length,
      scanProgress,
    });
  });

  // Direct Download Source Code Zip Endpoint (Admin only)
  app.get(['/download/source', '/nova-player-source.zip', '/download/nova-player-source.zip'], requireAdminAuth, (req: Request, res: Response) => {
    const zipPath = path.join(process.cwd(), 'public', 'nova-player-source.zip');
    if (fs.existsSync(zipPath)) {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="nova-player-source.zip"');
      res.sendFile(zipPath);
    } else {
      res.status(404).send('Source code ZIP archive not found');
    }
  });

  // Announcements persistence (Supports special day banner with Image, Title, Text, and Link)
  const ANNOUNCEMENT_FILE = path.join(CACHE_DIR, 'announcement.json');
  interface AnnouncementData {
    title?: string;
    text: string;
    imageUrl?: string;
    videoUrl?: string;
    mediaType?: 'image' | 'video';
    linkUrl?: string;
    enabled: boolean;
    type: string;
    wishText?: string;
    eventDate?: string;
    themeColor?: string;
    updatedAt: number;
    isCustom?: boolean;
  }
  function getDailyDefaultAnnouncement(): AnnouncementData {
    const now = new Date();
    const dayIndex = now.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
    const days = [
      { day: 'Sunday', title: 'Sunday Acoustic & Soulful Unwind ✨', text: 'Live Day Event: Unwind with serene acoustic melodies, raw strings, and peaceful harmonies.', img: '/covers/choo-lo.jpg', color: '#f59e0b', wish: 'Have a peaceful and musical Sunday! ✨' },
      { day: 'Monday', title: 'Monday Momentum • Indie Discovery ✨', text: 'Live Day Event: Kickstart your new week with inspiring indie anthems and driving beats.', img: '/covers/nadaan-parinde.jpg', color: '#3b82f6', wish: 'Have an inspiring and energized Monday! ✨' },
      { day: 'Tuesday', title: 'Tuesday Romance • Cinematic Heartstrings ✨', text: 'Live Day Event: Immerse yourself in lush Bollywood romances, sweeping strings, and heartfelt poetry.', img: '/covers/raabta.jpg', color: '#ec4899', wish: 'Have a sweet and melodic Tuesday! ✨' },
      { day: 'Wednesday', title: 'Midweek Sufi & Spiritual Harmony ✨', text: 'Live Day Event: Discover mystic sarangi, divine harmonium, and soulful kalam.', img: '/covers/faasle.jpg', color: '#14b8a6', wish: 'Have a serene and harmonious Wednesday! ✨' },
      { day: 'Thursday', title: 'Thursday Retro Rewind • Golden Classics ✨', text: 'Live Day Event: Travel back with timeless retro funk, warm nostalgia, and unforgettable classics.', img: '/covers/come-and-get-your-love.jpg', color: '#f97316', wish: 'Have a nostalgic and groovy Thursday! ✨' },
      { day: 'Friday', title: 'Friday Rock Anthem & High Energy ✨', text: 'Live Day Event: Soaring guitar riffs, relentless rock rhythms, and anthems made for Friday night.', img: '/covers/black-star.jpg', color: '#10b981', wish: 'Have an electric and euphoric Friday! ✨' },
      { day: 'Saturday', title: 'Saturday Midnight Lo-Fi & Stargazing ✨', text: 'Live Day Event: Drift through relaxed ambient soundscapes, dreamy lo-fi keys, and contemplative night grooves.', img: '/covers/the-last-letter.jpg', color: '#6366f1', wish: 'Have a dreamy and relaxing Saturday! ✨' },
    ];
    const d = days[dayIndex] || days[1];
    return {
      title: d.title,
      text: d.text,
      imageUrl: d.img,
      videoUrl: '',
      mediaType: 'image',
      linkUrl: '',
      enabled: true,
      type: 'special',
      wishText: d.wish,
      eventDate: now.toISOString().slice(0, 10),
      themeColor: d.color,
      updatedAt: Date.now(),
      isCustom: false
    };
  }

  let currentAnnouncement: AnnouncementData = getDailyDefaultAnnouncement();

  // Members / Users settings persistence
  const MEMBERS_FILE = path.join(CACHE_DIR, 'members.json');
  interface MemberUser {
    id: string;
    name: string;
    email: string;
    role: 'owner' | 'admin' | 'editor';
    status: 'active' | 'suspended';
    lastActive: number;
  }
  let currentMembers: MemberUser[] = [
    {
      id: 'usr-1',
      name: 'Sourav Phukan',
      email: 'souravphukan36@gmail.com',
      role: 'owner',
      status: 'active',
      lastActive: Date.now()
    },
    {
      id: 'usr-2',
      name: 'Nova Guest Curator',
      email: 'curator@novaplayer.app',
      role: 'editor',
      status: 'active',
      lastActive: Date.now() - 3600000
    }
  ];

  try {
    if (fs.existsSync(MEMBERS_FILE)) {
      currentMembers = JSON.parse(fs.readFileSync(MEMBERS_FILE, 'utf-8'));
    }
  } catch {}

  try {
    if (fs.existsSync(ANNOUNCEMENT_FILE)) {
      currentAnnouncement = JSON.parse(fs.readFileSync(ANNOUNCEMENT_FILE, 'utf-8'));
    }
  } catch {}

  // ========================================================
  // PRIVATE MEMBER ACCESS, FIREBASE TOKEN VERIFICATION & GMAIL SMTP
  // ========================================================
  const ADMIN_MASTER_PASSWORD = (process.env.ADMIN_STUDIO_PASSWORD || '').trim();
  const ADMIN_PIN = (process.env.ADMIN_STUDIO_PIN || process.env.NOVA_ADMIN_PIN || '').trim();
  const SESSION_SECRET = (
    process.env.SESSION_SECRET ||
    process.env.ADMIN_TOKEN_SECRET ||
    crypto.randomBytes(32).toString('hex')
  ).trim();
  const SESSION_COOKIE_NAME = 'nova_session';
  const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  const MEMBERS_REGISTRY_FILE = path.join(CACHE_DIR, 'members_registry.json');

  interface RegistryMember {
    id: string;
    name: string;
    email: string;
    phone?: string;
    status: 'active' | 'blocked';
    codeHash: string;
    codeSalt: string;
    codeHint: string;
    codeVersion: number;
    boundDeviceId: string | null;
    boundDeviceLabel: string | null;
    deviceBoundAt: number | null;
    lastLoginAt: number | null;
    emailStatus: 'sent' | 'failed' | 'pending' | 'not_configured';
    emailSentAt: number | null;
    requestId?: string | null;
    createdAtMs: number;
    updatedAtMs: number;
  }

  let memberRegistry: Record<string, RegistryMember> = {};
  try {
    if (fs.existsSync(MEMBERS_REGISTRY_FILE)) {
      memberRegistry = JSON.parse(fs.readFileSync(MEMBERS_REGISTRY_FILE, 'utf-8')) || {};
    }
  } catch {
    memberRegistry = {};
  }

  function saveMemberRegistry() {
    try {
      fs.writeFileSync(MEMBERS_REGISTRY_FILE, JSON.stringify(memberRegistry, null, 2), 'utf-8');
    } catch (e) {
      console.warn('[Member Registry] Save warning:', e);
    }
  }

  function sanitizeMemberForAdmin(m: RegistryMember) {
    return {
      id: m.id,
      name: m.name,
      email: m.email,
      phone: m.phone || '',
      status: m.status,
      codeHint: m.codeHint,
      codeVersion: m.codeVersion,
      boundDeviceId: m.boundDeviceId,
      boundDeviceLabel: m.boundDeviceLabel,
      deviceBoundAt: m.deviceBoundAt,
      lastLoginAt: m.lastLoginAt,
      emailStatus: m.emailStatus,
      emailSentAt: m.emailSentAt,
      requestId: m.requestId || null,
      createdAtMs: m.createdAtMs,
      updatedAtMs: m.updatedAtMs,
    };
  }

  function findMemberByEmail(email: string): RegistryMember | null {
    const clean = email.trim().toLowerCase();
    return Object.values(memberRegistry).find((m) => m.email === clean) || null;
  }

  function normalizeAccessCode(raw: string): string {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function generateAccessCode(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.randomBytes(8);
    let chars = '';
    for (let i = 0; i < 8; i++) {
      chars += alphabet[bytes[i] % alphabet.length];
    }
    return `NOVA-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
  }

  function hashAccessCode(code: string, salt?: string): { hash: string; salt: string } {
    const usedSalt = salt || crypto.randomBytes(16).toString('hex');
    const normalized = normalizeAccessCode(code);
    const derived = crypto.scryptSync(normalized, usedSalt, 32).toString('hex');
    return { hash: derived, salt: usedSalt };
  }

  function verifyAccessCodeHash(code: string, salt: string, expectedHash: string): boolean {
    if (!code || !salt || !expectedHash) return false;
    try {
      const { hash } = hashAccessCode(code, salt);
      const a = Buffer.from(hash, 'hex');
      const b = Buffer.from(expectedHash, 'hex');
      if (a.length !== b.length) return false;
      return crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  }

  function maskAccessCode(code: string): string {
    const norm = normalizeAccessCode(code);
    const tail = norm.slice(-4);
    return `NOVA-••••-${tail}`;
  }

  function safeEquals(a: string, b: string): boolean {
    if (!a || !b) return false;
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
  }

  function isGmailSmtpConfigured(): boolean {
    const user = (process.env.GMAIL_USER || '').trim();
    const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
    return Boolean(user && pass);
  }

  function escapeHtml(str: string): string {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function sendAccessCodeEmail(params: {
    toEmail: string;
    toName: string;
    code: string;
    appUrl: string;
    isRegenerated?: boolean;
  }): Promise<'sent' | 'failed' | 'not_configured'> {
    const user = (process.env.GMAIL_USER || '').trim();
    const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
    if (!user || !pass) return 'not_configured';

    try {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user, pass },
      });

      const safeName = escapeHtml(params.toName || 'Friend');
      const safeCode = escapeHtml(params.code);
      const safeUrl = escapeHtml(params.appUrl);
      const subject = params.isRegenerated
        ? 'Your new NOVA Player access code'
        : 'Your NOVA Player access code';

      const textBody = [
        `Hi ${params.toName || 'Friend'},`,
        '',
        params.isRegenerated
          ? 'Your NOVA Player access code has been updated. Please use the new code below to sign in:'
          : 'Your request for NOVA Player has been approved. Use the email and code below to sign in:',
        '',
        `Access Code: ${params.code}`,
        `Email: ${params.toEmail}`,
        `App Link: ${params.appUrl}`,
        '',
        'Note: This code works on 1 device only. Please keep it private.',
        '',
        'Thanks,',
        'NOVA Player',
      ].join('\n');

      const htmlBody = `
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;background:#ffffff;padding:24px 16px;line-height:1.6;">
          <div style="max-width:480px;margin:0 auto;border:1px solid #e5e7eb;border-radius:12px;padding:24px;">
            <p style="margin:0 0 12px;font-size:15px;">Hi ${safeName},</p>
            <p style="margin:0 0 18px;font-size:14px;color:#374151;">
              ${params.isRegenerated ? 'Your NOVA Player access code has been updated. Please use the new code below to sign in (your old code no longer works).' : 'Your request to join NOVA Player has been approved. Use your registered email and the access code below to sign in.'}
            </p>
            <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:16px;text-align:center;margin:0 0 18px;">
              <div style="font-size:12px;color:#6b7280;margin-bottom:4px;">Access Code</div>
              <div style="font-family:'SFMono-Regular',Consolas,monospace;font-size:22px;font-weight:700;letter-spacing:0.08em;color:#111827;">${safeCode}</div>
            </div>
            <p style="margin:0 0 16px;font-size:13px;color:#4b5563;">
              <strong>1-device rule:</strong> This code locks to the first phone or browser you sign in from. Please do not share it.
            </p>
            <p style="margin:0 0 20px;font-size:13px;color:#374151;">
              App link: <a href="${safeUrl}" style="color:#4f46e5;text-decoration:underline;">${safeUrl}</a>
            </p>
            <p style="margin:0;font-size:12px;color:#6b7280;border-top:1px solid #f3f4f6;padding-top:14px;">
              Sent to ${escapeHtml(params.toEmail)} from NOVA Player. If this was in Spam, please mark it "Not spam".
            </p>
          </div>
        </div>
      `;

      await transporter.sendMail({
        from: `"NOVA Player" <${user}>`,
        replyTo: user,
        to: params.toEmail,
        subject,
        text: textBody,
        html: htmlBody,
      });
      return 'sent';
    } catch (err) {
      console.error('[Gmail SMTP] Failed to send access code email:', (err as any)?.message || err);
      return 'failed';
    }
  }

  // Firebase ID token verification via Google public x509 certificates (no IAM needed)
  let cachedGoogleCerts: Record<string, string> = {};
  let cachedGoogleCertsExpiry = 0;

  async function getGooglePublicCerts(): Promise<Record<string, string>> {
    if (Date.now() < cachedGoogleCertsExpiry && Object.keys(cachedGoogleCerts).length > 0) {
      return cachedGoogleCerts;
    }
    return new Promise((resolve, reject) => {
      https.get(
        'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
        { timeout: 6000 },
        (resp) => {
          let data = '';
          resp.on('data', (chunk) => (data += chunk));
          resp.on('end', () => {
            try {
              const parsed = JSON.parse(data) as Record<string, string>;
              const cc = String(resp.headers['cache-control'] || '');
              const m = cc.match(/max-age=(\d+)/);
              const maxAgeSec = m ? Math.max(300, parseInt(m[1], 10)) : 3600;
              cachedGoogleCerts = parsed;
              cachedGoogleCertsExpiry = Date.now() + maxAgeSec * 1000;
              resolve(parsed);
            } catch (e) {
              reject(e);
            }
          });
        }
      ).on('error', reject);
    });
  }

  interface VerifiedFirebaseUser {
    uid: string;
    email: string;
    name: string;
    emailVerified: boolean;
  }

  async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser | null> {
    if (!idToken || typeof idToken !== 'string') return null;
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf-8'));
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8'));
      if (header?.alg !== 'RS256' || !header?.kid) return null;

      const certs = await getGooglePublicCerts();
      const cert = certs[header.kid];
      if (!cert) return null;

      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${parts[0]}.${parts[1]}`);
      verifier.end();
      const sigValid = verifier.verify(cert, Buffer.from(parts[2], 'base64url'));
      if (!sigValid) return null;

      const nowSec = Math.floor(Date.now() / 1000);
      if (payload.aud !== FIREBASE_PROJECT_ID) return null;
      if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
      if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
      if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
      if (!payload.sub || typeof payload.sub !== 'string') return null;

      const email = String(payload.email || '').trim().toLowerCase();
      return {
        uid: payload.sub,
        email,
        name: String(payload.name || email.split('@')[0] || 'Admin'),
        emailVerified: payload.email_verified === true,
      };
    } catch {
      return null;
    }
  }

  interface SessionPayload {
    role: 'member' | 'admin';
    sub: string;
    email: string;
    name: string;
    codeVersion?: number;
    deviceId?: string;
    exp: number;
  }

  function signSessionToken(payload: Omit<SessionPayload, 'exp'>, ttlMs = SESSION_MAX_AGE_MS): string {
    const full: SessionPayload = { ...payload, exp: Date.now() + ttlMs };
    const encoded = Buffer.from(JSON.stringify(full)).toString('base64url');
    const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    return `nv1.${encoded}.${sig}`;
  }

  function verifySessionToken(token: string): SessionPayload | null {
    if (!token || !token.startsWith('nv1.')) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [, encoded, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    if (!safeEquals(sig, expectedSig)) return null;
    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
      if (!payload || typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;
      if (payload.role !== 'member' && payload.role !== 'admin') return null;
      if (payload.role === 'member') {
        const member = memberRegistry[payload.sub];
        if (!member || member.status !== 'active') return null;
        if (member.codeVersion !== payload.codeVersion) return null;
        if (!member.boundDeviceId || member.boundDeviceId !== payload.deviceId) return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  function parseCookies(req: Request): Record<string, string> {
    const header = req.headers.cookie;
    const result: Record<string, string> = {};
    if (!header) return result;
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
    return result;
  }

  function isHttpsRequest(req: Request): boolean {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    return req.secure || proto === 'https';
  }

  function setSessionCookie(req: Request, res: Response, token: string) {
    const maxAgeSec = Math.floor(SESSION_MAX_AGE_MS / 1000);
    const secure = isHttpsRequest(req);
    const attrs = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      `Max-Age=${maxAgeSec}`,
      'HttpOnly',
      secure ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (secure) {
      attrs.push('Secure', 'Partitioned');
    }
    res.setHeader('Set-Cookie', attrs.join('; '));
  }

  function clearSessionCookie(req: Request, res: Response) {
    const secure = isHttpsRequest(req);
    const attrs = [
      `${SESSION_COOKIE_NAME}=`,
      'Path=/',
      'Max-Age=0',
      'HttpOnly',
      secure ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (secure) {
      attrs.push('Secure', 'Partitioned');
    }
    res.setHeader('Set-Cookie', attrs.join('; '));
  }

  function extractBearerOrHeaderToken(req: Request): string {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    if (req.headers['x-admin-token']) return String(req.headers['x-admin-token']).trim();
    if (req.headers['x-admin-key']) return String(req.headers['x-admin-key']).trim();
    if (req.query.admin_token) return String(req.query.admin_token).trim();
    return '';
  }

  function extractSessionFromRequest(req: Request): SessionPayload | null {
    const bearer = extractBearerOrHeaderToken(req);
    if (bearer && bearer.startsWith('nv1.')) {
      const s = verifySessionToken(bearer);
      if (s) return s;
    }
    const queryToken = typeof req.query.st === 'string' ? req.query.st.trim() : '';
    if (queryToken && queryToken.startsWith('nv1.')) {
      const s = verifySessionToken(queryToken);
      if (s) return s;
    }
    const cookies = parseCookies(req);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken) {
      return verifySessionToken(cookieToken);
    }
    return null;
  }

  function isConfiguredAdminSecret(token: string): boolean {
    if (!token) return false;
    if (ADMIN_MASTER_PASSWORD && safeEquals(token, ADMIN_MASTER_PASSWORD)) return true;
    if (ADMIN_PIN && safeEquals(token, ADMIN_PIN)) return true;
    return false;
  }

  async function resolveAdminIdentity(req: Request): Promise<{ email: string; name: string; uid: string } | null> {
    const session = extractSessionFromRequest(req);
    if (session && session.role === 'admin') {
      return { email: session.email, name: session.name, uid: session.sub };
    }
    const token = extractBearerOrHeaderToken(req);
    if (isConfiguredAdminSecret(token)) {
      return { email: ADMIN_OWNER_EMAIL, name: 'Sourav Phukan', uid: 'owner-secret' };
    }
    if (token && token.split('.').length === 3) {
      const fbUser = await verifyFirebaseIdToken(token);
      if (fbUser && fbUser.emailVerified && fbUser.email === ADMIN_OWNER_EMAIL) {
        return { email: fbUser.email, name: fbUser.name, uid: fbUser.uid };
      }
    }
    return null;
  }

  async function requireAdminAuth(req: Request, res: Response, next: () => void) {
    try {
      const admin = await resolveAdminIdentity(req);
      if (admin) {
        (req as any).adminIdentity = admin;
        next();
        return;
      }
    } catch {}
    res.status(401).json({
      success: false,
      error: 'Unauthorized: Verified Admin session is required.',
    });
  }

  function requireMemberOrAdminSession(req: Request, res: Response, next: () => void) {
    const session = extractSessionFromRequest(req);
    if (session) {
      (req as any).novaSession = session;
      next();
      return;
    }
    const token = extractBearerOrHeaderToken(req);
    if (isConfiguredAdminSecret(token)) {
      next();
      return;
    }
    res.status(401).json({
      success: false,
      error: 'Private Access Required: Please sign in with your approved NOVA access code.',
    });
  }

  function resolveAppBaseUrl(req: Request): string {
    const envUrl = (process.env.APP_URL || '').trim();
    if (envUrl && envUrl.startsWith('http')) return envUrl.replace(/\/$/, '');
    const proto = isHttpsRequest(req) ? 'https' : 'http';
    const host = req.headers.host || 'localhost:3000';
    return `${proto}://${host}`;
  }

  // ---- Member & Admin Session Endpoints ----

  app.get('/api/auth/session', (req: Request, res: Response) => {
    const session = extractSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ authenticated: false, error: 'No active session' });
      return;
    }
    res.json({
      authenticated: true,
      role: session.role,
      user: {
        id: session.sub,
        name: session.name,
        email: session.email,
        role: session.role,
      },
    });
  });

  app.post('/api/auth/member-login', (req: Request, res: Response) => {
    const { email, code, deviceId, deviceLabel } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim();
    const cleanDeviceId = String(deviceId || req.headers['x-device-id'] || '').trim().slice(0, 128);
    const cleanDeviceLabel = String(deviceLabel || 'Unknown Device').trim().slice(0, 120);

    if (!cleanEmail || !cleanCode) {
      res.status(400).json({ success: false, error: 'Email and Access Code are required.' });
      return;
    }
    if (!cleanDeviceId || cleanDeviceId.length < 8) {
      res.status(400).json({ success: false, error: 'Valid device identifier is required.' });
      return;
    }

    const member = findMemberByEmail(cleanEmail);
    if (!member) {
      res.status(401).json({ success: false, error: 'No approved member found for this email. Please request access first.' });
      return;
    }
    if (member.status !== 'active') {
      res.status(403).json({ success: false, error: 'Your access has been blocked by the admin.' });
      return;
    }

    const valid = verifyAccessCodeHash(cleanCode, member.codeSalt, member.codeHash);
    if (!valid) {
      res.status(401).json({ success: false, error: 'Invalid access code. Please check your email for the latest code.' });
      return;
    }

    // Strict 1-device lock
    if (member.boundDeviceId && member.boundDeviceId !== cleanDeviceId) {
      res.status(403).json({
        success: false,
        code: 'DEVICE_LOCKED',
        error: `This code is already locked to another device (${member.boundDeviceLabel || 'Registered Device'}). Ask the admin to Reset Device if you changed phones.`,
      });
      return;
    }

    const now = Date.now();
    if (!member.boundDeviceId) {
      member.boundDeviceId = cleanDeviceId;
      member.boundDeviceLabel = cleanDeviceLabel;
      member.deviceBoundAt = now;
    }
    member.lastLoginAt = now;
    member.updatedAtMs = now;
    saveMemberRegistry();

    const token = signSessionToken({
      role: 'member',
      sub: member.id,
      email: member.email,
      name: member.name,
      codeVersion: member.codeVersion,
      deviceId: cleanDeviceId,
    });
    setSessionCookie(req, res, token);

    res.json({
      success: true,
      authenticated: true,
      role: 'member',
      token,
      user: {
        id: member.id,
        name: member.name,
        email: member.email,
        role: 'member',
        deviceLabel: member.boundDeviceLabel,
      },
    });
  });

  app.post('/api/auth/admin-session', async (req: Request, res: Response) => {
    const idToken = String(req.body?.idToken || extractBearerOrHeaderToken(req) || '').trim();
    if (!idToken) {
      res.status(400).json({ success: false, error: 'Firebase ID token is required.' });
      return;
    }
    const fbUser = await verifyFirebaseIdToken(idToken);
    if (!fbUser || !fbUser.emailVerified || fbUser.email !== ADMIN_OWNER_EMAIL) {
      res.status(403).json({
        success: false,
        error: 'Only the verified owner account can sign in as Admin.',
      });
      return;
    }
    const token = signSessionToken({
      role: 'admin',
      sub: fbUser.uid,
      email: fbUser.email,
      name: fbUser.name,
    });
    setSessionCookie(req, res, token);
    res.json({
      success: true,
      authenticated: true,
      role: 'admin',
      token,
      user: {
        id: fbUser.uid,
        name: fbUser.name,
        email: fbUser.email,
        role: 'admin',
      },
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  // Admin password/PIN login (only active if ADMIN_STUDIO_PASSWORD or ADMIN_STUDIO_PIN env secrets are configured)
  app.post('/api/admin/login', (req: Request, res: Response) => {
    const { pin, password } = req.body || {};
    const input = String(password || pin || '').trim();
    if (!ADMIN_MASTER_PASSWORD && !ADMIN_PIN) {
      res.status(403).json({
        success: false,
        authorized: false,
        error: 'Password/PIN login is not configured. Please use Sign in with Google.',
      });
      return;
    }
    if (isConfiguredAdminSecret(input)) {
      const token = signSessionToken({
        role: 'admin',
        sub: 'owner-secret',
        email: ADMIN_OWNER_EMAIL,
        name: 'Sourav Phukan',
      });
      setSessionCookie(req, res, token);
      res.json({
        success: true,
        authorized: true,
        role: 'admin',
        token,
      });
    } else {
      res.status(401).json({ success: false, authorized: false, error: 'Incorrect Password or PIN' });
    }
  });

  // ---- Admin Private Member Access Management Endpoints ----

  app.get('/api/admin/access/email-status', requireAdminAuth, (_req: Request, res: Response) => {
    res.json({
      success: true,
      configured: isGmailSmtpConfigured(),
      senderHint: isGmailSmtpConfigured() ? (process.env.GMAIL_USER || '').trim() : null,
    });
  });

  app.get('/api/admin/access/registry', requireAdminAuth, (_req: Request, res: Response) => {
    res.json({
      success: true,
      members: Object.values(memberRegistry).map(sanitizeMemberForAdmin),
    });
  });

  app.post('/api/admin/access/sync', requireAdminAuth, (req: Request, res: Response) => {
    const incoming = Array.isArray(req.body?.members) ? req.body.members : [];
    const incomingIds = new Set<string>();
    for (const raw of incoming) {
      if (!raw?.id || !raw?.email || !raw?.codeHash || !raw?.codeSalt) continue;
      const id = String(raw.id);
      incomingIds.add(id);
      const existing = memberRegistry[id];
      const incomingVersion = Number(raw.codeVersion || 1);
      const incomingUpdated = Number(raw.updatedAtMs || Date.now());

      if (!existing) {
        memberRegistry[id] = {
          id,
          name: String(raw.name || 'Member').slice(0, 100),
          email: String(raw.email).trim().toLowerCase().slice(0, 160),
          phone: raw.phone ? String(raw.phone).slice(0, 30) : '',
          status: raw.status === 'blocked' ? 'blocked' : 'active',
          codeHash: String(raw.codeHash),
          codeSalt: String(raw.codeSalt),
          codeHint: String(raw.codeHint || 'NOVA-••••'),
          codeVersion: incomingVersion,
          boundDeviceId: raw.boundDeviceId ? String(raw.boundDeviceId) : null,
          boundDeviceLabel: raw.boundDeviceLabel ? String(raw.boundDeviceLabel) : null,
          deviceBoundAt: typeof raw.deviceBoundAt === 'number' ? raw.deviceBoundAt : null,
          lastLoginAt: typeof raw.lastLoginAt === 'number' ? raw.lastLoginAt : null,
          emailStatus: ['sent', 'failed', 'pending', 'not_configured'].includes(raw.emailStatus)
            ? raw.emailStatus
            : 'pending',
          emailSentAt: typeof raw.emailSentAt === 'number' ? raw.emailSentAt : null,
          requestId: raw.requestId ? String(raw.requestId) : null,
          createdAtMs: Number(raw.createdAtMs || Date.now()),
          updatedAtMs: incomingUpdated,
        };
      } else if (incomingVersion > existing.codeVersion || incomingUpdated > existing.updatedAtMs) {
        const versionChanged = incomingVersion !== existing.codeVersion;
        memberRegistry[id] = {
          ...existing,
          name: String(raw.name || existing.name).slice(0, 100),
          email: String(raw.email || existing.email).trim().toLowerCase().slice(0, 160),
          phone: raw.phone !== undefined ? String(raw.phone || '').slice(0, 30) : existing.phone,
          status: raw.status === 'blocked' ? 'blocked' : 'active',
          codeHash: String(raw.codeHash),
          codeSalt: String(raw.codeSalt),
          codeHint: String(raw.codeHint || existing.codeHint),
          codeVersion: incomingVersion,
          boundDeviceId: versionChanged ? (raw.boundDeviceId || null) : (existing.boundDeviceId || raw.boundDeviceId || null),
          boundDeviceLabel: versionChanged ? (raw.boundDeviceLabel || null) : (existing.boundDeviceLabel || raw.boundDeviceLabel || null),
          deviceBoundAt: versionChanged ? (raw.deviceBoundAt || null) : (existing.deviceBoundAt || raw.deviceBoundAt || null),
          lastLoginAt: Math.max(existing.lastLoginAt || 0, Number(raw.lastLoginAt || 0)) || null,
          emailStatus: ['sent', 'failed', 'pending', 'not_configured'].includes(raw.emailStatus)
            ? raw.emailStatus
            : existing.emailStatus,
          emailSentAt: Math.max(existing.emailSentAt || 0, Number(raw.emailSentAt || 0)) || null,
          updatedAtMs: Math.max(existing.updatedAtMs, incomingUpdated),
        };
      }
    }
    saveMemberRegistry();
    res.json({
      success: true,
      members: Object.values(memberRegistry).map(sanitizeMemberForAdmin),
    });
  });

  app.post('/api/admin/access/approve', requireAdminAuth, async (req: Request, res: Response) => {
    const { requestId, name, email, phone } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || cleanEmail.split('@')[0] || 'Friend').trim().slice(0, 100);
    const cleanPhone = String(phone || '').trim().slice(0, 30);

    if (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      res.status(400).json({ success: false, error: 'A valid email address is required.' });
      return;
    }

    const existing = findMemberByEmail(cleanEmail);
    const memberId = existing ? existing.id : `mem_${crypto.randomBytes(8).toString('hex')}`;
    const codeVersion = existing ? existing.codeVersion + 1 : 1;
    const rawCode = generateAccessCode();
    const { hash, salt } = hashAccessCode(rawCode);
    const hint = maskAccessCode(rawCode);

    const emailStatus = await sendAccessCodeEmail({
      toEmail: cleanEmail,
      toName: cleanName,
      code: rawCode,
      appUrl: resolveAppBaseUrl(req),
      isRegenerated: Boolean(existing),
    });
    const now = Date.now();

    memberRegistry[memberId] = {
      id: memberId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      status: 'active',
      codeHash: hash,
      codeSalt: salt,
      codeHint: hint,
      codeVersion,
      boundDeviceId: null,
      boundDeviceLabel: null,
      deviceBoundAt: null,
      lastLoginAt: existing?.lastLoginAt || null,
      emailStatus,
      emailSentAt: emailStatus === 'sent' ? now : (existing?.emailSentAt || null),
      requestId: requestId ? String(requestId) : (existing?.requestId || null),
      createdAtMs: existing?.createdAtMs || now,
      updatedAtMs: now,
    };
    saveMemberRegistry();

    res.json({
      success: true,
      member: {
        ...sanitizeMemberForAdmin(memberRegistry[memberId]),
        codeHash: hash,
        codeSalt: salt,
      },
      emailStatus,
      // Only return one-time plaintext code when SMTP email wasn't delivered so Admin can copy/share manually
      manualCode: emailStatus === 'sent' ? null : rawCode,
    });
  });

  app.post('/api/admin/access/regenerate', requireAdminAuth, async (req: Request, res: Response) => {
    const { memberId, email, name } = req.body || {};
    let member = memberId ? memberRegistry[String(memberId)] : null;
    if (!member && email) member = findMemberByEmail(String(email));
    if (!member) {
      res.status(404).json({ success: false, error: 'Member not found in server registry. Please sync members first.' });
      return;
    }

    const rawCode = generateAccessCode();
    const { hash, salt } = hashAccessCode(rawCode);
    const hint = maskAccessCode(rawCode);
    const emailStatus = await sendAccessCodeEmail({
      toEmail: member.email,
      toName: String(name || member.name),
      code: rawCode,
      appUrl: resolveAppBaseUrl(req),
      isRegenerated: true,
    });
    const now = Date.now();

    member.codeHash = hash;
    member.codeSalt = salt;
    member.codeHint = hint;
    member.codeVersion += 1;
    member.boundDeviceId = null;
    member.boundDeviceLabel = null;
    member.deviceBoundAt = null;
    member.emailStatus = emailStatus;
    if (emailStatus === 'sent') member.emailSentAt = now;
    member.updatedAtMs = now;
    saveMemberRegistry();

    res.json({
      success: true,
      member: {
        ...sanitizeMemberForAdmin(member),
        codeHash: hash,
        codeSalt: salt,
      },
      emailStatus,
      manualCode: emailStatus === 'sent' ? null : rawCode,
    });
  });

  app.post('/api/admin/access/reset-device', requireAdminAuth, (req: Request, res: Response) => {
    const { memberId } = req.body || {};
    const member = memberId ? memberRegistry[String(memberId)] : null;
    if (!member) {
      res.status(404).json({ success: false, error: 'Member not found.' });
      return;
    }
    member.boundDeviceId = null;
    member.boundDeviceLabel = null;
    member.deviceBoundAt = null;
    member.codeVersion += 1;
    member.updatedAtMs = Date.now();
    saveMemberRegistry();
    res.json({
      success: true,
      member: {
        ...sanitizeMemberForAdmin(member),
        codeHash: member.codeHash,
        codeSalt: member.codeSalt,
      },
    });
  });

  app.post('/api/admin/access/set-status', requireAdminAuth, (req: Request, res: Response) => {
    const { memberId, status } = req.body || {};
    const member = memberId ? memberRegistry[String(memberId)] : null;
    if (!member) {
      res.status(404).json({ success: false, error: 'Member not found.' });
      return;
    }
    if (status !== 'active' && status !== 'blocked') {
      res.status(400).json({ success: false, error: 'Status must be active or blocked.' });
      return;
    }
    member.status = status;
    if (status === 'blocked') {
      member.codeVersion += 1;
    }
    member.updatedAtMs = Date.now();
    saveMemberRegistry();
    res.json({
      success: true,
      member: {
        ...sanitizeMemberForAdmin(member),
        codeHash: member.codeHash,
        codeSalt: member.codeSalt,
      },
    });
  });

  app.delete('/api/admin/access/member/:id', requireAdminAuth, (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (memberRegistry[id]) {
      delete memberRegistry[id];
      saveMemberRegistry();
    }
    res.json({ success: true });
  });

  // 1. Get all tracks from Telegram bot channel (protected for approved members & admin)
  app.get(['/api/telegram/tracks', '/api/tracks'], requireMemberOrAdminSession, async (req: Request, res: Response) => {
    const session = (req as any).novaSession as SessionPayload | undefined;
    const isAdminReq = Boolean(
      (req.query.admin === 'true' || req.query.all === 'true') &&
      ((session && session.role === 'admin') || isConfiguredAdminSecret(extractBearerOrHeaderToken(req)))
    );

    // Read-only Telegram updates check in background (zero channel spam)
    fetchTelegramUpdates().catch(() => {});
    // Warm top uncached tracks sequentially on low-priority agent so live playback stays instant
    prewarmAllTracks();

    // Map through dynamicTracks and apply any custom overrides with direct path optimization
    let finalizedTracks = dynamicTracks.map(t => {
      const track = applyTrackOverrides(t);
      if (track.fileId && typeof track.audioUrl === 'string' && track.audioUrl.startsWith('https://api.telegram.org/file/bot')) {
        track.audioUrl = `/api/telegram/audio?file_id=${encodeURIComponent(track.fileId)}`;
      }
      const p = track.filePath || (track.fileId && filePathCache[track.fileId]);
      if (p && track.audioUrl && track.audioUrl.startsWith('/api/telegram/audio') && !track.audioUrl.includes('path=')) {
        track.audioUrl = `${track.audioUrl}&path=${encodeURIComponent(p)}`;
      }
      return track;
    });

    // If regular user, filter out hidden tracks
    if (!isAdminReq) {
      finalizedTracks = finalizedTracks.filter(t => !t.isHidden);
    }

    // Optional ?lite=1 strips bulky lyrics arrays when syncing huge 10,000-song catalogs
    const isLite = req.query.lite === '1' || req.query.lite === 'true';
    const responseTracks = isLite
      ? finalizedTracks.map(({ lyrics: _lyrics, ...rest }) => rest)
      : finalizedTracks;

    res.json({
      success: true,
      channel: 'NOVA Private Library',
      tracks: responseTracks,
      totalCount: dynamicTracks.length,
      visibleCount: finalizedTracks.length,
      metadataOverridesCount: Object.keys(trackOverrides).length
    });
  });

  // Manual or automatic sync trigger (Admin only; validates & persists updated bot token if supplied)
  app.post('/api/telegram/sync', requireAdminAuth, async (req: Request, res: Response) => {
    const customToken = typeof req.body?.botToken === 'string' ? req.body.botToken.trim() : (typeof req.query.bot_token === 'string' ? req.query.bot_token.trim() : '');
    const customChannel = typeof req.body?.channelId === 'string' ? req.body.channelId.trim() : '';

    let tokenValid: boolean | undefined;
    if (customToken && customToken.includes(':') && !customToken.includes('8846538187') && !customToken.includes('8717270921')) {
      tokenValid = await verifyTelegramBot(customToken);
      if (tokenValid) {
        TELEGRAM_BOT_TOKEN = customToken;
        if (customChannel) TELEGRAM_CHANNEL_ID = customChannel;
        try {
          fs.writeFileSync(TELEGRAM_CONFIG_FILE, JSON.stringify({ botToken: TELEGRAM_BOT_TOKEN, channelId: TELEGRAM_CHANNEL_ID, updatedAt: Date.now() }, null, 2));
        } catch {}
      }
    } else {
      tokenValid = await verifyTelegramBot();
    }

    if (!TELEGRAM_BOT_TOKEN || tokenValid === false) {
      res.json({
        success: false,
        tokenValid: false,
        telegramTokenStatus,
        telegramBotUsername,
        error: lastTelegramSyncError || 'Telegram bot is not authorized.',
        lastTelegramSyncError,
        count: dynamicTracks.length,
        addedCount: 0,
      });
      return;
    }

    const fromUpdates = await fetchTelegramUpdates(customToken || TELEGRAM_BOT_TOKEN, true);
    const vaultResult = await deepScanChannelVault(60);
    const totalAdded = fromUpdates + (vaultResult.addedCount || 0);
    lastTelegramAddedCount = totalAdded;

    const finalizedTracks = dynamicTracks.map(t => {
      const track = applyTrackOverrides(t);
      if (track.fileId && typeof track.audioUrl === 'string' && track.audioUrl.startsWith('https://api.telegram.org/file/bot')) {
        track.audioUrl = `/api/telegram/audio?file_id=${encodeURIComponent(track.fileId)}`;
      }
      const p = track.filePath || (track.fileId && filePathCache[track.fileId]);
      if (p && track.audioUrl && track.audioUrl.startsWith('/api/telegram/audio') && !track.audioUrl.includes('path=')) {
        track.audioUrl = `${track.audioUrl}&path=${encodeURIComponent(p)}`;
      }
      return track;
    });
    res.json({
      success: !vaultResult.error,
      tokenValid,
      telegramTokenStatus,
      telegramBotUsername,
      syncInProgress: Boolean(vaultResult.skippedAlreadyRunning),
      addedCount: totalAdded,
      lastTelegramScanRange: vaultResult.range || lastTelegramScanRange,
      lastTelegramSyncError: vaultResult.error || null,
      error: vaultResult.error || null,
      count: dynamicTracks.length,
      tracks: finalizedTracks,
    });
  });

  // Public Announcement Endpoint for user app
  app.get('/api/announcement', (req: Request, res: Response) => {
    // Only roll over if it's NOT a custom admin upload/poster
    if (!currentAnnouncement.isCustom) {
      const todayStr = new Date().toISOString().slice(0, 10);
      if (!currentAnnouncement.eventDate || currentAnnouncement.eventDate < todayStr) {
        currentAnnouncement = getDailyDefaultAnnouncement();
      }
    }
    res.json({
      success: true,
      announcement: currentAnnouncement
    });
  });

  // Admin Announcement Update
  app.post('/api/admin/announcement', requireAdminAuth, (req: Request, res: Response) => {
    const { title, text, imageUrl, videoUrl, mediaType, linkUrl, enabled, type, wishText, eventDate, themeColor, resetToDefault } = req.body || {};
    
    if (resetToDefault) {
      currentAnnouncement = getDailyDefaultAnnouncement();
      currentAnnouncement.isCustom = false;
      try {
        fs.writeFileSync(ANNOUNCEMENT_FILE, JSON.stringify(currentAnnouncement, null, 2), 'utf-8');
      } catch {}
      res.json({ success: true, announcement: currentAnnouncement });
      return;
    }

    currentAnnouncement.isCustom = true;
    if (title !== undefined) currentAnnouncement.title = String(title);
    if (text !== undefined) currentAnnouncement.text = String(text);
    if (imageUrl !== undefined) currentAnnouncement.imageUrl = String(imageUrl);
    if (videoUrl !== undefined) currentAnnouncement.videoUrl = String(videoUrl);
    if (mediaType !== undefined) currentAnnouncement.mediaType = mediaType === 'video' ? 'video' : 'image';
    if (linkUrl !== undefined) currentAnnouncement.linkUrl = String(linkUrl);
    if (enabled !== undefined) currentAnnouncement.enabled = Boolean(enabled);
    else currentAnnouncement.enabled = true;
    if (type !== undefined) currentAnnouncement.type = String(type);
    if (wishText !== undefined) currentAnnouncement.wishText = String(wishText);
    if (eventDate !== undefined) currentAnnouncement.eventDate = String(eventDate);
    if (themeColor !== undefined) currentAnnouncement.themeColor = String(themeColor);
    currentAnnouncement.updatedAt = Date.now();

    try {
      fs.writeFileSync(ANNOUNCEMENT_FILE, JSON.stringify(currentAnnouncement, null, 2), 'utf-8');
    } catch {}

    console.log(`[Announcement] Saved live custom poster: "${currentAnnouncement.title}" (image: ${currentAnnouncement.imageUrl})`);

    res.json({
      success: true,
      announcement: currentAnnouncement
    });
  });

  // Admin Members & Users Settings Endpoints
  app.get('/api/admin/members', requireAdminAuth, (req: Request, res: Response) => {
    res.json({
      success: true,
      members: currentMembers
    });
  });

  app.post('/api/admin/members', requireAdminAuth, (req: Request, res: Response) => {
    const { name, email, role, status } = req.body || {};
    if (!name || !email) {
      res.status(400).json({ success: false, error: 'Name and email are required' });
      return;
    }
    const newMember: MemberUser = {
      id: `usr-${Date.now()}`,
      name: String(name),
      email: String(email),
      role: (role === 'owner' || role === 'admin' || role === 'editor') ? role : 'editor',
      status: status === 'suspended' ? 'suspended' : 'active',
      lastActive: Date.now()
    };
    currentMembers.push(newMember);
    try {
      fs.writeFileSync(MEMBERS_FILE, JSON.stringify(currentMembers, null, 2), 'utf-8');
    } catch {}
    res.json({
      success: true,
      members: currentMembers
    });
  });

  app.put('/api/admin/members/:id', requireAdminAuth, (req: Request, res: Response) => {
    const { id } = req.params;
    const { name, email, role, status } = req.body || {};
    const member = currentMembers.find(m => m.id === id);
    if (!member) {
      res.status(404).json({ success: false, error: 'Member not found' });
      return;
    }
    if (name) member.name = String(name);
    if (email) member.email = String(email);
    if (role) member.role = role;
    if (status) member.status = status;
    try {
      fs.writeFileSync(MEMBERS_FILE, JSON.stringify(currentMembers, null, 2), 'utf-8');
    } catch {}
    res.json({ success: true, members: currentMembers, member });
  });

  app.delete('/api/admin/members/:id', requireAdminAuth, (req: Request, res: Response) => {
    const { id } = req.params;
    currentMembers = currentMembers.filter(m => m.id !== id);
    try {
      fs.writeFileSync(MEMBERS_FILE, JSON.stringify(currentMembers, null, 2), 'utf-8');
    } catch {}
    res.json({ success: true, members: currentMembers });
  });

  // Admin Stats Overview (Track count, Cache disk usage, Active status)
  app.get('/api/admin/stats', requireAdminAuth, (req: Request, res: Response) => {
    let cacheFilesCount = 0;
    let cacheTotalBytes = 0;
    try {
      if (fs.existsSync(AUDIO_CACHE_DIR)) {
        const files = fs.readdirSync(AUDIO_CACHE_DIR);
        cacheFilesCount = files.length;
        for (const file of files) {
          try {
            const stat = fs.statSync(path.join(AUDIO_CACHE_DIR, file));
            cacheTotalBytes += stat.size;
          } catch {}
        }
      }
    } catch {}

    const hiddenCount = Object.values(trackOverrides).filter(o => o.isHidden).length;
    const featuredCount = Object.values(trackOverrides).filter(o => o.isFeatured).length;
    const customMetadataCount = Object.keys(trackOverrides).length;
    const registryList = Object.values(memberRegistry);
    const membersActiveCount = registryList.filter(m => m.status === 'active').length;
    const membersBlockedCount = registryList.filter(m => m.status === 'blocked').length;
    const newestTrackRaw = [...dynamicTracks].sort((a, b) => (b.dateAdded || 0) - (a.dateAdded || 0))[0] || null;
    const newestTrack = newestTrackRaw
      ? {
          id: newestTrackRaw.id,
          title: newestTrackRaw.title,
          artist: newestTrackRaw.artist,
          dateAdded: newestTrackRaw.dateAdded || 0,
        }
      : null;

    res.json({
      success: true,
      stats: {
        totalTracks: dynamicTracks.length,
        visibleTracks: dynamicTracks.length - hiddenCount,
        hiddenTracks: hiddenCount,
        featuredTracks: featuredCount,
        customMetadataCount,
        cachedFilesCount: cacheFilesCount,
        cacheSizeBytes: cacheTotalBytes,
        cacheSizeMB: (cacheTotalBytes / (1024 * 1024)).toFixed(1),
        channelId: TELEGRAM_CHANNEL_ID,
        botConnected: Boolean(TELEGRAM_BOT_TOKEN) && telegramTokenStatus !== 'unauthorized',
        telegramTokenStatus,
        telegramBotUsername,
        lastTelegramSyncError,
        lastTelegramScanRange,
        lastRealMessageId,
        isDeepScanning,
        scanProgress,
        serverUptime: Math.floor(process.uptime()),
        membersTotalCount: registryList.length,
        membersActiveCount,
        membersBlockedCount,
        emailConfigured: isGmailSmtpConfigured(),
        emailSender: isGmailSmtpConfigured() ? (process.env.GMAIL_USER || '').trim() : '',
        lastTelegramSyncAt,
        lastTelegramAddedCount,
        newestTrack,
      }
    });
  });

  // ==========================================
  // METADATA OVERRIDE & STUDIO ENGINE (STEP 1)
  // ==========================================

  // Get all metadata overrides (Members & Admin only)
  app.get('/api/tracks/metadata', requireMemberOrAdminSession, (req: Request, res: Response) => {
    res.json({
      success: true,
      overrides: trackOverrides,
      totalOverrides: Object.keys(trackOverrides).length
    });
  });

  // Update a single track's metadata (Title, Artist, Album, CoverArt, Lyrics, etc.)
  const handleMetadataUpdate = (req: Request, res: Response) => {
    const { trackId, title, artist, album, genre, year, coverArt, lyrics, synthPreset, isFavorite, isHidden, isFeatured } = req.body || {};

    if (!trackId) {
      res.status(400).json({ success: false, error: 'trackId is required' });
      return;
    }

    // Find the track in dynamicTracks (matching by id, fileId, or case-insensitive title)
    const track = dynamicTracks.find(t => 
      t.id === trackId || 
      (t.fileId && t.fileId === trackId) || 
      (trackId.startsWith('tg-') && t.id.includes(trackId.replace('tg-', ''))) ||
      (t.title && trackId && t.title.toLowerCase().trim() === trackId.toLowerCase().trim())
    );
    if (!track) {
      // If still not found, check if it exists in trackOverrides or create an on-the-fly entry
      const fallbackTrack = {
        id: trackId,
        title: title || 'Updated Track',
        artist: artist || 'Indie Artist',
        album: album || 'NOVA Private Library',
        duration: 240,
        format: 'mp3',
        coverArt: coverArt || '/covers/arz-kiya-hai.jpg',
        genre: genre || 'Indie',
        year: year || 2026,
        isFavorite: isFavorite ?? false,
      };
      dynamicTracks.push(fallbackTrack);
    }
    const targetTrack = dynamicTracks.find(t => t.id === trackId) || track || dynamicTracks[dynamicTracks.length - 1];

    const current = trackOverrides[trackId] || {};
    const updated: TrackOverride = {
      ...current,
      updatedAt: Date.now()
    };

    if (title !== undefined) updated.title = String(title).trim();
    if (artist !== undefined) updated.artist = String(artist).trim();
    if (album !== undefined) updated.album = String(album).trim();
    if (genre !== undefined) updated.genre = String(genre).trim();
    if (year !== undefined) updated.year = Number(year) || undefined;
    if (coverArt !== undefined) {
      let resolvedCover = String(coverArt).trim();
      if (resolvedCover.startsWith('data:image/')) {
        try {
          const matchImg = resolvedCover.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
          if (matchImg) {
            const ext = matchImg[1] === 'jpeg' ? 'jpg' : matchImg[1].replace(/[^a-z0-9]/g, '');
            const buf = Buffer.from(matchImg[2], 'base64');
            const hash = crypto.createHash('md5').update(buf).digest('hex');
            const fname = `cover_${hash.slice(0, 12)}.${ext || 'jpg'}`;
            fs.writeFileSync(path.join(UPLOADS_DIR, fname), buf);
            resolvedCover = `/api/uploads/${fname}`;
          }
        } catch {}
      }
      updated.coverArt = resolvedCover;
    }
    if (synthPreset !== undefined) updated.synthPreset = String(synthPreset).trim();
    if (isFavorite !== undefined) updated.isFavorite = Boolean(isFavorite);
    if (isHidden !== undefined) updated.isHidden = Boolean(isHidden);
    if (isFeatured !== undefined) updated.isFeatured = Boolean(isFeatured);
    if (lyrics !== undefined && Array.isArray(lyrics)) updated.lyrics = lyrics;

    trackOverrides[trackId] = updated;
    saveTrackOverrides();

    // Return the updated track with overrides applied
    const finalizedTrack = applyTrackOverrides(targetTrack);
    console.log(`[Metadata Engine] Successfully updated track "${finalizedTrack.title}" (${trackId})`);

    res.json({
      success: true,
      message: 'Metadata updated and persisted successfully',
      track: finalizedTrack
    });
  };

  // Support both /api/tracks/metadata/update and /api/tracks/metadata (Guarded with requireAdminAuth)
  app.post('/api/tracks/metadata/update', requireAdminAuth, handleMetadataUpdate);
  app.post('/api/tracks/metadata', requireAdminAuth, handleMetadataUpdate);

  // Bulk Category Update (Update singer/artist or album across multiple tracks)
  app.post('/api/tracks/category/update', requireAdminAuth, (req: Request, res: Response) => {
    const { mode, oldName, newName, coverArt, genre } = req.body || {};
    if (!mode || !oldName || !newName) {
      res.status(400).json({ success: false, error: 'mode (artist|album), oldName, and newName are required' });
      return;
    }

    let affectedCount = 0;
    const targetOld = String(oldName).trim().toLowerCase();
    const cleanNew = String(newName).trim();

    dynamicTracks.forEach(t => {
      const matchArtist = mode === 'artist' && t.artist && t.artist.toLowerCase().trim() === targetOld;
      const matchAlbum = mode === 'album' && t.album && t.album.toLowerCase().trim() === targetOld;

      if (matchArtist || matchAlbum) {
        affectedCount++;
        const current = trackOverrides[t.id] || {};
        const updated: TrackOverride = {
          ...current,
          updatedAt: Date.now()
        };

        if (mode === 'artist') updated.artist = cleanNew;
        if (mode === 'album') updated.album = cleanNew;
        if (coverArt) updated.coverArt = String(coverArt).trim();
        if (genre) updated.genre = String(genre).trim();

        trackOverrides[t.id] = updated;
      }
    });

    saveTrackOverrides();
    console.log(`[Category Engine] Bulk updated ${affectedCount} tracks for ${mode} "${oldName}" -> "${cleanNew}"`);

    res.json({
      success: true,
      mode,
      affectedCount,
      oldName,
      newName: cleanNew,
      message: `Successfully updated ${affectedCount} songs in category "${cleanNew}"`
    });
  });

  // Reset a track's metadata back to its Telegram default
  app.post('/api/tracks/metadata/reset', requireAdminAuth, (req: Request, res: Response) => {
    const { trackId } = req.body || {};
    if (!trackId || !trackOverrides[trackId]) {
      res.status(400).json({ success: false, error: 'No custom metadata override exists for this track' });
      return;
    }

    delete trackOverrides[trackId];
    saveTrackOverrides();

    const track = dynamicTracks.find(t => t.id === trackId);
    res.json({
      success: true,
      message: 'Track reverted back to Telegram original',
      track
    });
  });

  // Dedicated Listener / User Accounts & Authentication System
  const USERS_FILE = path.join(CACHE_DIR, 'users.json');
  interface UserProfile {
    id: string;
    name: string;
    email: string;
    passwordHash: string;
    avatarUrl?: string;
    favorites: string[];
    playlistsCount: number;
    joinedAt: number;
    lastActive: number;
  }
  let registeredUsers: Record<string, UserProfile> = {
    'sourav': {
      id: 'user_sourav',
      name: 'Sourav Phukan',
      email: 'souravphukan36@gmail.com',
      passwordHash: '',
      avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80',
      favorites: ['tg-anuv-arz-kiya-hai', 'tg-local-train-aaoge-tum-kabhi', 'tg-local-train-choo-lo'],
      playlistsCount: 3,
      joinedAt: 1788838410000,
      lastActive: Date.now()
    }
  };

  try {
    if (fs.existsSync(USERS_FILE)) {
      registeredUsers = JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
    }
  } catch {}

  function saveUsers() {
    try {
      fs.writeFileSync(USERS_FILE, JSON.stringify(registeredUsers, null, 2), 'utf-8');
    } catch {}
  }

  // Listener Login
  app.post('/api/user/login', (req: Request, res: Response) => {
    const { email, password } = req.body || {};
    const userKey = String(email || '').trim().toLowerCase();
    const passInput = String(password || '').trim();

    if (!userKey || !passInput) {
      res.status(400).json({ success: false, error: 'Email and password are required' });
      return;
    }

    const hashed = crypto.createHash('sha256').update(passInput).digest('hex');
    const existing = Object.values(registeredUsers).find(u => u.email.toLowerCase() === userKey || u.name.toLowerCase() === userKey);

    if (existing) {
      if (existing.passwordHash && safeEquals(existing.passwordHash, hashed)) {
        existing.lastActive = Date.now();
        saveUsers();
        const { passwordHash, ...safeProfile } = existing;
        res.json({ success: true, user: safeProfile });
      } else {
        res.status(401).json({ success: false, error: 'Please sign in using your approved Access Code.' });
      }
    } else {
      res.status(403).json({ success: false, error: 'Private app: request an access code to join.' });
      return;
      const newId = `user_${Date.now()}`;
      const newUser: UserProfile = {
        id: newId,
        name: userKey.includes('@') ? userKey.split('@')[0] : userKey,
        email: userKey.includes('@') ? userKey : `${userKey}@novaplayer.com`,
        passwordHash: hashed,
        avatarUrl: `https://api.dicebear.com/7.x/bottts/svg?seed=${userKey}`,
        favorites: [],
        playlistsCount: 0,
        joinedAt: Date.now(),
        lastActive: Date.now()
      };
      registeredUsers[newId] = newUser;
      saveUsers();
      const { passwordHash, ...safeProfile } = newUser;
      res.json({ success: true, user: safeProfile, isNewUser: true, token: `token_${newId}_${Date.now()}` });
    }
  });

  // Listener Profile & Current Session
  app.get('/api/user/profile', (req: Request, res: Response) => {
    const email = req.query.email as string;
    if (email) {
      const user = Object.values(registeredUsers).find(u => u.email.toLowerCase() === email.toLowerCase());
      if (user) {
        const { passwordHash, ...safeProfile } = user;
        res.json({ success: true, user: safeProfile });
        return;
      }
    }
    // Return sample or default profile
    const { passwordHash, ...safeSourav } = registeredUsers['sourav'];
    res.json({ success: true, user: safeSourav });
  });

  // Admin Customer / User Management Endpoints
  app.get('/api/admin/users', requireAdminAuth, (req: Request, res: Response) => {
    const list = Object.values(registeredUsers).map(({ passwordHash, ...u }) => u);
    res.json({ success: true, users: list });
  });

  app.post('/api/admin/users', requireAdminAuth, (req: Request, res: Response) => {
    const { name, email, role, password } = req.body || {};
    if (!email) {
      res.status(400).json({ success: false, error: 'Email is required' });
      return;
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const newId = `user_${Date.now()}`;
    const newUser: UserProfile = {
      id: newId,
      name: String(name || cleanEmail.split('@')[0]),
      email: cleanEmail,
      passwordHash: crypto.createHash('sha256').update(String(password || '123456')).digest('hex'),
      avatarUrl: `https://api.dicebear.com/7.x/bottts/svg?seed=${cleanEmail}`,
      favorites: [],
      playlistsCount: 0,
      joinedAt: Date.now(),
      lastActive: Date.now()
    };
    registeredUsers[newId] = newUser;
    saveUsers();
    const { passwordHash, ...safe } = newUser;
    res.json({ success: true, user: safe, message: 'Customer registered successfully' });
  });

  app.put('/api/admin/users/:id', requireAdminAuth, (req: Request, res: Response) => {
    const { id } = req.params;
    const { name, email, avatarUrl } = req.body || {};
    const user = Object.values(registeredUsers).find(u => u.id === id);
    if (!user) {
      res.status(404).json({ success: false, error: 'User not found' });
      return;
    }
    if (name) user.name = String(name).trim();
    if (email) user.email = String(email).trim().toLowerCase();
    if (avatarUrl) user.avatarUrl = String(avatarUrl).trim();
    user.lastActive = Date.now();
    saveUsers();
    const { passwordHash, ...safe } = user;
    res.json({ success: true, user: safe, message: 'Customer updated successfully' });
  });

  app.delete('/api/admin/users/:id', requireAdminAuth, (req: Request, res: Response) => {
    const { id } = req.params;
    const key = Object.keys(registeredUsers).find(k => registeredUsers[k].id === id || k === id);
    if (!key) {
      res.status(404).json({ success: false, error: 'User not found' });
      return;
    }
    if (key === 'sourav') {
      res.status(400).json({ success: false, error: 'Owner account cannot be deleted' });
      return;
    }
    delete registeredUsers[key];
    saveUsers();
    res.json({ success: true, message: 'User deleted successfully' });
  });

  // Track Deletion API (Removes track from active discography)
  app.delete('/api/tracks/:id', requireAdminAuth, (req: Request, res: Response) => {
    const trackId = req.params.id;
    if (!trackId) {
      res.status(400).json({ success: false, error: 'trackId is required' });
      return;
    }

    const initialLength = dynamicTracks.length;
    dynamicTracks = dynamicTracks.filter(t => t.id !== trackId && t.fileId !== trackId);
    
    // Also mark in overrides as deleted/hidden
    if (trackOverrides[trackId]) {
      delete trackOverrides[trackId];
      saveTrackOverrides();
    }
    saveTracksDb();

    console.log(`[Track Engine] Deleted track "${trackId}" (Remaining tracks: ${dynamicTracks.length})`);
    res.json({
      success: true,
      message: `Track ${trackId} removed from catalog`,
      deletedCount: initialLength - dynamicTracks.length,
      remainingCount: dynamicTracks.length
    });
  });

  // Cache prewarm trigger for high-speed edge playback
  app.post('/api/admin/prewarm', requireAdminAuth, async (req: Request, res: Response) => {
    const { fileId } = req.body || {};
    if (fileId) {
      prewarmTrackCache(fileId);
      res.json({ success: true, message: `Prewarming file ${fileId}` });
    } else {
      prewarmAllTracks();
      res.json({ success: true, message: `Prewarming all ${dynamicTracks.length} tracks in background` });
    }
  });

  // Direct Photo / Video / Media Upload from Phone Storage, Gallery or PC
  const handleMediaUpload = (req: Request, res: Response) => {
    try {
      const { dataUrl, filename } = req.body || {};
      if (!dataUrl || typeof dataUrl !== 'string') {
        res.status(400).json({ success: false, error: 'dataUrl is required' });
        return;
      }

      // Support images (jpeg, png, webp, gif) and videos (mp4, webm, quicktime, mov)
      const match = dataUrl.match(/^data:(image|video)\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
      let mediaType = 'image';
      let ext = 'jpg';
      let base64Data = '';

      if (match) {
        mediaType = match[1]; // 'image' or 'video'
        let sub = match[2].toLowerCase();
        if (sub === 'jpeg') ext = 'jpg';
        else if (sub === 'quicktime') ext = 'mov';
        else ext = sub.replace(/[^a-z0-9]/g, '');
        base64Data = match[3];
      } else {
        // Fallback generic base64 extraction
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx !== -1) {
          base64Data = dataUrl.slice(commaIdx + 1);
          if (filename && filename.includes('.')) {
            ext = filename.split('.').pop()?.toLowerCase() || 'jpg';
          }
          if (['mp4', 'webm', 'mov', 'm4v', '3gp'].includes(ext)) {
            mediaType = 'video';
          }
        } else {
          res.status(400).json({ success: false, error: 'Invalid base64 media payload' });
          return;
        }
      }

      const buffer = Buffer.from(base64Data, 'base64');
      const uniqueHash = crypto.createHash('md5').update(buffer).digest('hex');
      const prefix = mediaType === 'video' ? 'event_vid' : 'event_img';
      const savedFileName = `${prefix}_${uniqueHash.slice(0, 12)}.${ext}`;
      const filePath = path.join(UPLOADS_DIR, savedFileName);

      fs.writeFileSync(filePath, buffer);
      console.log(`[Upload Engine] Saved phone storage ${mediaType}: ${savedFileName} (${buffer.length} bytes, ${(buffer.length / (1024 * 1024)).toFixed(2)} MB)`);

      const publicUrl = `/api/uploads/${savedFileName}`;
      res.json({
        success: true,
        url: publicUrl,
        mediaType,
        size: buffer.length,
        sizeMB: (buffer.length / (1024 * 1024)).toFixed(2),
        filename: savedFileName,
        originalName: filename || savedFileName
      });
    } catch (err: any) {
      console.error('[Upload Engine] Media upload error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Failed to process media upload' });
    }
  };

  app.post('/api/admin/upload-image', requireAdminAuth, handleMediaUpload);
  app.post('/api/admin/upload-media', requireAdminAuth, handleMediaUpload);

  // Direct Audio Track Upload from Device / PC
  app.post('/api/admin/upload-audio', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const { dataUrl, title, artist, album, duration, coverArt, genre, filename } = req.body || {};
      if (!dataUrl || typeof dataUrl !== 'string') {
        res.status(400).json({ success: false, error: 'Audio dataUrl is required' });
        return;
      }

      let ext = 'mp3';
      let base64Data = '';

      if (dataUrl.includes('base64,')) {
        const parts = dataUrl.split('base64,');
        const header = parts[0].toLowerCase();
        base64Data = parts[1];

        if (header.includes('m4a') || header.includes('mp4') || header.includes('aac')) {
          ext = 'm4a';
        } else if (header.includes('flac')) {
          ext = 'flac';
        } else if (header.includes('wav')) {
          ext = 'wav';
        } else if (header.includes('ogg') || header.includes('opus')) {
          ext = 'ogg';
        }
      } else {
        base64Data = dataUrl;
      }

      if (filename && typeof filename === 'string') {
        const fnExt = filename.split('.').pop()?.toLowerCase();
        if (fnExt && ['mp3', 'm4a', 'flac', 'wav', 'aac', 'ogg', 'opus'].includes(fnExt)) {
          ext = fnExt;
        }
      }

      if (!base64Data) {
        res.status(400).json({ success: false, error: 'Invalid audio data payload' });
        return;
      }

      const buffer = Buffer.from(base64Data, 'base64');
      const uniqueHash = crypto.createHash('md5').update(buffer).digest('hex');
      const savedFileName = `audio_${uniqueHash}.${ext}`;
      const filePath = path.join(UPLOADS_DIR, savedFileName);

      fs.writeFileSync(filePath, buffer);
      console.log(`[Upload Engine] Saved new custom audio track: ${savedFileName} (${buffer.length} bytes, ext: ${ext})`);

      const trackTitle = (title && String(title).trim()) || (filename ? String(filename).replace(/\.[^/.]+$/, '') : 'Uploaded Master Track');
      const trackArtist = (artist && String(artist).trim()) || 'Studio Master';
      const newTrackId = `upload_${uniqueHash.slice(0, 10)}`;

      let resolvedCoverArt = coverArt || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=800&auto=format&fit=crop&q=80';
      if (typeof coverArt === 'string' && coverArt.startsWith('data:image/')) {
        try {
          const matchImg = coverArt.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
          if (matchImg) {
            const imgExt = matchImg[1].includes('jpeg') ? 'jpg' : matchImg[1].replace(/[^a-z0-9]/g, '');
            const buf = Buffer.from(matchImg[2], 'base64');
            const hash = crypto.createHash('md5').update(buf).digest('hex');
            const fname = `cover_${hash.slice(0, 12)}.${imgExt || 'jpg'}`;
            fs.writeFileSync(path.join(UPLOADS_DIR, fname), buf);
            resolvedCoverArt = `/api/uploads/${fname}`;
            console.log(`[Upload Engine] Saved original cover image: ${fname} (${buf.length} bytes)`);
          }
        } catch (err) {
          console.warn('Cover art base64 save note:', err);
        }
      }

      const newTrack = {
        id: newTrackId,
        title: trackTitle,
        artist: trackArtist,
        album: (album && String(album).trim()) || 'Uploaded Singles',
        duration: Number(duration) || 210,
        format: ext as any,
        coverArt: resolvedCoverArt,
        audioUrl: `/api/uploads/${savedFileName}`,
        genre: (genre && String(genre).trim()) || 'Uploaded Master',
        folder: `NOVA Studio / ${trackArtist}`,
        year: new Date().getFullYear(),
        bitRate: '320 kbps (Direct Studio Upload)',
        playCount: 0,
        isFavorite: false,
        dateAdded: Date.now(),
        lyrics: [
          { time: 0, text: `♪ Now Playing ${trackTitle} by ${trackArtist} ♪` }
        ]
      };

      // Add to dynamic tracks and persist immediately
      dynamicTracks.unshift(newTrack);
      saveTracksDb();

      res.json({
        success: true,
        message: 'New track uploaded and added to library!',
        track: newTrack
      });
    } catch (err: any) {
      console.error('[Upload Engine] Audio upload error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Failed to process audio upload' });
    }
  });

  // Active in-flight audio downloads manager so Telegram streams at wire speed without stalling
  interface ActiveAudioDownload {
    key: string;
    diskTarget: string;
    tempPath: string;
    writeStream: fs.WriteStream;
    chunks: Buffer[];
    totalBytes: number;
    contentLength: number;
    contentType: string;
    clients: Set<Response>;
    completed: boolean;
    failed: boolean;
  }

  const activeAudioDownloads = new Map<string, ActiveAudioDownload>();

  // 2. High-speed Audio Stream Proxy with Non-Blocking Caching & Zero-Latency Range support
  app.all('/api/telegram/audio', async (req: Request, res: Response) => {
    setSafeCorsHeaders(req, res);
    if (req.method === 'OPTIONS') {
      res.sendStatus(200);
      return;
    }

    const activeSession = extractSessionFromRequest(req);
    const adminKey = extractBearerOrHeaderToken(req);
    if (!activeSession && !isConfiguredAdminSecret(adminKey)) {
      res.status(401).send('Private access required');
      return;
    }

    let filePath = req.query.path as string;
    const fileId = req.query.file_id as string;

    if (!filePath && !fileId) {
      res.status(400).send('Missing filePath or fileId');
      return;
    }

    // 1. FAST PATH: Check local disk cache first (instant playback, 0 network latency, Spotify-grade speed)
    const cached = findAudioCacheFile(fileId, filePath);
    if (cached && fs.existsSync(cached.path)) {
      try {
        const stat = fs.statSync(cached.path);
        const fileSize = stat.size;
        const range = req.headers.range;

        res.setHeader('Content-Type', cached.contentType);
        res.setHeader('Accept-Ranges', 'bytes');
        setSafeCorsHeaders(req, res);
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.setHeader('X-Cache-Status', 'HIT-DISK');

        if (req.method === 'HEAD') {
          res.setHeader('Content-Length', fileSize);
          res.status(200).end();
          return;
        }

        if (range) {
          const parts = range.replace(/bytes=/, '').split('-');
          const start = parseInt(parts[0], 10);
          const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
          const chunkSize = (end - start) + 1;

          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
          res.setHeader('Content-Length', chunkSize);

          const stream = fs.createReadStream(cached.path, { start, end });
          stream.pipe(res);
          return;
        } else {
          res.status(200);
          res.setHeader('Content-Length', fileSize);
          const stream = fs.createReadStream(cached.path);
          stream.pipe(res);
          return;
        }
      } catch (err) {
        console.warn('Error reading from disk cache, falling back to Telegram proxy:', err);
      }
    }

    // Check fast memory cache for file_path
    if (!filePath && fileId) {
      filePath = filePathCache[fileId] || '';
      if (!filePath) {
        filePath = (await resolveTelegramFilePath(fileId)) || '';
      }
    }

    if (!filePath) {
      res.status(404).send('Audio file could not be resolved');
      return;
    }

    // Determine content-type based on explicit fileMimeCache, then filename/extension
    let contentType = (fileId && fileMimeCache[fileId]) || (filePath && fileMimeCache[filePath]);
    if (!contentType) {
      const ext = filePath ? filePath.split('.').pop()?.toLowerCase() : '';
      if (ext === 'm4a' || ext === 'mp4' || ext === 'aac' || (filePath && (filePath.includes('file_3') || filePath.includes('file_4') || filePath.includes('file_6')))) {
        contentType = 'audio/mp4';
      } else if (ext === 'flac') {
        contentType = 'audio/flac';
      } else if (ext === 'wav') {
        contentType = 'audio/wav';
      } else if (ext === 'ogg') {
        contentType = 'audio/ogg';
      } else {
        contentType = 'audio/mpeg';
      }
    }

    // 2. Cache Miss: Wire-speed HTTP Range pass-through proxy (instant ~0.4s playback start + seeking!)
    // Background full-file disk caching runs separately on low-priority telegramPrewarmAgent so live play is NEVER blocked.
    const incomingRange = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const isFullFromStart = !incomingRange || /^bytes=0-/.test(incomingRange);

    const streamFromTelegram = (pathToUse: string, isRetry = false) => {
      const telegramFileUrl = `https://api.telegram.org/file/bot${TELEGRAM_BOT_TOKEN}/${pathToUse}`;
      const upstreamHeaders: Record<string, string> = {};
      if (incomingRange && req.method !== 'HEAD') {
        upstreamHeaders['Range'] = incomingRange;
      }

      const reqTg = https.get(
        telegramFileUrl,
        {
          agent: telegramHttpsAgent,
          method: req.method === 'HEAD' ? 'HEAD' : 'GET',
          headers: upstreamHeaders,
          timeout: 15000,
        },
        (tgRes) => {
          const statusCode = tgRes.statusCode || 200;
          if (statusCode === 401) {
            telegramTokenStatus = 'unauthorized';
            console.warn('[Audio Stream] Telegram Bot Token rejected (HTTP 401).');
            tgRes.resume();
            if (!res.headersSent) res.status(401).send('Telegram Bot Token unauthorized (401)');
            return;
          }
          if (statusCode >= 400) {
            tgRes.resume();
            if (!isRetry && fileId && statusCode === 404) {
              resolveTelegramFilePath(fileId, true)
                .then((freshPath) => {
                  if (freshPath && freshPath !== pathToUse) {
                    streamFromTelegram(freshPath, true);
                  } else if (!res.headersSent) {
                    res.status(statusCode).send('Audio stream not available');
                  }
                })
                .catch(() => {
                  if (!res.headersSent) res.status(statusCode).send('Audio stream not available');
                });
              return;
            }
            if (!res.headersSent) res.status(statusCode).send('Audio stream not available');
            return;
          }

          telegramTokenStatus = 'ok';
          const outType = (tgRes.headers['content-type'] as string) || contentType;
          res.status(statusCode === 206 ? 206 : 200);
          res.setHeader('Content-Type', outType);
          res.setHeader('Accept-Ranges', 'bytes');
          setSafeCorsHeaders(req, res);
          res.setHeader('Cache-Control', 'private, max-age=3600');
          res.setHeader('X-Cache-Status', 'MISS-STREAMING');
          if (tgRes.headers['content-range']) {
            res.setHeader('Content-Range', tgRes.headers['content-range']);
          }
          if (tgRes.headers['content-length']) {
            res.setHeader('Content-Length', tgRes.headers['content-length']);
          }
          res.flushHeaders();

          if (req.method === 'HEAD') {
            tgRes.resume();
            res.end();
            return;
          }

          // Stream directly to client at wire speed (0 extra buffering!)
          tgRes.pipe(res);

          // Kick off background disk cache fill so subsequent plays are 0ms HIT-DISK
          if (isFullFromStart && fileId) {
            prewarmTrackCache(fileId, pathToUse).catch(() => {});
          }

          tgRes.on('error', () => {
            if (!res.writableEnded) {
              try { res.end(); } catch {}
            }
          });
        }
      );

      reqTg.on('timeout', () => {
        reqTg.destroy();
        if (!res.headersSent) res.status(504).send('Upstream audio timeout');
      });

      reqTg.on('error', () => {
        if (!res.headersSent) res.status(502).send('Upstream audio error');
      });

      // Immediately release Telegram socket if user skips track or disconnects before stream completes
      res.on('close', () => {
        if (!res.writableEnded && !reqTg.destroyed) {
          reqTg.destroy();
        }
      });
    };

    streamFromTelegram(filePath);
  });

  // In-memory cache for fetched Telegram images to make album artwork load instantly
  const MAX_IMAGE_MEMORY_ITEMS = 300;
  const imageMemoryCache: Map<string, { buffer: Buffer; mimeType: string }> = new Map();
  const setImageMemoryCache = (key: string, value: { buffer: Buffer; mimeType: string }) => {
    if (imageMemoryCache.size >= MAX_IMAGE_MEMORY_ITEMS) {
      const oldestKey = imageMemoryCache.keys().next().value;
      if (oldestKey) imageMemoryCache.delete(oldestKey);
    }
    imageMemoryCache.set(key, value);
  };

  const KNOWN_FILE_ID_TO_COVER: Record<string, string> = {
    'AAMCBQADIQUABNMmLkoAAzJqw3DZqnakIO-PRY4Y_okIR6NvJQACPiIAArSrGVZJFL5MV6g0AAEBAAdtAAM9BA': 'tu-kya-jaane.jpg',
    'AAMCBQADIQUABNMmLkoAAzNqw3Dak7JTd4XFD7CWn_KflZJ6sAACPyIAArSrGVaUrOWeG3vkTwEAB20AAz0E': 'tu-bata.jpg',
    'AAMCBQADIQUABNMmLkoAAzRqw3DcVo1wsQxeJHPaMJmwDDFIGQACQCIAArSrGVZYxdO3wNKCFQEAB20AAz0E': 'husn.jpg',
    'AAMCBQADIQUABNMmLkoAAzVqw3DezbGc1JnooSBIe5l81cYeeAACQSIAArSrGVbxnuTWnGo9pgEAB20AAz0E': 'inaam.jpg',
    'AAMCBQADIQUABNMmLkoAAzZqw3DhgiYDTMnLJg9W7MRPTHZciAACQiIAArSrGVauPjw0qRcQaQEAB20AAz0E': 'gul.jpg',
    'AAMCBQADIQUABNMmLkoAAzdqw3DjoLYVChv2GHxWphMiwh1KqAACQyIAArSrGVaGco3Ao5TIrwEAB20AAz0E': 'baarishein.jpg',
    'AAMCBQADIQUABNMmLkoAAzhqw3DnF5GAuR2c3Sle_dxg70muegACRCIAArSrGVbRb9ntbJb1SQEAB20AAz0E': 'baarishein-acoustic.jpg',
    'AAMCBQADIQUABNMmLkoAAzlqw3Dpz-WMb7ndapO-HGLZv4hcBgACRSIAArSrGVZx2WyDmJvmZAEAB20AAz0E': 'antariksh.jpg',
    'AAMCBQADIQUABNMmLkoAAwdqoD5UdZg0EQn-L922CHcsbVGNZAACwCEAApl-AVVtyL3L92UWEwEAB20AAz0E': 'choo-lo.jpg',
    'AAMCBQADIQUABNMmLkoAAwtqoR1X-anDUhVJjSUqSaMQZeYo2AACSSIAApl-CVVPJZy6DhNzDQEAB20AAz0E': 'kaahe-mose.jpg',
    'AAMCBQADIQUABNMmLkoAAwxqoUa9KBWr_otcOzfQE27yJVDdHQACqyIAApl-CVXiteNlDQAB3R4BAAdtAAM9BA': 'raabta.jpg',
    'AAMCBQADIQUABNMmLkoAAw1qomvF0FA5aELOto7gVgWIzUdSKwACaSQAAnjfGFViU2bRmiIYVgEAB20AAz0E': 'somewhere-only-we-know.jpg',
    'AAMCBQADIQUABNMmLkoAAw5qowNsBQHR7mTpwFjnenCZybcGLAACYyYAAnjfGFXGrSY9lo8TYwEAB20AAz0E': 'jo-tum-mere-ho.jpg',
    'AAMCBQADIQUABNMmLkoAAxZqpVCI2Lq0RGP4Q8tzKmMsKtsWvAAC0yAAAlIVKVU6UMzpzfGPVQEAB20AAz0E': 'dil-jhoom.jpg',
    'AAMCBQADIQUABNMmLkoAAxdqp0R5rJybi7fY-8PO0Ojxyt3ILgAC_yAAAlIVKVVf06I-4vwsSgEAB20AAz0E': 'nadaan-parinde.jpg',
    'AAMCBQADIQUABNMmLkoAAxdqpV1uadEur-ejmC3fnnUAAX63OHwAAv8gAAJSFSlVX9OiPuL8LEoBAAdtAAM9BA': 'nadaan-parinde.jpg',
    'AAMCBQADIQUABNMmLkoAAw9qp0RuOQ_4GQKUAby6FQKFGERhugACKiIAAnjfIFVzrlcaDXxHmAEAB20AAz0E': 'surili-akhiyon-wale.jpg',
    'AAMCBQADIQUABNMmLkoAAxFqp0RyIFyr86LohPEodmK9bWIkUgACZiIAAnjfIFUljea8aWm8TwEAB20AAz0E': 'bairan.jpg',
    'AAMCBQADIQUABNMmLkoAAxJqp0Rzrx8SJK_6Ow_XfSP1lMYK4wACCyEAAlIVIVXGcmnGSx-m2gEAB20AAz0E': 'faasle.jpg',
    'AAMCBQADIQUABNMmLkoAAxRqp0R0oOmH-mU7tFM62Je6xtSp2gACXCEAAlIVIVU6CAf_Ddps3wEAB20AAz0E': 'come-and-get-your-love.jpg',
    'AAMCBQADIQUABNMmLkoAAxVqp0R0yw2nxW6DdC4QMa84sjR2bQACNB8AAlIVKVUC8T6X_8ujjAEAB20AAz0E': 'the-last-letter.jpg',
    'AAMCBQADIQUABNMmLkoAAylqpnC8-JAwkvon3xFDem37HNtO1gACPiIAAuafOVVi9bQJQxKslQEAB20AAz0E': 'black-star.jpg',
    'AAMCBQADIQUABNMmLkoAAytqqD9DzXNipCMghwHw5QWvrvY2SgACXiEAAk4ySFW2JA0cD87dSgEAB20AAz0E': 'muntazir.jpg',
  };

  // 3. Image Proxy for Telegram Track Thumbnails / Album Covers (Memory + Disk Cached, Auth Guarded)
  app.get('/api/telegram/image', requireMemberOrAdminSession, async (req: Request, res: Response) => {
    const fileId = req.query.file_id as string;
    if (!fileId) {
      res.status(400).send('Missing file_id');
      return;
    }

    // Check fast in-memory cache
    if (imageMemoryCache.has(fileId)) {
      const cached = imageMemoryCache.get(fileId)!;
      res.setHeader('Content-Type', cached.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=86400');
      setSafeCorsHeaders(req, res);
      res.send(cached.buffer);
      return;
    }

    // Check known local covers mapping
    if (KNOWN_FILE_ID_TO_COVER[fileId]) {
      const localCoverPath = path.join(process.cwd(), 'public', 'covers', KNOWN_FILE_ID_TO_COVER[fileId]);
      if (fs.existsSync(localCoverPath)) {
        try {
          const buffer = fs.readFileSync(localCoverPath);
          const mimeType = 'image/jpeg';
          setImageMemoryCache(fileId, { buffer, mimeType });
          res.setHeader('Content-Type', mimeType);
          res.setHeader('Cache-Control', 'private, max-age=86400');
          setSafeCorsHeaders(req, res);
          res.send(buffer);
          return;
        } catch {}
      }
    }

    // Check disk cache
    const diskImagePath = getImageCachePath(fileId);
    if (fs.existsSync(diskImagePath)) {
      try {
        const buffer = fs.readFileSync(diskImagePath);
        const mimeType = 'image/jpeg';
        setImageMemoryCache(fileId, { buffer, mimeType });
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Cache-Control', 'private, max-age=86400');
        setSafeCorsHeaders(req, res);
        res.send(buffer);
        return;
      } catch {}
    }

    try {
      const initialPath = await resolveTelegramFilePath(fileId);
      if (!initialPath) {
        res.status(404).send('Image file not found on Telegram');
        return;
      }

      const fetchImage = (pathCandidate: string, isRetry = false) => {
        const telegramFileUrl = `https://api.telegram.org/file/bot${TELEGRAM_BOT_TOKEN}/${pathCandidate}`;
        https.get(telegramFileUrl, (tgRes) => {
          if ((tgRes.statusCode === 404 || tgRes.statusCode === 403) && !isRetry) {
            resolveTelegramFilePath(fileId, true).then((fresh) => {
              if (fresh && fresh !== pathCandidate) {
                fetchImage(fresh, true);
              } else {
                if (!res.headersSent) res.status(tgRes.statusCode || 404).send('Image not available');
              }
            }).catch(() => {
              if (!res.headersSent) res.status(tgRes.statusCode || 404).send('Image not available');
            });
            return;
          }

          if (tgRes.statusCode !== 200) {
            if (!res.headersSent) res.status(tgRes.statusCode || 404).send('Image not available');
            return;
          }

          let mimeType = 'image/jpeg';
          const lowerPath = pathCandidate.toLowerCase();
          if (lowerPath.endsWith('.png')) {
            mimeType = 'image/png';
          } else if (lowerPath.endsWith('.webp')) {
            mimeType = 'image/webp';
          } else if (lowerPath.endsWith('.gif')) {
            mimeType = 'image/gif';
          } else {
            mimeType = 'image/jpeg';
          }

          res.setHeader('Content-Type', mimeType);
          res.setHeader('Cache-Control', 'private, max-age=86400');
          setSafeCorsHeaders(req, res);

          const chunks: Buffer[] = [];
          tgRes.on('data', (c) => chunks.push(c));
          tgRes.on('end', () => {
            const buffer = Buffer.concat(chunks);
            setImageMemoryCache(fileId, { buffer, mimeType });
            try {
              fs.writeFileSync(diskImagePath, buffer);
            } catch {}
            if (!res.headersSent) res.send(buffer);
          });
        }).on('error', (err) => {
          console.error('Telegram image proxy error:', err);
          if (!res.headersSent) {
            res.status(502).send('Error fetching image');
          }
        });
      };

      fetchImage(initialPath);
    } catch (err) {
      console.error('Telegram image route exception:', err);
      if (!res.headersSent) {
        res.status(500).send('Image proxy error');
      }
    }
  });

  // Unified React SPA handles both player (/) and Firebase-powered Admin Console (/admin)
  // Vite middleware setup (development vs production)
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.get(['/admin', '/admin/', '/admin.html'], async (req: Request, res: Response, next) => {
      try {
        const indexPath = path.join(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        const html = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        next(e);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.get(['/admin', '/admin/', '/admin.html'], (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Spotify-grade background pre-caching: warms core featured tracks safely without flooding Telegram sockets
  let isPreCaching = false;
  async function preCacheAllTracks() {
    if (isPreCaching) return;
    isPreCaching = true;
    try {
      const targetTracks = dynamicTracks.slice(0, 16);
      console.log(`[Ultra-Fast Cache] Checking pre-cache for ${targetTracks.length} priority tracks...`);
      const queue = [...targetTracks];
      const worker = async () => {
        while (queue.length > 0) {
          const track = queue.shift();
          if (!track || !track.fileId) continue;
          try {
            const existingCache = findAudioCacheFile(track.fileId, track.filePath);
            if (existingCache && fs.existsSync(existingCache.path)) {
              continue;
            }
            const cachedAudio = getAudioCachePath(track.fileId, track.filePath);
            if (!fs.existsSync(cachedAudio)) {
              let filePath = track.filePath || filePathCache[track.fileId];
              if (!filePath && track.fileId) {
                filePath = (await resolveTelegramFilePath(track.fileId)) || '';
              }
              if (filePath) {
                const telegramFileUrl = `https://api.telegram.org/file/bot${TELEGRAM_BOT_TOKEN}/${filePath}`;
                const tempPath = `${cachedAudio}.tmp.${Date.now()}`;
                await new Promise<void>((resolve) => {
                  const req = https.get(telegramFileUrl, { agent: telegramHttpsAgent, timeout: 15000 }, (tgRes) => {
                    if (tgRes.statusCode === 200) {
                      const ws = fs.createWriteStream(tempPath);
                      tgRes.pipe(ws);
                      ws.on('finish', () => {
                        fs.rename(tempPath, cachedAudio, () => {
                          console.log(`[Ultra-Fast Cache] ⚡ Cached track: "${track.title}" by ${track.artist}`);
                          resolve();
                        });
                      });
                      ws.on('error', () => {
                        try { fs.unlinkSync(tempPath); } catch {}
                        resolve();
                      });
                    } else {
                      resolve();
                    }
                  });
                  req.on('timeout', () => {
                    req.destroy();
                    resolve();
                  });
                  req.on('error', () => resolve());
                });
              }
            }
          } catch {
            // quiet fallback
          }
          await new Promise((r) => setTimeout(r, 120));
        }
      };

      await Promise.all([worker(), worker()]);
      console.log(`[Ultra-Fast Cache] Priority pre-caching finished! Remaining vault tracks stream on-demand with disk cache.`);
    } finally {
      isPreCaching = false;
    }
  }

  // Periodic read-only Telegram updates check (every 60s; never spams channel with pings/forwards)
  setInterval(() => {
    fetchTelegramUpdates().catch(() => {});
  }, 60000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NOVA Player server running on http://0.0.0.0:${PORT}`);
    setTimeout(() => {
      verifyTelegramBot()
        .then((ok) => ok ? fetchTelegramUpdates(undefined, true) : 0)
        .then(() => {
          if (telegramTokenStatus === 'ok' && dynamicTracks.length < 20) {
            return deepScanChannelVault(undefined);
          }
          return null;
        })
        .then(() => preCacheAllTracks())
        .catch(() => {});
    }, 1500);
  });
}

startServer();
