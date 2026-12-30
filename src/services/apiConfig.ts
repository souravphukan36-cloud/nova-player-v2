import { Capacitor } from '@capacitor/core';
import telegramFilePathsJson from '../data/telegramFilePaths.json';

/**
 * Direct Telegram Cloud CDN & API Resolution:
 * Enables 100% standalone audio streaming and image rendering across:
 * - Android APK (Capacitor WebView) on physical mobile phones
 * - Web Browser & PWA environments
 * - GitHub static deployments & localhost clones
 */

export const DEFAULT_TELEGRAM_BOT_TOKEN =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_TELEGRAM_BOT_TOKEN) ||
  '';

export const DEFAULT_TELEGRAM_CHANNEL_ID = '-1003542494794';

const STORAGE_KEY_CONFIG = 'nova_telegram_channel_config';
const STORAGE_CACHE_KEY = 'nova_tg_resolved_paths_v4';

// Strictly in-memory session token for cross-origin native APK <audio> elements (cannot send Authorization headers)
let inMemoryStreamAuthToken: string | null = null;
export function setStreamAuthToken(token: string | null) {
  inMemoryStreamAuthToken = token;
}
export function getStreamAuthToken(): string | null {
  return inMemoryStreamAuthToken;
}

const LEGACY_TELEGRAM_PATH_CACHE: Record<string, string> = {
  // Legacy baseline audio mappings
  'CQACAgUAAyEFAATTJi5KAAMEaqBCEBwPUmlyqTcWfoipPLVtC7kAAjc3AAL02QABVW7eevC-lMmhPQQ': 'music/file_146',
  'CQACAgUAAyEFAATTJi5KAAMFaqBCLba3K3viyRgu4Na7ln7vukQAAjg3AAL02QABVQevV5-sQ44CPQQ': 'music/file_151',
  'CQACAgUAAyEFAATTJi5KAAMHaqA-VHWYNBEJ_i_dtgh3LG1RjWQAAsAhAAKZfgFVbci9y_dlFhM9BA': 'music/file_150',
  'CQACAgUAAyEFAATTJi5KAAMLaqEdV_mpw1IVSY0lKkmjEGXmKNgAAkkiAAKZfglVTyWcug4Tcw09BA': 'music/file_152',
  'CQACAgUAAyEFAATTJi5KAAMMaqFGvSgVq_6LXDs30BNu8iVQ3R0AAqsiAAKZfglV4rXjZQ0AAd0ePQQ': 'music/file_153',
  'CQACAgUAAyEFAATTJi5KAAMNaqJrxdBQOWhCzraO4FYFiM1HUisAAmkkAAJ43xhVYlNm0ZoiGFY9BA': 'music/file_155',
  'CQACAgUAAyEFAATTJi5KAAMOaqMDbAUB0e5k6cBY53pwmcm3BiwAAmMmAAJ43xhVxq0mPZaPE2M9BA': 'music/file_154',
  'CQACAgUAAyEFAATTJi5KAAMWaqVQiNi6tERj-EPLcypjLCrbFrwAAtMgAAJSFSlVOlDM6c3xj1U9BA': 'music/file_156',
  'CQACAgUAAyEFAATTJi5KAAMXaqVdbmnRLq_no5gt3551AAF-tzh8AAL_IAACUhUpVV_Toj7i_CxKPQQ': 'music/file_157',
  'CQACAgUAAyEFAATTJi5KAAMoaqZjza0SgOWhP0ZLPgvjOlIFFwADFSEAAuafMVXIdun-EpLwaz0E': 'music/file_158',
  'CQACAgUAAyEFAATTJi5KAAMPaqdEbjkP-BkClAG8uhUChRhEYboAAioiAAJ43yBVc65XGg18R5g9BA': 'music/file_159',
  'CQACAgUAAyEFAATTJi5KAAMRaqdEciBcq_Oi6ITxKHZivW1iJFIAAmYiAAJ43yBVJY3mvGlpvE89BA': 'music/file_160',
  'CQACAgUAAyEFAATTJi5KAAMSaqdEc68fEiSv-jsP130j9ZTGCuMAAgshAAJSFSFVxnJpxksfpto9BA': 'music/file_161',
  'CQACAgUAAyEFAATTJi5KAAMUaqdEdKDph_plO7RTOtiXusbUqdoAAlwhAAJSFSFVOggH_w3abN89BA': 'music/file_149',
  'CQACAgUAAyEFAATTJi5KAAMVaqdEdMsNp8Vug3QuEDGvOLI0dm0AAjQfAAJSFSlVAvE-l__Lo4w9BA': 'music/file_148',
  'CQACAgUAAyEFAATTJi5KAAMpaqZwvPiQMJL6J98RQ3pt-xzbTtYAAj4iAALmnzlVYvW0CUMSrJU9BA': 'music/file_162',
  'CQACAgUAAyEFAATTJi5KAAMraqg_Q81zYqQjIIcB8OUFr672NkoAAl4hAAJOMkhVtiQNHA_O3Uo9BA': 'music/file_147',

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

// Pre-verified fast-path mappings combining bundled 158+ vault files + legacy map
export const DEFAULT_TELEGRAM_PATH_CACHE: Record<string, string> = {
  ...LEGACY_TELEGRAM_PATH_CACHE,
  ...((telegramFilePathsJson as { resolved?: Record<string, string> })?.resolved || {}),
};

let runtimeCache: Record<string, string> = { ...DEFAULT_TELEGRAM_PATH_CACHE };

try {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem(STORAGE_CACHE_KEY);
    if (saved) {
      runtimeCache = { ...DEFAULT_TELEGRAM_PATH_CACHE, ...JSON.parse(saved) };
    }
  }
} catch {
  // fallback
}

function persistRuntimeCache() {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(runtimeCache));
    }
  } catch {
    // ignore
  }
}

export function getActiveTelegramBotToken(): string {
  try {
    if (typeof window !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY_CONFIG);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          parsed?.botToken &&
          typeof parsed.botToken === 'string' &&
          parsed.botToken.includes(':') &&
          !parsed.botToken.includes('8846538187') &&
          !parsed.botToken.includes('8717270921')
        ) {
          return parsed.botToken.trim();
        }
      }
    }
  } catch {}
  return DEFAULT_TELEGRAM_BOT_TOKEN;
}

export function isRunningInNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (Capacitor.isNativePlatform()) return true;
    const platform = Capacitor.getPlatform();
    if (platform === 'android' || platform === 'ios') return true;
  } catch {}
  return (
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:' ||
    (window.location.hostname === 'localhost' && (window.location.port === '' || window.location.port === '80' || window.location.port === '443'))
  );
}

export function extractFileId(url: string | undefined): string | null {
  if (!url) return null;
  const match = url.match(/[?&]file_id=([^&]+)/);
  if (match) return decodeURIComponent(match[1]);
  if (url.startsWith('CQAC') || url.startsWith('AAMC')) return url;
  return null;
}

export function isSameOriginAudioUrl(url: string | undefined): boolean {
  if (!url) return false;
  if (url.startsWith('blob:') || url.startsWith('data:')) return true;
  if (url.startsWith('/')) return true;
  if (typeof window !== 'undefined' && url.startsWith(window.location.origin)) return true;
  return false;
}

export async function resolveTelegramFilePath(fileId: string, forceRefresh = false): Promise<string | null> {
  if (!forceRefresh) {
    if (runtimeCache[fileId]) return runtimeCache[fileId];
    if (DEFAULT_TELEGRAM_PATH_CACHE[fileId]) return DEFAULT_TELEGRAM_PATH_CACHE[fileId];
  }
  const token = getActiveTelegramBotToken();
  if (!token) {
    return runtimeCache[fileId] || DEFAULT_TELEGRAM_PATH_CACHE[fileId] || null;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`);
    if (res.ok) {
      const data = await res.json() as { ok: boolean; result?: { file_path?: string } };
      if (data.ok && data.result?.file_path) {
        runtimeCache[fileId] = data.result.file_path;
        persistRuntimeCache();
        return data.result.file_path;
      }
    }
  } catch (err) {
    console.warn('Direct Telegram getFile resolution error for fileId', fileId, err);
  }
  return runtimeCache[fileId] || DEFAULT_TELEGRAM_PATH_CACHE[fileId] || null;
}

export const LIVE_BACKEND_URL = 'https://nova-player-1.ai.studio';

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined' && isRunningInNativeApp()) {
    return LIVE_BACKEND_URL;
  }
  return '';
}

export const LOCAL_AUDIO_MAP: Record<string, string> = {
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

/**
 * Synchronous Audio URL Resolver
 * - On Android APK / static file clients: resolves cached Telegram CDN URL directly (never hits non-existent /api/telegram/audio)
 * - On Web Browser with Node/Express server: uses /api/telegram/audio proxy cleanly
 */
export function resolveAudioStreamUrl(url: string | undefined): string {
  if (!url) return '';
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }

  // Replace any stale bot token embedded inside old URLs with currently active bot token
  if (url.startsWith('https://api.telegram.org/file/bot')) {
    const activeToken = getActiveTelegramBotToken();
    if (activeToken) {
      return url.replace(/https:\/\/api\.telegram\.org\/file\/bot[^/]+\//, `https://api.telegram.org/file/bot${activeToken}/`);
    }
    return url;
  }

  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }

  const fileId = extractFileId(url);
  if (fileId) {
    const activeToken = getActiveTelegramBotToken();
    const native = isRunningInNativeApp();
    const cachedPath = runtimeCache[fileId] || DEFAULT_TELEGRAM_PATH_CACHE[fileId];
    if (native && activeToken && cachedPath) {
      return `https://api.telegram.org/file/bot${activeToken}/${cachedPath}`;
    }
    const params = new URLSearchParams();
    params.set('file_id', fileId);
    if (cachedPath) {
      params.set('path', cachedPath);
    }
    if (native && inMemoryStreamAuthToken) {
      params.set('st', inMemoryStreamAuthToken);
    }
    return `${getApiBaseUrl()}/api/telegram/audio?${params.toString()}`;
  }

  return url;
}

/**
 * Resolve direct Telegram CDN URL asynchronously (used as instant fallback when local /api proxy is unavailable,
 * such as static GitHub builds or Capacitor Android APKs)
 */
export async function resolveDirectTelegramAudioUrl(url: string | undefined, forceRefresh = false): Promise<string | null> {
  const fileId = extractFileId(url);
  if (!fileId) return null;
  const activeToken = getActiveTelegramBotToken();
  if (!activeToken) return null;
  const resolvedPath = await resolveTelegramFilePath(fileId, forceRefresh);
  if (!resolvedPath) return null;
  return `https://api.telegram.org/file/bot${activeToken}/${resolvedPath}`;
}

/**
 * Asynchronous Audio URL Resolver
 */
export async function resolveAudioStreamUrlAsync(url: string | undefined): Promise<string> {
  if (!url) return '';
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }

  const fileId = extractFileId(url);
  const inNative = isRunningInNativeApp();

  if (inNative && fileId) {
    const activeToken = getActiveTelegramBotToken();
    if (activeToken) {
      const directPath = await resolveTelegramFilePath(fileId);
      if (directPath) {
        return `https://api.telegram.org/file/bot${activeToken}/${directPath}`;
      }
    }
  }

  return resolveAudioStreamUrl(url);
}

export const DEFAULT_FILE_ID_TO_COVER: Record<string, string> = {
  'AAMCBQADIQUABNMmLkoAAwdqoD5UdZg0EQn-L922CHcsbVGNZAACwCEAApl-AVVtyL3L92UWEwEAB20AAz0E': '/covers/choo-lo.jpg',
  'AAMCBQADIQUABNMmLkoAAwtqoR1X-anDUhVJjSUqSaMQZeYo2AACSSIAApl-CVVPJZy6DhNzDQEAB20AAz0E': '/covers/kaahe-mose.jpg',
  'AAMCBQADIQUABNMmLkoAAwxqoUa9KBWr_otcOzfQE27yJVDdHQACqyIAApl-CVXiteNlDQAB3R4BAAdtAAM9BA': '/covers/raabta.jpg',
  'AAMCBQADIQUABNMmLkoAAw1qomvF0FA5aELOto7gVgWIzUdSKwACaSQAAnjfGFViU2bRmiIYVgEAB20AAz0E': '/covers/somewhere-only-we-know.jpg',
  'AAMCBQADIQUABNMmLkoAAw5qowNsBQHR7mTpwFjnenCZybcGLAACYyYAAnjfGFXGrSY9lo8TYwEAB20AAz0E': '/covers/jo-tum-mere-ho.jpg',
  'AAMCBQADIQUABNMmLkoAAxZqpVCI2Lq0RGP4Q8tzKmMsKtsWvAAC0yAAAlIVKVU6UMzpzfGPVQEAB20AAz0E': '/covers/dil-jhoom.jpg',
  'AAMCBQADIQUABNMmLkoAAxdqp0R5rJybi7fY-8PO0Ojxyt3ILgAC_yAAAlIVKVVf06I-4vwsSgEAB20AAz0E': '/covers/nadaan-parinde.jpg',
  'AAMCBQADIQUABNMmLkoAAxdqpV1uadEur-ejmC3fnnUAAX63OHwAAv8gAAJSFSlVX9OiPuL8LEoBAAdtAAM9BA': '/covers/nadaan-parinde.jpg',
  'AAMCBQADIQUABNMmLkoAAw9qp0RuOQ_4GQKUAby6FQKFGERhugACKiIAAnjfIFVzrlcaDXxHmAEAB20AAz0E': '/covers/surili-akhiyon-wale.jpg',
  'AAMCBQADIQUABNMmLkoAAxFqp0RyIFyr86LohPEodmK9bWIkUgACZiIAAnjfIFUljea8aWm8TwEAB20AAz0E': '/covers/bairan.jpg',
  'AAMCBQADIQUABNMmLkoAAxJqp0Rzrx8SJK_6Ow_XfSP1lMYK4wACCyEAAlIVIVXGcmnGSx-m2gEAB20AAz0E': '/covers/faasle.jpg',
  'AAMCBQADIQUABNMmLkoAAxRqp0R0oOmH-mU7tFM62Je6xtSp2gACXCEAAlIVIVU6CAf_Ddps3wEAB20AAz0E': '/covers/come-and-get-your-love.jpg',
  'AAMCBQADIQUABNMmLkoAAxVqp0R0yw2nxW6DdC4QMa84sjR2bQACNB8AAlIVKVUC8T6X_8ujjAEAB20AAz0E': '/covers/the-last-letter.jpg',
  'AAMCBQADIQUABNMmLkoAAylqpnC8-JAwkvon3xFDem37HNtO1gACPiIAAuafOVVi9bQJQxKslQEAB20AAz0E': '/covers/black-star.jpg',
  'AAMCBQADIQUABNMmLkoAAytqqD9DzXNipCMghwHw5QWvrvY2SgACXiEAAk4ySFW2JA0cD87dSgEAB20AAz0E': '/covers/muntazir.jpg',
};

/**
 * Image / Thumbnail URL Resolver
 * Resolves local cover art paths, Telegram CDN artworks, or external images
 */
export function resolveImageUrl(url: string | undefined): string {
  if (!url) return '';
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }

  if (url.startsWith('/covers/')) {
    return url;
  }

  const fileId = extractFileId(url);
  if (fileId) {
    if (DEFAULT_FILE_ID_TO_COVER[fileId]) {
      return DEFAULT_FILE_ID_TO_COVER[fileId];
    }
    const cachedPath = runtimeCache[fileId] || DEFAULT_TELEGRAM_PATH_CACHE[fileId];
    if (isRunningInNativeApp() && cachedPath) {
      const activeToken = getActiveTelegramBotToken();
      if (activeToken) {
        return `https://api.telegram.org/file/bot${activeToken}/${cachedPath}`;
      }
    }
    const apiBase = getApiBaseUrl();
    const params = new URLSearchParams();
    params.set('file_id', fileId);
    if (cachedPath) params.set('path', cachedPath);
    if (isRunningInNativeApp() && inMemoryStreamAuthToken) params.set('st', inMemoryStreamAuthToken);
    return `${apiBase}/api/telegram/image?${params.toString()}`;
  }

  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }

  return url;
}
