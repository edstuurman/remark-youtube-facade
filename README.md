# remark-youtube-facade

A zero-dependency **remark** plugin, optional **Astro** integration, and zero-cookie click-to-load **YouTube facade** that caches (and optionally converts to WebP) video thumbnails at build time.

No `<iframe>`, no Google scripts, and no third-party cookies are loaded until a visitor explicitly clicks play.

## Features

- **Zero runtime dependencies**: Ships a self-contained recursive MDAST walker—no `unist-util-visit` or external runtime packages required.
- **Privacy-first embeds**: Uses `https://www.youtube-nocookie.com` by default and loads zero YouTube JS/cookies on page load.
- **Build-time thumbnail caching**: Downloads thumbnails once into `.cache/youtube-thumbs/` with content-addressed filenames (`<id>.<settings>.<hash>.(webp|jpg)`).
- **Optional `sharp` WebP conversion**: If `sharp` (`>=0.33.0`) is installed in your project, thumbnails are resized and encoded to `.webp`; otherwise they are cached cleanly as `.jpg`.
- **Soft-fail resilience**: Offline builds, timeouts, or 5xx responses warn and fall back to `https://i.ytimg.com/vi/<id>/hqdefault.jpg` without breaking your build. Definitive 400/403/404 responses write a `<id>.missing` marker so bogus IDs aren't retried every build.
- **Astro dev + build integration**: Serves cached thumbnails in `astro dev` and copies referenced thumbnails into `dist/` during `astro build`.
- **Accessible & customizable UI**: Semantic `<figure>`, `<button aria-label="Play video: ...">`, sequential `#video` / `#video-2` anchor IDs, `#video` hash autoplay support, and standalone CSS.

## Installation

```bash
npm install remark-youtube-facade
```

For automatic WebP resizing and compression (recommended):

```bash
npm install sharp
```

## Markdown Usage

Use a fenced `youtube` code block. The first line accepts an 11-character video ID or any common YouTube URL (`youtu.be/`, `watch?v=`, `embed/`, `shorts/`, `live/`). Remaining lines become the `<figcaption>` and accessible title.

````markdown
```youtube
dQw4w9WgXcQ
Rick Astley — Never Gonna Give You Up
```
````

If no title lines are provided, no `<figcaption>` is rendered and the button falls back to `aria-label="Play video: YouTube video"`.

## Usage with Remark / Unified

```js
import { remark } from 'remark';
import remarkHtml from 'remark-html';
import { remarkYouTubeFacade } from 'remark-youtube-facade';

const file = await remark()
  .use(remarkYouTubeFacade, {
    downloadThumbnails: true,
    cacheDir: '.cache/youtube-thumbs',
    publicPrefix: '/yt-thumbs',
    width: 640,
    quality: 70,
  })
  .use(remarkHtml, { sanitize: false })
  .process(markdown);
```

## Usage with Astro

1. Register both the remark plugin and the optional Astro integration in `astro.config.mjs`:

```js
import { defineConfig } from 'astro/config';
import { remarkYouTubeFacade } from 'remark-youtube-facade';
import { astroYouTubeFacade } from 'remark-youtube-facade/astro';

const thumbOptions = {
  cacheDir: '.cache/youtube-thumbs',
  publicPrefix: '/yt-thumbs',
};

export default defineConfig({
  markdown: {
    remarkPlugins: [[remarkYouTubeFacade, thumbOptions]],
  },
  integrations: [astroYouTubeFacade(thumbOptions)],
});
```

2. Import the client script and styles in your layout or article template:

```astro
---
import 'remark-youtube-facade/styles.css';
---

<script>
  import 'remark-youtube-facade/client';
</script>
```

Or initialize with custom analytics / options:

```ts
import 'remark-youtube-facade/styles.css';
import { initYouTubeFacades } from 'remark-youtube-facade/client';

initYouTubeFacades({
  nocookie: true,
  enableHashAutoplay: true,
  onPlay: ({ videoId, path }) => {
    console.log('Playing', videoId, 'on', path);
  },
});
```

## API Reference

### `remarkYouTubeFacade(options?)` (`remark-youtube-facade`)

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `downloadThumbnails` | `boolean` | `true` | Download & cache thumbnails at build time. When `false`, emits `https://i.ytimg.com/vi/<id>/hqdefault.jpg`. |
| `cacheDir` | `string` | `'.cache/youtube-thumbs'` | Local cache directory (persist this in CI for zero-fetch warm builds). |
| `publicPrefix` | `string` | `'/yt-thumbs'` | Public URL path prefix emitted in `<img src="...">`. |
| `width` | `number` | `640` | Target thumbnail width in pixels (`16:9` `height` attribute is computed automatically). |
| `quality` | `number` | `70` | WebP quality (`1–100`) when `sharp` is installed. |
| `fetchTimeoutMs` | `number` | `8000` | Per-request download timeout in milliseconds. |
| `fetchImpl` | `typeof fetch` | `globalThis.fetch` | Custom `fetch` function (useful for testing or proxies). |

Also exported from `remark-youtube-facade`:
- `parseYouTubeId(input: string): string | null`

### `astroYouTubeFacade(options?)` (`remark-youtube-facade/astro`)

Accepts the same thumbnail options (`cacheDir`, `publicPrefix`, `width`, `quality`, `fetchTimeoutMs`, `fetchImpl`).

- **`astro:server:setup`**: Serves cached `.webp` / `.jpg` thumbnails at `publicPrefix` with `Cache-Control: public, max-age=31536000, immutable`.
- **`astro:build:done`**: Walks built `.html` files in `dist/`, copies referenced thumbnails into `dist/<publicPrefix>/`, and heals any cache miss back to the remote YouTube URL.

### `initYouTubeFacades(options?)` (`remark-youtube-facade/client`)

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `selector` | `string` | `'.youtube-embed'` | CSS selector matching facade `<figure>` elements. |
| `onPlay` | `({ videoId, path }) => void` | `undefined` | Callback invoked when a visitor clicks play. |
| `nocookie` | `boolean` | `true` | Embeds via `youtube-nocookie.com` instead of `youtube.com`. |
| `enableHashAutoplay` | `boolean` | `true` | Scrolls to and activates `#video` / `#video-2` when present in URL hash. |

### `remark-youtube-facade/thumbnails`

Lower-level helpers for custom pipelines:
- `ensureYouTubeThumbnail(videoId, options?)`
- `buildThumbnail(videoId, options?)`
- `buildThumbnailBuffer(videoId, options?)`
- `remoteThumbnailUrl(videoId)`
- `THUMB_FILENAME_RE`

### `remark-youtube-facade/styles.css`

Standalone CSS styling `.youtube-embed`, `.youtube-embed-btn`, `.youtube-embed-icon`, `iframe`, `figcaption`, dark mode (`.dark`), and `.youtube-card-embed` / `.youtube-poster-embed` layout variants.

## License

[MIT](./LICENSE) © 2026 Edouard Stuurman
