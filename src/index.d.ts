import type { ThumbnailOptions } from './thumbnails.js';

export interface RemarkYouTubeFacadeOptions extends ThumbnailOptions {
  /** Download and cache thumbnails locally at build time. Defaults to `true`. */
  downloadThumbnails?: boolean;
}

export interface MdastNode {
  type: string;
  value?: string;
  lang?: string | null;
  children?: MdastNode[];
  [key: string]: unknown;
}

/**
 * Resolve a bare 11-character video ID or any common YouTube URL to a video ID.
 */
export function parseYouTubeId(input: string): string | null;

/**
 * Remark plugin that transforms fenced `youtube` code blocks into zero-cookie
 * click-to-load YouTube facade `<figure>` elements.
 */
export function remarkYouTubeFacade(
  options?: RemarkYouTubeFacadeOptions
): (tree: MdastNode) => Promise<void>;

export default remarkYouTubeFacade;
