import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Build-time YouTube thumbnail fetcher with a soft-fail contract.
 *
 * Thumbnails are downloaded once, optionally resized to WebP when `sharp` is
 * installed (or stored as content-addressed JPEG otherwise), and cached on disk
 * in `cacheDir` (default `.cache/youtube-thumbs/`).
 *
 * Files are content-addressed as `<id>.<settings>.<content>.(webp|jpg)`:
 * - `<settings>` hashes the resize/quality pipeline, so changing options re-encodes;
 * - `<content>` hashes the encoded bytes, so URLs are immutable and cache-bustable.
 *
 * A warm cache hit costs zero network requests. A video YouTube definitively
 * reports as missing (400/403/404 on every variant) is asked about only once via
 * a `<id>.missing` marker; transient failures (timeouts, offline, 5xx) are never
 * remembered and retry on the next build.
 */

export const DEFAULT_CACHE_DIR = '.cache/youtube-thumbs';
export const DEFAULT_PUBLIC_PREFIX = '/yt-thumbs';
export const DEFAULT_THUMB_WIDTH = 640;
export const DEFAULT_WEBP_QUALITY = 70;
export const DEFAULT_FETCH_TIMEOUT_MS = 8000;

/** `maxresdefault` is 16:9 but missing for some videos; `hqdefault` always exists. */
const SOURCE_VARIANTS = ['maxresdefault', 'hqdefault'];

/** Matches `<id>.<settings>.<content>.(webp|jpg)` cache/public filenames. */
export const THUMB_FILENAME_RE = /^[A-Za-z0-9_-]{11}\.[0-9a-f]{6}\.[0-9a-f]{10}\.(?:webp|jpg)$/;

const sha256 = (input) => crypto.createHash('sha256').update(input).digest('hex');
const isDefinitiveMiss = (error) => [400, 403, 404].includes(error?.status);

const inflight = new Map();

/**
 * Normalize a public URL path prefix (leading slash, no trailing slash).
 * @param {string} [prefix]
 * @returns {string}
 */
export function normalizePublicPrefix(prefix = DEFAULT_PUBLIC_PREFIX) {
  const trimmed = String(prefix).replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/**
 * Resolve thumbnail options with defaults.
 * @param {object} [options]
 */
export function normalizeThumbnailOptions(options = {}) {
  const cacheDir = path.resolve(process.cwd(), options.cacheDir ?? DEFAULT_CACHE_DIR);
  const publicPrefix = normalizePublicPrefix(options.publicPrefix ?? DEFAULT_PUBLIC_PREFIX);
  const width = options.width ?? DEFAULT_THUMB_WIDTH;
  const quality = options.quality ?? DEFAULT_WEBP_QUALITY;
  const fetchTimeoutMs = options.fetchTimeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const settingsTag = sha256(
    JSON.stringify({ width, quality, sourceVariants: SOURCE_VARIANTS, v: 1 })
  ).slice(0, 6);

  return {
    cacheDir,
    publicPrefix,
    width,
    quality,
    fetchTimeoutMs,
    fetchImpl,
    settingsTag,
  };
}

function findCachedFile(videoId, cacheDir, settingsTag) {
  if (!fs.existsSync(cacheDir)) return null;
  const prefix = `${videoId}.${settingsTag}.`;
  return (
    fs
      .readdirSync(cacheDir)
      .find((f) => f.startsWith(prefix) && THUMB_FILENAME_RE.test(f)) ?? null
  );
}

/** Drop superseded entries (older settings or re-encoded content) for this video. */
function pruneStale(videoId, cacheDir, keep) {
  for (const f of fs.readdirSync(cacheDir)) {
    if (f.startsWith(`${videoId}.`) && f !== keep) {
      fs.rmSync(path.join(cacheDir, f), { force: true });
    }
  }
}

/**
 * Return the remote YouTube fallback thumbnail URL for a video ID.
 * @param {string} videoId
 * @returns {string}
 */
export function remoteThumbnailUrl(videoId) {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

async function download(url, fetchTimeoutMs, fetchImpl) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available');
  }
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(fetchTimeoutMs)
      : undefined;
  const res = await fetchImpl(url, signal ? { signal } : undefined);
  if (!res.ok) {
    const error = new Error(`HTTP ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return Buffer.from(await res.arrayBuffer());
}

function missingMarker(videoId, cacheDir) {
  return path.join(cacheDir, `${videoId}.missing`);
}

function hasRecordedMiss(videoId, cacheDir) {
  return fs.existsSync(missingMarker(videoId, cacheDir));
}

function recordMiss(videoId, cacheDir) {
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(missingMarker(videoId, cacheDir), new Date().toISOString());
}

/**
 * Download the best available thumbnail and optionally encode it to WebP via `sharp`.
 * Falls back to raw JPEG bytes if `sharp` is not installed.
 * Throws on download failure; callers apply the soft-fail policy.
 * @param {string} videoId
 * @param {object} [options]
 * @returns {Promise<{ buffer: Buffer, ext: 'webp' | 'jpg' }>}
 */
export async function buildThumbnail(videoId, options = {}) {
  const { width, quality, fetchTimeoutMs, fetchImpl } = normalizeThumbnailOptions(options);

  let source = null;
  const errors = [];
  for (const variant of SOURCE_VARIANTS) {
    try {
      source = await download(
        `https://i.ytimg.com/vi/${videoId}/${variant}.jpg`,
        fetchTimeoutMs,
        fetchImpl
      );
      break;
    } catch (error) {
      errors.push(error);
    }
  }
  if (!source) {
    const failure = errors[errors.length - 1] ?? new Error('no thumbnail variant available');
    // Only a definitive answer from YouTube for every variant counts as "doesn't exist".
    failure.definitiveMiss =
      errors.length === SOURCE_VARIANTS.length && errors.every(isDefinitiveMiss);
    throw failure;
  }

  let sharpFn = null;
  try {
    const sharpMod = await import('sharp');
    sharpFn = sharpMod?.default ?? sharpMod;
  } catch {
    sharpFn = null;
  }

  if (typeof sharpFn === 'function') {
    const buffer = await sharpFn(source)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality })
      .toBuffer();
    return { buffer, ext: 'webp' };
  }

  return { buffer: source, ext: 'jpg' };
}

/**
 * Convenience wrapper returning only the thumbnail Buffer.
 * @param {string} videoId
 * @param {object} [options]
 * @returns {Promise<Buffer>}
 */
export async function buildThumbnailBuffer(videoId, options = {}) {
  const { buffer } = await buildThumbnail(videoId, options);
  return buffer;
}

async function fetchAndCache(videoId, config) {
  const { buffer, ext } = await buildThumbnail(videoId, config);
  const fileName = `${videoId}.${config.settingsTag}.${sha256(buffer).slice(0, 10)}.${ext}`;
  fs.mkdirSync(config.cacheDir, { recursive: true });
  fs.writeFileSync(path.join(config.cacheDir, fileName), buffer);
  pruneStale(videoId, config.cacheDir, fileName);
  return fileName;
}

/**
 * Resolve the thumbnail URL for a video, downloading it into the cache if needed.
 * Always resolves; never throws.
 * @param {string} videoId
 * @param {object} [options]
 * @returns {Promise<string>} local hashed URL, or the remote fallback
 */
export function ensureYouTubeThumbnail(videoId, options = {}) {
  const config = normalizeThumbnailOptions(options);
  const cached = findCachedFile(videoId, config.cacheDir, config.settingsTag);
  if (cached) return Promise.resolve(`${config.publicPrefix}/${cached}`);
  if (hasRecordedMiss(videoId, config.cacheDir)) {
    return Promise.resolve(remoteThumbnailUrl(videoId));
  }

  const inflightKey = `${config.cacheDir}:${config.publicPrefix}:${config.settingsTag}:${videoId}`;
  if (inflight.has(inflightKey)) return inflight.get(inflightKey);

  const task = fetchAndCache(videoId, config)
    .then((fileName) => `${config.publicPrefix}/${fileName}`)
    .catch((error) => {
      if (error?.definitiveMiss) {
        recordMiss(videoId, config.cacheDir);
        console.warn(
          `[remark-youtube-facade] No thumbnail exists for "${videoId}" (${error.message}); ` +
            `using the remote URL and not retrying (delete ${path.join(config.cacheDir, `${videoId}.missing`)} to retry). Check the video ID.`
        );
      } else {
        console.warn(
          `[remark-youtube-facade] Could not download thumbnail for "${videoId}" (${error?.message ?? error}); ` +
            'falling back to the remote i.ytimg.com URL (will retry next build).'
        );
      }
      return remoteThumbnailUrl(videoId);
    })
    .finally(() => {
      inflight.delete(inflightKey);
    });

  inflight.set(inflightKey, task);
  return task;
}
