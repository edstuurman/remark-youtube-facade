import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  THUMB_FILENAME_RE,
  buildThumbnail,
  normalizeThumbnailOptions,
  remoteThumbnailUrl,
} from './thumbnails.js';

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Optional Astro integration for `remark-youtube-facade`.
 *
 * - In `astro dev`, serves cached thumbnails from `cacheDir` at `publicPrefix`
 *   with immutable cache headers.
 * - On `astro build`, copies all referenced cached thumbnails into `dist/` and
 *   heals any cache miss back to the remote YouTube thumbnail URL.
 *
 * @param {import('./thumbnails.js').ThumbnailOptions} [options]
 * @returns {import('./astro.d.ts').AstroIntegration}
 */
export function astroYouTubeFacade(options = {}) {
  const config = normalizeThumbnailOptions(options);

  return {
    name: 'remark-youtube-facade',
    hooks: {
      'astro:server:setup': ({ server }) => {
        const mountPath = config.publicPrefix || '/';
        server.middlewares.use(mountPath, (req, res, next) => {
          const name = path.basename((req.url || '').split('?')[0]);
          const file = path.join(config.cacheDir, name);
          if (!THUMB_FILENAME_RE.test(name) || !fs.existsSync(file)) {
            return next();
          }
          res.setHeader('Content-Type', name.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          fs.createReadStream(file).pipe(res);
        });
      },

      'astro:build:done': async ({ dir, logger }) => {
        const distDir = fileURLToPath(dir);
        const astroDir = path.join(distDir, '_astro');
        const outSubdir = config.publicPrefix.replace(/^\/+/, '');
        const ytOutDir = outSubdir ? path.join(distDir, outSubdir) : distDir;

        const ytRefRe = new RegExp(
          `${escapeRegExp(config.publicPrefix)}/([A-Za-z0-9_-]{11}\\.[0-9a-f]{6}\\.[0-9a-f]{10}\\.(?:webp|jpg))`,
          'g'
        );

        /** @type {Map<string, string | null>} */
        const thumbStatus = new Map();

        /** @param {string} currentDir */
        const walk = async (currentDir) => {
          for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
            const full = path.join(currentDir, entry.name);
            if (entry.isDirectory()) {
              if (full === astroDir || (ytOutDir !== distDir && full === ytOutDir)) continue;
              await walk(full);
            } else if (entry.name.endsWith('.html')) {
              const original = fs.readFileSync(full, 'utf-8');
              let html = original;

              for (const match of original.matchAll(ytRefRe)) {
                const file = match[1];
                if (!THUMB_FILENAME_RE.test(file)) continue;

                if (!thumbStatus.has(file)) {
                  const cached = path.join(config.cacheDir, file);
                  /** @type {string | null} */
                  let replacementUrl = null;

                  if (!fs.existsSync(cached)) {
                    const videoId = file.slice(0, 11);
                    try {
                      const { buffer, ext } = await buildThumbnail(videoId, config);
                      const expectedExt = path.extname(file).slice(1);
                      if (ext === expectedExt) {
                        fs.mkdirSync(config.cacheDir, { recursive: true });
                        fs.writeFileSync(cached, buffer);
                      } else {
                        const baseWithoutExt = file.slice(0, -(expectedExt.length + 1));
                        const actualFile = `${baseWithoutExt}.${ext}`;
                        fs.mkdirSync(config.cacheDir, { recursive: true });
                        fs.writeFileSync(path.join(config.cacheDir, actualFile), buffer);
                        fs.mkdirSync(ytOutDir, { recursive: true });
                        fs.copyFileSync(
                          path.join(config.cacheDir, actualFile),
                          path.join(ytOutDir, actualFile)
                        );
                        replacementUrl = `${config.publicPrefix}/${actualFile}`;
                      }
                      logger?.warn?.(
                        `[remark-youtube-facade] Re-downloaded missing YouTube thumbnail for ${videoId}`
                      );
                    } catch (err) {
                      logger?.warn?.(
                        `[remark-youtube-facade] Thumbnail for ${videoId} unavailable (${err instanceof Error ? err.message : String(err)}); using remote URL.`
                      );
                      replacementUrl = remoteThumbnailUrl(videoId);
                    }
                  }

                  if (!replacementUrl) {
                    fs.mkdirSync(ytOutDir, { recursive: true });
                    fs.copyFileSync(cached, path.join(ytOutDir, file));
                  }

                  thumbStatus.set(file, replacementUrl);
                }

                const replacementUrl = thumbStatus.get(file);
                if (replacementUrl) {
                  html = html.split(`${config.publicPrefix}/${file}`).join(replacementUrl);
                }
              }

              if (html !== original) {
                fs.writeFileSync(full, html);
              }
            }
          }
        };

        if (fs.existsSync(distDir)) {
          await walk(distDir);
        }
      },
    },
  };
}

export default astroYouTubeFacade;
