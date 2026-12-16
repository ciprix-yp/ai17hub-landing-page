import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const imgPath = new URL('public/og-image.jpg', root);

/** Citește dimensiunile din primul marker SOF al JPEG-ului. */
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length) {
    assert.equal(buf[i], 0xff, 'marker JPEG invalid');
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  throw new Error('SOF lipsește');
}

test('og-image.jpg este 1200x630 și sub 300 KB', () => {
  const buf = readFileSync(imgPath);
  assert.deepEqual([buf[0], buf[1]], [0xff, 0xd8]);
  assert.deepEqual(jpegSize(buf), { width: 1200, height: 630 });
  assert.ok(statSync(imgPath).size < 300 * 1024);
});

test('BaseLayout referă og-image.jpg și declară dimensiunile', () => {
  const src = readFileSync(new URL('src/layouts/BaseLayout.astro', root), 'utf8');
  assert.match(src, /https:\/\/ai17hub\.ro\/og-image\.jpg/);
  assert.match(src, /ogImageWidth = 1200/);
  assert.match(src, /ogImageHeight = 630/);
  assert.match(src, /og:image:width" content=\{String\(ogImageWidth\)\}/);
  assert.match(src, /og:image:height" content=\{String\(ogImageHeight\)\}/);
  assert.match(src, /og:image:alt"/);
  assert.match(src, /twitter:card" content="summary_large_image"/);
});
