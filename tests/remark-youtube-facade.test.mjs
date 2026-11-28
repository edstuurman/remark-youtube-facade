import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { parseYouTubeId, remarkYouTubeFacade } from '../src/index.js';
import {
  THUMB_FILENAME_RE,
  ensureYouTubeThumbnail,
  remoteThumbnailUrl,
} from '../src/thumbnails.js';
import { astroYouTubeFacade } from '../src/astro.js';

function makeTempCacheDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remark-yt-facade-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function makeMdast(blocks) {
  return {
    type: 'root',
    children: blocks.map((b) =>
      typeof b === 'string' ? { type: 'code', lang: 'youtube', value: b } : b
    ),
  };
}

test('parseYouTubeId resolves bare IDs and all common YouTube URL formats', () => {
  assert.equal(parseYouTubeId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('  dQw4w9WgXcQ  '), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('https://youtu.be/dQw4w9WgXcQ?t=42'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('https://www.youtube.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(parseYouTubeId('not-a-valid-video'), null);
  assert.equal(parseYouTubeId(''), null);
});

test('remarkYouTubeFacade throws a clear error on invalid YouTube ID or URL', async (t) => {
  const cacheDir = makeTempCacheDir(t);
  const plugin = remarkYouTubeFacade({ cacheDir });
  const tree = makeMdast(['not-valid\nBad video']);

  await assert.rejects(
    () => plugin(tree),
    (err) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /invalid YouTube video ID or URL/i);
      assert.match(err.message, /not-valid/);
      return true;
    }
  );
});

test('mock fetch downloads and caches content-addressed file cleanly (.jpg when sharp is absent)', async (t) => {
  const cacheDir = makeTempCacheDir(t);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => Uint8Array.from(Buffer.from('mock-jpeg-image-bytes')).buffer,
    };
  };

  const resultUrl = await ensureYouTubeThumbnail('dQw4w9WgXcQ', {
    cacheDir,
    publicPrefix: '/yt-thumbs',
    fetchImpl,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0], 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg');
  assert.ok(resultUrl.startsWith('/yt-thumbs/'));

  const fileName = resultUrl.replace('/yt-thumbs/', '');
  assert.match(fileName, THUMB_FILENAME_RE);
  assert.ok(fileName.endsWith('.jpg') || fileName.endsWith('.webp'));
  assert.equal(fs.existsSync(path.join(cacheDir, fileName)), true);
});

test('warm cache hit makes 0 fetch calls', async (t) => {
  const cacheDir = makeTempCacheDir(t);
  let fetchCount = 0;
  const fetchImpl = async () => {
    fetchCount += 1;
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => Uint8Array.from(Buffer.from('cached-image-data')).buffer,
    };
  };

  const first = await ensureYouTubeThumbnail('dQw4w9WgXcQ', { cacheDir, fetchImpl });
  assert.equal(fetchCount, 1);

  const second = await ensureYouTubeThumbnail('dQw4w9WgXcQ', { cacheDir, fetchImpl });
  assert.equal(fetchCount, 1);
  assert.equal(second, first);
});

test('transient 500/network failure soft-fails to i.ytimg.com without creating .missing marker', async (t) => {
  const cacheDir = makeTempCacheDir(t);
  let fetchCount = 0;
  const fetchImpl = async () => {
    fetchCount += 1;
    return {
      ok: false,
      status: 500,
      arrayBuffer: async () => new ArrayBuffer(0),
    };
  };

  const warnOriginal = console.warn;
  console.warn = () => {};
  try {
    const first = await ensureYouTubeThumbnail('abcDEF12345', { cacheDir, fetchImpl });
    assert.equal(first, remoteThumbnailUrl('abcDEF12345'));
    assert.equal(fetchCount, 2); // tried maxresdefault and hqdefault
    assert.equal(fs.existsSync(path.join(cacheDir, 'abcDEF12345.missing')), false);

    // Retries on next call because failure was transient
    const second = await ensureYouTubeThumbnail('abcDEF12345', { cacheDir, fetchImpl });
    assert.equal(second, remoteThumbnailUrl('abcDEF12345'));
    assert.equal(fetchCount, 4);
  } finally {
    console.warn = warnOriginal;
  }
});

test('definitive 404 across variants creates .missing marker and skips repeat fetches', async (t) => {
  const cacheDir = makeTempCacheDir(t);
  let fetchCount = 0;
  const fetchImpl = async () => {
    fetchCount += 1;
    return {
      ok: false,
      status: 404,
      arrayBuffer: async () => new ArrayBuffer(0),
    };
  };

  const warnOriginal = console.warn;
  console.warn = () => {};
  try {
    const first = await ensureYouTubeThumbnail('zzz999_-123', { cacheDir, fetchImpl });
    assert.equal(first, remoteThumbnailUrl('zzz999_-123'));
    assert.equal(fetchCount, 2); // maxresdefault + hqdefault
    assert.equal(fs.existsSync(path.join(cacheDir, 'zzz999_-123.missing')), true);

    const second = await ensureYouTubeThumbnail('zzz999_-123', { cacheDir, fetchImpl });
    assert.equal(second, remoteThumbnailUrl('zzz999_-123'));
    assert.equal(fetchCount, 2); // skipped repeat fetches
  } finally {
    console.warn = warnOriginal;
  }
});

test('remarkYouTubeFacade emits #video, #video-2 sequential IDs and HTML-escapes titles', async (t) => {
  const cacheDir = makeTempCacheDir(t);
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => Uint8Array.from(Buffer.from('video-thumb-bytes')).buffer,
  });

  const tree = makeMdast([
    'dQw4w9WgXcQ\nFirst <script> & "Quote"',
    {
      type: 'blockquote',
      children: [
        {
          type: 'code',
          lang: 'youtube',
          value: 'https://youtu.be/M7lc1UVf-VE\nSecond Video',
        },
      ],
    },
    {
      type: 'code',
      lang: 'js',
      value: 'console.log("ignore non-youtube code blocks");',
    },
  ]);

  const plugin = remarkYouTubeFacade({ cacheDir, fetchImpl });
  await plugin(tree);

  const firstHtml = tree.children[0];
  assert.equal(firstHtml.type, 'html');
  assert.match(firstHtml.value, /<figure id="video" class="youtube-embed" data-video-id="dQw4w9WgXcQ"/);
  assert.match(firstHtml.value, /data-title="First &lt;script&gt; &amp; &quot;Quote&quot;"/);
  assert.match(firstHtml.value, /aria-label="Play video: First &lt;script&gt; &amp; &quot;Quote&quot;"/);
  assert.match(firstHtml.value, /<figcaption>First &lt;script&gt; &amp; &quot;Quote&quot;<\/figcaption>/);
  assert.match(firstHtml.value, /width="640" height="360" loading="lazy" decoding="async"/);

  const secondHtml = tree.children[1].children[0];
  assert.equal(secondHtml.type, 'html');
  assert.match(secondHtml.value, /<figure id="video-2" class="youtube-embed" data-video-id="M7lc1UVf-VE"/);
  assert.match(secondHtml.value, /<figcaption>Second Video<\/figcaption>/);

  // Non-youtube code block stays untouched
  assert.equal(tree.children[2].type, 'code');
  assert.equal(tree.children[2].lang, 'js');
});

test('downloadThumbnails: false skips fetch completely and uses remote thumbnail URL', async (t) => {
  const cacheDir = makeTempCacheDir(t);
  let fetchCalled = false;
  const fetchImpl = async () => {
    fetchCalled = true;
    throw new Error('fetch should not be called');
  };

  const tree = makeMdast(['dQw4w9WgXcQ']);
  const plugin = remarkYouTubeFacade({
    downloadThumbnails: false,
    cacheDir,
    fetchImpl,
  });
  await plugin(tree);

  assert.equal(fetchCalled, false);
  const html = tree.children[0].value;
  assert.match(html, /src="https:\/\/i\.ytimg\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg"/);
  assert.doesNotMatch(html, /<figcaption>/);
  assert.match(html, /aria-label="Play video: YouTube video"/);
});

test('astroYouTubeFacade returns a valid Astro integration shape', () => {
  const integration = astroYouTubeFacade();
  assert.equal(integration.name, 'remark-youtube-facade');
  assert.equal(typeof integration.hooks['astro:server:setup'], 'function');
  assert.equal(typeof integration.hooks['astro:build:done'], 'function');
});
