export interface ThumbnailOptions {
  /** Cache directory for downloaded thumbnails. Defaults to `.cache/youtube-thumbs`. */
  cacheDir?: string;
  /** Public URL path prefix where thumbnails are served. Defaults to `/yt-thumbs`. */
  publicPrefix?: string;
  /** Maximum thumbnail width in pixels when `sharp` is available. Defaults to `640`. */
  width?: number;
  /** WebP encoding quality (1-100) when `sharp` is available. Defaults to `70`. */
  quality?: number;
  /** Per-request fetch timeout in milliseconds. Defaults to `8000`. */
  fetchTimeoutMs?: number;
  /** Custom `fetch` implementation (useful for testing). Defaults to `globalThis.fetch`. */
  fetchImpl?: typeof fetch;
}

export interface NormalizedThumbnailOptions {
  cacheDir: string;
  publicPrefix: string;
  width: number;
  quality: number;
  fetchTimeoutMs: number;
  fetchImpl: typeof fetch;
  settingsTag: string;
}

export interface BuiltThumbnail {
  buffer: Buffer;
  ext: 'webp' | 'jpg';
}

export const DEFAULT_CACHE_DIR: string;
export const DEFAULT_PUBLIC_PREFIX: string;
export const DEFAULT_THUMB_WIDTH: number;
export const DEFAULT_WEBP_QUALITY: number;
export const DEFAULT_FETCH_TIMEOUT_MS: number;
export const THUMB_FILENAME_RE: RegExp;

export function normalizePublicPrefix(prefix?: string): string;
export function normalizeThumbnailOptions(options?: ThumbnailOptions): NormalizedThumbnailOptions;
export function remoteThumbnailUrl(videoId: string): string;
export function buildThumbnail(videoId: string, options?: ThumbnailOptions): Promise<BuiltThumbnail>;
export function buildThumbnailBuffer(videoId: string, options?: ThumbnailOptions): Promise<Buffer>;
export function ensureYouTubeThumbnail(videoId: string, options?: ThumbnailOptions): Promise<string>;
