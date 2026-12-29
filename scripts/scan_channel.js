import https from 'https';
import fs from 'fs';
import path from 'path';

function loadConfig() {
  let token = process.env.TELEGRAM_BOT_TOKEN || '';
  let channelId = process.env.TELEGRAM_CHANNEL_ID || '-1003542494794';
  const cfgPath = path.join(process.cwd(), '.cache', 'telegram_config.json');
  if (!token && fs.existsSync(cfgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
      if (parsed?.botToken) token = String(parsed.botToken).trim();
      if (parsed?.channelId) channelId = String(parsed.channelId).trim();
    } catch {}
  }
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN not set in env or .cache/telegram_config.json');
  }
  return { token, channelId };
}

const { token: TOKEN, channelId: CHANNEL_ID } = loadConfig();

const agent = new https.Agent({ keepAlive: true, maxSockets: 4 });

function post(method, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = https.request(`https://api.telegram.org/bot${TOKEN}/${method}`, {
      method: 'POST',
      agent,
      timeout: 12000,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function getJson(method, params = {}) {
  const qs = new URLSearchParams(params).toString();
  const url = `https://api.telegram.org/bot${TOKEN}/${method}${qs ? '?' + qs : ''}`;
  return new Promise((resolve, reject) => {
    const req = https.get(url, { agent, timeout: 12000 }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(body) });
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

function cleanTitle(title, filename) {
  let t = title || filename || 'NOVA Track';
  t = t.replace(/\(PenduJatt\.Com\.Se\)|\(PenduJatt\.Com\)|\[.*?\]/gi, '').trim();
  t = t.replace(/\.(mp3|m4a|wav|flac|aac|ogg)$/gi, '').trim();
  return t;
}

async function resolveFilePath(fileId) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { status, body } = await getJson('getFile', { file_id: fileId });
      if (status === 200 && body?.ok && body?.result?.file_path) {
        return { path: body.result.file_path, tooBig: false };
      }
      if (status === 400 && String(body?.description || '').includes('file is too big')) {
        return { path: null, tooBig: true };
      }
      if (status === 429 && body?.parameters?.retry_after) {
        await new Promise(r => setTimeout(r, Math.min(5000, body.parameters.retry_after * 1000)));
        continue;
      }
      return { path: null, tooBig: false };
    } catch {
      if (attempt === 0) await new Promise(r => setTimeout(r, 300));
    }
  }
  return { path: null, tooBig: false };
}

async function run() {
  console.log(`Scanning channel ${CHANNEL_ID} with current bot...`);
  let maxId = 235;
  if (process.argv.includes('--full')) {
    try {
      const init = await post('sendMessage', {
        chat_id: CHANNEL_ID,
        text: 'sync_init',
        disable_notification: true
      });
      if (init && init.ok && init.result && init.result.message_id) {
        maxId = init.result.message_id;
        await post('deleteMessage', { chat_id: CHANNEL_ID, message_id: maxId }).catch(() => {});
      }
    } catch (e) {
      console.warn('Using default maxId:', maxId, e?.message);
    }
  }

  console.log(`Scanning message IDs from ${maxId} down to 1...`);
  const scannedTracks = [];
  const seenFileIds = new Set();
  const resolvedPaths = {};
  const tooBigIds = [];
  const titleToPath = new Map();

  for (let mid = maxId; mid >= 1; mid--) {
    try {
      const fwd = await post('forwardMessage', {
        chat_id: CHANNEL_ID,
        from_chat_id: CHANNEL_ID,
        message_id: mid,
        disable_notification: true
      });

      if (fwd && fwd.ok && fwd.result) {
        const newMsgId = fwd.result.message_id;
        const msg = fwd.result;
        post('deleteMessage', { chat_id: CHANNEL_ID, message_id: newMsgId }).catch(() => {});

        const audio = msg.audio || msg.document || msg.voice;
        if (audio) {
          const mime = audio.mime_type || '';
          const fname = audio.file_name || '';
          const isAudio = mime.startsWith('audio/') || mime === 'application/ogg' || /\.(mp3|m4a|wav|flac|aac|ogg)$/i.test(fname);

          if (isAudio) {
            const fileId = audio.file_id;
            const uniqueId = audio.file_unique_id || String(mid);

            if (!seenFileIds.has(fileId)) {
              seenFileIds.add(fileId);

              const rawTitle = audio.title || fname || `Track ${mid}`;
              const artist = audio.performer || 'Zubeen Garg';
              const title = cleanTitle(rawTitle, fname);
              const duration = audio.duration || 240;
              const fmt = (fname.toLowerCase().endsWith('.m4a') || mime === 'audio/mp4') ? 'm4a' : 'mp3';

              const thumb = audio.thumbnail || audio.thumb;
              const thumbFileId = thumb ? thumb.file_id : null;
              const coverArt = thumbFileId
                ? `/api/telegram/image?file_id=${thumbFileId}`
                : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=800&auto=format&fit=crop&q=80';

              const resPath = await resolveFilePath(fileId);
              if (resPath.path) {
                resolvedPaths[fileId] = resPath.path;
                const normTitle = title.toLowerCase().replace(/[^a-z0-9]/g, '');
                if (!titleToPath.has(normTitle)) titleToPath.set(normTitle, resPath.path);
              } else if (resPath.tooBig) {
                tooBigIds.push(fileId);
              }

              const track = {
                id: `tg-vault-${uniqueId}`,
                fileId,
                ...(resPath.path ? { filePath: resPath.path } : {}),
                title,
                artist,
                album: 'NOVA Private Vault',
                duration,
                format: fmt,
                coverArt,
                audioUrl: `/api/telegram/audio?file_id=${fileId}`,
                genre: 'Assamese / Regional Master',
                folder: `NOVA Private Library / ${artist}`,
                year: 2024,
                bitRate: '320 kbps (Telegram Studio Master)',
                playCount: 0,
                isFavorite: false,
                dateAdded: (msg.date || Math.floor(Date.now() / 1000)) * 1000,
                lyrics: [
                  { time: 0, text: `♪ ${title} - ${artist} ♪` }
                ]
              };

              scannedTracks.push(track);
              console.log(`[${scannedTracks.length}] Mid ${mid}: "${title}" by "${artist}" (${fmt}, ${duration}s) -> ${resPath.path || (resPath.tooBig ? 'TOO_BIG' : 'UNRESOLVED')}`);
            }
          }
        }
      } else if (fwd && fwd.error_code === 429 && fwd.parameters?.retry_after) {
        const waitMs = Math.min(8000, (fwd.parameters.retry_after + 1) * 1000);
        console.log(`Rate limit hit at mid ${mid}, waiting ${waitMs}ms...`);
        await new Promise(r => setTimeout(r, waitMs));
        mid++;
        continue;
      }
    } catch {
      // skip deleted/empty message IDs
    }

    await new Promise(r => setTimeout(r, 35));
  }

  // Fallback-map any tooBig tracks (e.g., Mon Jaai > 20MB) to a matching M4A version if present
  for (const tr of scannedTracks) {
    if (tooBigIds.includes(tr.fileId) && !resolvedPaths[tr.fileId]) {
      const key = tr.title.toLowerCase().replace(/[^a-z0-9]/g, '');
      const fallback = titleToPath.get(key) ||
        Array.from(titleToPath.entries()).find(([k]) => k.includes('monjai') && key.includes('monjai'))?.[1];
      if (fallback) {
        resolvedPaths[tr.fileId] = fallback;
        tr.filePath = fallback;
        console.log(`Mapped too-big track "${tr.title}" -> ${fallback}`);
      }
    }
  }

  console.log(`\nScan finished! Recovered ${scannedTracks.length} tracks (${Object.keys(resolvedPaths).length} resolved paths, ${tooBigIds.length} tooBig).`);

  const destTs = path.join(process.cwd(), 'src', 'data', 'telegramRecoveredTracks.ts');
  const tsContent = `import { Track } from '../types';\n\nexport const TELEGRAM_VAULT_TRACKS: Track[] = ${JSON.stringify(scannedTracks, null, 2)} as Track[];\n`;
  fs.writeFileSync(destTs, tsContent, 'utf-8');

  const destPaths = path.join(process.cwd(), 'src', 'data', 'telegramFilePaths.json');
  fs.writeFileSync(destPaths, JSON.stringify({ resolved: resolvedPaths, too_big: tooBigIds }, null, 2), 'utf-8');

  const cacheDir = path.join(process.cwd(), '.cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(path.join(cacheDir, 'resolved_tg_paths.json'), JSON.stringify({ resolved: resolvedPaths, too_big: tooBigIds }, null, 2), 'utf-8');

  console.log(`Saved ${destTs} and ${destPaths}`);

  // Print featured matches
  const featured = ['tu kya jaane', 'tu bata', 'husn', 'inaam', 'gul', 'baarishein', 'baarishein (acoustic)', 'antariksh'];
  console.log('\n--- FEATURED TRACK MATCHES ---');
  for (const name of featured) {
    const match = scannedTracks.find(t => t.title.toLowerCase().trim() === name);
    if (match) {
      console.log(`${name} => fileId=${match.fileId} | path=${match.filePath || 'N/A'}`);
    } else {
      console.log(`${name} => NOT FOUND`);
    }
  }
}

run().catch(console.error);
