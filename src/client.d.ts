export interface YouTubePlayInfo {
  videoId: string;
  path: string;
}

export interface InitYouTubeFacadesOptions {
  /** CSS selector matching facade `<figure>` containers. Defaults to `.youtube-embed`. */
  selector?: string;
  /** Optional callback invoked when a visitor activates a video facade. */
  onPlay?: (info: YouTubePlayInfo) => void;
  /** Use privacy-enhanced `youtube-nocookie.com` embeds. Defaults to `true`. */
  nocookie?: boolean;
  /** Auto-scroll and play when the URL hash matches `#video` or `#video-N`. Defaults to `true`. */
  enableHashAutoplay?: boolean;
}

/**
 * Initialize click-to-load YouTube facade listeners in the browser.
 * Returns a cleanup function to unregister listeners.
 */
export function initYouTubeFacades(options?: InitYouTubeFacadesOptions): () => void;

export default initYouTubeFacades;
