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
  }
} catch (e) {
  console.warn('Could not load tracks DB:', e);
}

function saveTracksDb() {
  try {
    fs.writeFileSync(TRACKS_DB_PATH, JSON.stringify({
      lastUpdateId: lastTelegramUpdateId,
      tracks: dynamicTracks
    }, null, 2));
  } catch (e) {
    console.warn('Could not save tracks DB:', e);
  }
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
  maxSockets: 4,
  timeout: 12000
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

// Intelligent metadata cleaner for uploaded audio files: respects existing title and performer!
function cleanAudioMetadata(rawTitle: string, rawPerformer: string): { title: string; artist: string } {
  let title = (rawTitle || '').trim();
  let artist = (rawPerformer || '').trim();

  // Strip file extension if embedded in title
  title = title
    .replace(/\.(mp3|flac|wav|m4a|aac|ogg|opus|mp4)$/i, '')
    .replace(/\b(128kbps|320kbps|128k|320k|m4a_128k|mp3_320k|official audio|lyrics)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!title) {
    title = 'Telegram Audio';
  }
  if (!artist) {
    artist = 'Indie Artist';
  }

  return { title, artist };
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

async function prewarmTrackCache(fileId: string, filePath?: string) {
  if (!fileId && !filePath) return;
  const key = fileId || filePath || '';
  if (prewarmingSet.has(key)) return;
  const cachedFilePath = getAudioCachePath(fileId, filePath);
  if (fs.existsSync(cachedFilePath)) return;

  prewarmingSet.add(key);
  try {
    let path = filePath;
    if (!path && fileId) {
      path = (await resolveTelegramFilePath(fileId)) || undefined;
    }
    if (!path) {
      prewarmingSet.delete(key);
      return;
    }
    const telegramFileUrl = `https://api.telegram.org/file/bot${TELEGRAM_BOT_TOKEN}/${path}`;
    const tempPath = `${cachedFilePath}.prewarm.${Date.now()}`;
    const req = https.get(telegramFileUrl, (res) => {
      if (res.statusCode === 200) {
        const ws = fs.createWriteStream(tempPath);
        res.pipe(ws);
        ws.on('finish', () => {
          fs.rename(tempPath, cachedFilePath, (err) => {
            prewarmingSet.delete(key);
            if (!err) {
              console.log(`[Pre-buffer Engine] Pre-buffered track to cache: ${path}`);
            }
          });
        });
        ws.on('error', () => {
          prewarmingSet.delete(key);
          try { fs.unlinkSync(tempPath); } catch {}
        });
      } else {
        prewarmingSet.delete(key);
      }
    });
    req.on('error', () => {
      prewarmingSet.delete(key);
      try { fs.unlinkSync(tempPath); } catch {}
    });
  } catch {
    prewarmingSet.delete(key);
  }
}

function prewarmAllTracks() {
  setTimeout(async () => {
    for (const tr of dynamicTracks.slice(0, 15)) {
      if (tr.fileId) {
        await prewarmTrackCache(tr.fileId, tr.filePath);
      }
    }
  }, 1000);
}

let isFetchingUpdates = false;
let lastFetchTime = 0;
let lastTelegramSyncAt = 0;
let lastTelegramAddedCount = 0;

// Helper: Query Telegram Bot API for new updates / files with fast timeout and non-blocking safety
async function fetchTelegramUpdates(customToken?: string, force = false) {
  const now = Date.now();
  // Debounce background calls: don't hit Telegram if fetched within last 60 seconds unless forced
  if (!force && now - lastFetchTime < 60000) {
    return;
  }
  if (isFetchingUpdates) {
    return;
  }

  const tokenToUse = (customToken && !customToken.includes('8846538187') && !customToken.includes('8717270921')) ? customToken : TELEGRAM_BOT_TOKEN;
  if (!tokenToUse) return;
  isFetchingUpdates = true;
  lastFetchTime = now;

  try {
    const url = `https://api.telegram.org/bot${tokenToUse}/getUpdates?allowed_updates=["channel_post","message","edited_channel_post","edited_message"]&limit=100&offset=${lastTelegramUpdateId + 1}`;
    // 3.5-second timeout so it never blocks or causes long hanging connections
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);

    let res: any;
    try {
      res = await fetch(url, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }

    if (!res || !res.ok) return;
    const data = await res.json() as any;
    let updatesList: any[] = [];
    if (data.ok && Array.isArray(data.result) && data.result.length > 0) {
      updatesList = data.result;
    } else {
      // Fallback: check recent updates without offset to guarantee any recent channel post is captured
      try {
        const fallbackUrl = `https://api.telegram.org/bot${tokenToUse}/getUpdates?allowed_updates=["channel_post","message","edited_channel_post","edited_message"]&limit=50&offset=-50`;
        const fbController = new AbortController();
        const fbTimer = setTimeout(() => fbController.abort(), 3500);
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
        const audio = msg.audio || msg.document || msg.voice;
        const isAudio = audio && (
          audio.mime_type?.startsWith('audio/') ||
          audio.mime_type === 'application/ogg' ||
          audio.mime_type === 'video/mp4' ||
          audio.file_name?.match(/\.(mp3|flac|wav|m4a|aac|ogg|opus|wma|mp4)$/i) ||
          Boolean(msg.voice)
        );

        if (isAudio) {
          const fileId = audio.file_id;
          const fileUniqueId = audio.file_unique_id || '';
          
          // Determine correct MIME type
          let mime = audio.mime_type || 'audio/mpeg';
          if (mime === 'audio/m4a' || audio.file_name?.endsWith('.m4a') || audio.file_name?.endsWith('.mp4')) {
            mime = 'audio/mp4';
          }
          fileMimeCache[fileId] = mime;

          // Check if already in dynamicTracks
          const exists = dynamicTracks.some(t => t.fileId === fileId || (audio.title && t.title.toLowerCase() === audio.title.toLowerCase()));
          if (!exists) {
            // Retrieve file path from Telegram or fallback
            let filePath = await resolveTelegramFilePath(fileId);
            if (!filePath) {
              filePath = `music/${fileId}`;
            }
            fileMimeCache[filePath] = mime;
            const rawCaption = msg.caption || '';
            const rawPerformer = audio.performer || (rawCaption.includes('-') ? rawCaption.split('-')[0].trim() : 'Indie Artist');
            const rawTitle = audio.title || (rawCaption.includes('-') ? rawCaption.split('-')[1].trim() : (rawCaption || audio.file_name?.replace(/\.[^/.]+$/, '') || 'Telegram Audio'));
            const { title, artist } = cleanAudioMetadata(rawTitle, rawPerformer);
            const ext = (mime === 'audio/mp4' || audio.file_name?.endsWith('.m4a')) ? 'm4a' : 'mp3';

            // Unique Track ID
            const uniqueTrackId = `tg-${fileUniqueId || 'song-' + (msg.message_id || Date.now()) || fileId.slice(-12)}`;

            // Cover art: use Telegram audio thumbnail if available, or fallback
            const thumbFileId = audio.thumbnail?.file_id || audio.thumb?.file_id;
            let coverArt = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=800&auto=format&fit=crop&q=80';
            if (thumbFileId) {
              coverArt = `/api/telegram/image?file_id=${thumbFileId}`;
            } else if (artist === 'Anuv Jain') {
              coverArt = 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=800&auto=format&fit=crop&q=80';
            }

            const newTrack = {
              id: uniqueTrackId,
              fileId,
              filePath,
              title,
              artist,
              album: 'NOVA Private Library',
              duration: audio.duration || 240,
              format: ext as any,
              coverArt,
              audioUrl: `/api/telegram/audio?file_id=${encodeURIComponent(fileId)}`,
              synthPreset: 'acoustic',
              genre: 'Telegram Cloud Music',
              folder: `NOVA Private Library / ${artist}`,
              year: new Date().getFullYear(),
              bitRate: '320 kbps (Telegram Cloud Master)',
              playCount: 0,
              isFavorite: false,
              dateAdded: (msg.date || Math.floor(Date.now() / 1000)) * 1000,
              lyrics: [
                { time: 0, text: `♪ Now Playing ${title} by ${artist} ♪` }
              ]
            };

            dynamicTracks.unshift(newTrack);
            hasUpdates = true;
            console.log(`[Telegram Sync] Discovered new track: "${title}" by "${artist}" (fileId: ${fileId})`);
            prewarmTrackCache(fileId, filePath);
          }
        }
      }
      if (hasUpdates) {
        saveTracksDb();
      }
      lastTelegramSyncAt = Date.now();
    }
  } catch (err: any) {
    if (err?.name !== 'AbortError' && !err?.message?.includes('aborted') && !err?.message?.includes('timeout')) {
      console.warn('Telegram updates check note:', err?.message || err);
    }
  } finally {
    isFetchingUpdates = false;
  }
}

let isDeepScanning = false;
async function deepScanChannelVault(recentLimit?: number) {
  if (isDeepScanning) return;
  isDeepScanning = true;
  console.log(`[Telegram Vault Scanner] Starting ${recentLimit ? `recent (${recentLimit})` : 'full historical'} scan of channel...`);
  try {
    let maxId = 215;
    try {
      const pingRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: TELEGRAM_CHANNEL_ID, text: 'sync_init', disable_notification: true })
      });
      if (pingRes.ok) {
        const pingData = await pingRes.json() as any;
        if (pingData.ok && pingData.result?.message_id) {
          maxId = pingData.result.message_id;
          await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/deleteMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: TELEGRAM_CHANNEL_ID, message_id: maxId })
          }).catch(() => {});
        }
      }
    } catch {}

    const minId = recentLimit && recentLimit > 0 ? Math.max(1, maxId - recentLimit) : 1;
    console.log(`[Telegram Vault Scanner] Scanning message IDs from ${maxId} down to ${minId}...`);
    let addedCount = 0;

    for (let mid = maxId; mid >= minId; mid--) {
      try {
        const fwdRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/forwardMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: TELEGRAM_CHANNEL_ID,
            from_chat_id: TELEGRAM_CHANNEL_ID,
            message_id: mid,
            disable_notification: true
          })
        });

        if (fwdRes.ok) {
          const fwdData = await fwdRes.json() as any;
          if (fwdData.ok && fwdData.result) {
            const newMsgId = fwdData.result.message_id;
            const msg = fwdData.result;

            fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/deleteMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ chat_id: TELEGRAM_CHANNEL_ID, message_id: newMsgId })
            }).catch(() => {});

            const audio = msg.audio || msg.document || msg.voice;
            if (audio) {
              const mime = audio.mime_type || '';
              const fname = audio.file_name || '';
              const isAudio = mime.startsWith('audio/') || mime === 'application/ogg' || /\.(mp3|m4a|wav|flac|aac|ogg)$/i.test(fname);

              if (isAudio) {
                const fileId = audio.file_id;
                const uniqueId = audio.file_unique_id || String(mid);

                const exists = dynamicTracks.some((t: any) => t.fileId === fileId || (audio.title && t.title.toLowerCase() === audio.title.toLowerCase()));
                if (!exists) {
                  let rawTitle = audio.title || fname?.replace(/\.[^/.]+$/, '') || `Track ${mid}`;
                  rawTitle = rawTitle.replace(/\(PenduJatt\.Com\.Se\)|\(PenduJatt\.Com\)|\[.*?\]/gi, '').trim();
                  const rawArtist = audio.performer || 'Zubeen Garg';
                  const duration = audio.duration || 240;
                  const fmt = (fname.toLowerCase().endsWith('.m4a') || mime === 'audio/mp4') ? 'm4a' : 'mp3';

                  const thumb = audio.thumbnail || audio.thumb;
                  const thumbFileId = thumb?.file_id;
                  const coverArt = thumbFileId
                    ? `/api/telegram/image?file_id=${thumbFileId}`
                    : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=800&auto=format&fit=crop&q=80';

                  const track = {
                    id: `tg-vault-${uniqueId}`,
                    fileId,
                    title: rawTitle,
                    artist: rawArtist,
                    album: 'NOVA Private Vault',
                    duration,
                    format: fmt,
                    coverArt,
                    audioUrl: `/api/telegram/audio?file_id=${fileId}`,
                    genre: 'Assamese / Regional Master',
                    folder: `NOVA Private Library / ${rawArtist}`,
                    year: 2024,
                    bitRate: '320 kbps (Telegram Studio Master)',
                    playCount: 0,
                    isFavorite: false,
                    dateAdded: (msg.date || Math.floor(Date.now() / 1000)) * 1000,
                    lyrics: [{ time: 0, text: `♪ ${rawTitle} - ${rawArtist} ♪` }]
                  };

                  if (recentLimit && recentLimit > 0) {
                    dynamicTracks.unshift(track);
                  } else {
                    dynamicTracks.push(track);
                  }
                  addedCount++;
                  console.log(`[Telegram Vault Scanner] Added [${dynamicTracks.length}]: "${rawTitle}" by "${rawArtist}"`);
                }
              }
            }
          }
        }
      } catch {}
      await new Promise(r => setTimeout(r, 40));
    }

    if (addedCount > 0) {
      saveTracksDb();
      console.log(`[Telegram Vault Scanner] Completed! Added ${addedCount} new songs. Total dynamic tracks: ${dynamicTracks.length}`);
    }
    lastTelegramSyncAt = Date.now();
    lastTelegramAddedCount = addedCount;
  } catch (err) {
    console.warn('[Telegram Vault Scanner] Error:', err);
  } finally {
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
    const mode = req.query.mode === 'full' ? undefined : 30;
    deepScanChannelVault(mode).then(() => preCacheAllTracks()).catch(() => {});
    res.json({
      success: true,
      mode: mode ? 'recent' : 'full',
      message: mode ? 'Recent channel scan started in background' : 'Full Telegram vault scan started in background',
      currentTracks: dynamicTracks.length,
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

    // Check for any new updates in background (non-blocking)
    fetchTelegramUpdates().catch(() => {});
    // Warm track cache in background for 0-second fast playback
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

    res.json({
      success: true,
      channel: 'NOVA Private Library',
      tracks: finalizedTracks,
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
      try {
        const { statusCode, body } = await httpsGetJson(`https://api.telegram.org/bot${customToken}/getMe`, 6000);
        if (statusCode === 200 && body?.ok) {
          tokenValid = true;
          telegramTokenStatus = 'ok';
          TELEGRAM_BOT_TOKEN = customToken;
          if (customChannel) TELEGRAM_CHANNEL_ID = customChannel;
          try {
            fs.writeFileSync(TELEGRAM_CONFIG_FILE, JSON.stringify({ botToken: TELEGRAM_BOT_TOKEN, channelId: TELEGRAM_CHANNEL_ID, updatedAt: Date.now() }, null, 2));
          } catch {}
        } else if (statusCode === 401) {
          tokenValid = false;
          telegramTokenStatus = 'unauthorized';
        }
      } catch {}
    }

    await fetchTelegramUpdates(customToken || TELEGRAM_BOT_TOKEN, true);
    await deepScanChannelVault(25).catch(() => {});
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
      success: true,
      tokenValid,
      telegramTokenStatus,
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
        botConnected: Boolean(TELEGRAM_BOT_TOKEN),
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

    // 2. Cache Miss: Stream from Telegram using non-blocking wire-speed pipeline
    const cacheKey = fileId || filePath;
    const diskTarget = getAudioCachePath(fileId || filePath, filePath);

    let active = activeAudioDownloads.get(cacheKey);

    if (!active || active.failed) {
      const tempPath = `${diskTarget}.tmp.${Date.now()}`;
      const writeStream = fs.createWriteStream(tempPath);
      active = {
        key: cacheKey,
        diskTarget,
        tempPath,
        writeStream,
        chunks: [],
        totalBytes: 0,
        contentLength: 0,
        contentType,
        clients: new Set(),
        completed: false,
        failed: false,
      };
      activeAudioDownloads.set(cacheKey, active);

      const notifyClientsReady = (act: ActiveAudioDownload) => {
        for (const client of act.clients) {
          if (client.headersSent || client.writableEnded) continue;
          client.setHeader('Content-Type', act.contentType || contentType);
          client.setHeader('Accept-Ranges', 'bytes');
          setSafeCorsHeaders(client.req as Request, client);
          client.setHeader('Cache-Control', 'private, max-age=3600');
          client.setHeader('X-Cache-Status', 'MISS-STREAMING');
          if (act.contentLength > 0) {
            client.setHeader('Content-Length', act.contentLength);
          }
          if (client.req.method === 'HEAD') {
            client.status(200).end();
            act.clients.delete(client);
          }
        }
      };

      const failClients = (act: ActiveAudioDownload, code: number, msg: string) => {
        act.failed = true;
        try { act.writeStream.close(); } catch {}
        try { fs.unlinkSync(tempPath); } catch {}
        activeAudioDownloads.delete(cacheKey);
        for (const client of act.clients) {
          if (!client.headersSent && !client.writableEnded) {
            client.status(code).send(msg);
          } else if (!client.writableEnded) {
            try { client.end(); } catch {}
          }
        }
        act.clients.clear();
      };

      const startDownload = (pathToUse: string, isRetry = false) => {
        const telegramFileUrl = `https://api.telegram.org/file/bot${TELEGRAM_BOT_TOKEN}/${pathToUse}`;
        const reqTg = https.get(telegramFileUrl, { agent: telegramHttpsAgent }, (tgRes) => {
          const statusCode = tgRes.statusCode || 200;
          if (statusCode === 401) {
            telegramTokenStatus = 'unauthorized';
            console.warn('[Audio Stream] Telegram Bot Token rejected (HTTP 401). Update token in Cloud Settings or TELEGRAM_BOT_TOKEN env.');
            tgRes.resume();
            failClients(active!, 401, 'Telegram Bot Token unauthorized (401)');
            return;
          }
          if (statusCode >= 400) {
            console.warn(`[Audio Stream] Telegram CDN responded with HTTP ${statusCode} for path: ${pathToUse}`);
            tgRes.resume();
            if (!isRetry && fileId) {
              resolveTelegramFilePath(fileId, true).then((freshPath) => {
                if (freshPath && freshPath !== pathToUse) {
                  startDownload(freshPath, true);
                } else {
                  failClients(active!, statusCode, 'Audio stream not available');
                }
              }).catch(() => {
                failClients(active!, statusCode, 'Audio stream not available');
              });
              return;
            }

            failClients(active!, statusCode, 'Audio stream not available');
            return;
          }

          telegramTokenStatus = 'ok';
          if (tgRes.headers['content-length']) {
            active!.contentLength = parseInt(tgRes.headers['content-length'] as string, 10);
          }
          if (tgRes.headers['content-type']) {
            active!.contentType = tgRes.headers['content-type'];
          }

          notifyClientsReady(active!);

          tgRes.on('data', (chunk: Buffer) => {
            active!.totalBytes += chunk.length;
            try { active!.writeStream.write(chunk); } catch {}
            if (active!.totalBytes < 5 * 1024 * 1024) {
              active!.chunks.push(chunk);
            }
            for (const client of active!.clients) {
              if (!client.writableEnded) {
                try { client.write(chunk); } catch {}
              }
            }
          });

          tgRes.on('end', () => {
            active!.completed = true;
            active!.writeStream.end(() => {
              fs.rename(tempPath, diskTarget, (err) => {
                if (!err) {
                  console.log(`[Audio Cache] Successfully saved track to disk cache: ${path.basename(diskTarget)} (${active!.totalBytes} bytes)`);
                }
              });
            });
            for (const client of active!.clients) {
              if (!client.writableEnded) {
                try { client.end(); } catch {}
              }
            }
            activeAudioDownloads.delete(cacheKey);
          });

          tgRes.on('error', (err) => {
            console.warn('[Audio Stream] Telegram download error:', err);
            failClients(active!, 502, 'Upstream audio error');
          });
        });

        reqTg.on('error', (err) => {
          console.warn('[Audio Stream] Telegram request error:', err);
          failClients(active!, 502, 'Upstream audio error');
        });
      };

      active.clients.add(res);
      res.on('close', () => {
        active?.clients.delete(res);
      });
      startDownload(filePath);
      return;
    }

    // Join existing active download
    res.setHeader('Content-Type', active.contentType || contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    setSafeCorsHeaders(req, res);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Cache-Status', 'MISS-STREAMING');

    if (active.contentLength > 0) {
      res.setHeader('Content-Length', active.contentLength);
    }

    if (req.method === 'HEAD' && active.chunks.length > 0) {
      res.status(200).end();
      return;
    }

    if (active.chunks.length > 0) {
      for (const chunk of active.chunks) {
        if (!res.writableEnded) {
          try { res.write(chunk); } catch {}
        }
      }
    }

    if (active.completed) {
      if (!res.writableEnded) res.end();
      return;
    }

    active.clients.add(res);
    res.on('close', () => {
      active?.clients.delete(res);
    });
  });

  // In-memory cache for fetched Telegram images to make album artwork load instantly
  const imageMemoryCache: Map<string, { buffer: Buffer; mimeType: string }> = new Map();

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
          imageMemoryCache.set(fileId, { buffer, mimeType });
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
        imageMemoryCache.set(fileId, { buffer, mimeType });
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
            imageMemoryCache.set(fileId, { buffer, mimeType });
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

  // Periodic background check for Telegram bot updates (every 60s)
  setInterval(() => {
    fetchTelegramUpdates().catch(() => {});
  }, 60000);

  // Periodic recent channel post scan (every 3 min) so dev & published servers both stay in sync
  setInterval(() => {
    deepScanChannelVault(25).catch(() => {});
  }, 180000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NOVA Player server running on http://0.0.0.0:${PORT}`);
    setTimeout(() => {
      fetchTelegramUpdates()
        .then(() => deepScanChannelVault(dynamicTracks.length < 20 ? undefined : 25))
        .then(() => preCacheAllTracks())
        .catch(() => {});
    }, 1500);
  });
}

startServer();
