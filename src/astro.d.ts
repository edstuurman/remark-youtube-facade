import type { ThumbnailOptions } from './thumbnails.js';

export interface AstroIntegration {
  name: string;
  hooks: {
    'astro:server:setup'?: (options: { server: any }) => void | Promise<void>;
    'astro:build:done'?: (options: {
      dir: URL;
      logger?: { warn?: (message: string) => void; info?: (message: string) => void };
    }) => void | Promise<void>;
    [key: string]: ((...args: any[]) => any) | undefined;
  };
}

/**
 * Optional Astro integration that serves cached YouTube thumbnails in dev mode
 * and copies referenced thumbnails into `dist/` during production builds.
 */
export function astroYouTubeFacade(options?: ThumbnailOptions): AstroIntegration;

export default astroYouTubeFacade;
