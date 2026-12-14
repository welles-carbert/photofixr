import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fixer = require('../docs/assets/fixer.js');

/**
 * Helper to synthesize a minimal valid JPEG with an APP1 EXIF segment
 * supporting both little-endian ("II") and big-endian ("MM") TIFF headers.
 */
function buildSyntheticExifJpeg(opts: {
  littleEndian?: boolean;
  make?: string;
  model?: string;
  includeGps?: boolean;
}): ArrayBuffer {
  const le = opts.littleEndian !== false;
  const bytes: number[] = [];

  const pushU16 = (val: number, little = le) => {
    if (little) {
      bytes.push(val & 0xff, (val >> 8) & 0xff);
    } else {
      bytes.push((val >> 8) & 0xff, val & 0xff);
    }
  };

  const pushU32 = (val: number, little = le) => {
    if (little) {
      bytes.push(val & 0xff, (val >> 8) & 0xff, (val >> 16) & 0xff, (val >>> 24) & 0xff);
    } else {
      bytes.push((val >>> 24) & 0xff, (val >> 16) & 0xff, (val >> 8) & 0xff, val & 0xff);
    }
  };

  // Build TIFF payload first
  const tiffBytes: number[] = [];
  const tPush16 = (val: number) => {
    if (le) {
      tiffBytes.push(val & 0xff, (val >> 8) & 0xff);
    } else {
      tiffBytes.push((val >> 8) & 0xff, val & 0xff);
    }
  };
  const tPush32 = (val: number) => {
    if (le) {
      tiffBytes.push(val & 0xff, (val >> 8) & 0xff, (val >> 16) & 0xff, (val >>> 24) & 0xff);
    } else {
      tiffBytes.push((val >>> 24) & 0xff, (val >> 16) & 0xff, (val >> 8) & 0xff, val & 0xff);
    }
  };

  // Endianness + TIFF magic 42 + IFD0 offset (8)
  tiffBytes.push(le ? 0x49 : 0x4d, le ? 0x49 : 0x4d);
  tPush16(42);
  tPush32(8);

  const entries: Array<{ tag: number; type: number; count: number; data?: string; pointer?: number }> = [];
  if (opts.make) entries.push({ tag: 0x010f, type: 2, count: opts.make.length + 1, data: opts.make + '\0' });
  if (opts.model) entries.push({ tag: 0x0110, type: 2, count: opts.model.length + 1, data: opts.model + '\0' });
  if (opts.includeGps) entries.push({ tag: 0x8825, type: 4, count: 1, pointer: 0 });

  const ifd0Start = 8;
  const ifd0Size = 2 + entries.length * 12 + 4;
  let extraOffset = ifd0Start + ifd0Size;

  const extraBlobs: number[] = [];
  const entryValues: number[] = [];

  for (const e of entries) {
    if (e.data) {
      if (e.count <= 4) {
        let v = 0;
        for (let i = 0; i < e.count; i++) {
          v |= (e.data.charCodeAt(i) & 0xff) << (le ? i * 8 : (3 - i) * 8);
        }
        entryValues.push(v);
      } else {
        entryValues.push(extraOffset);
        for (let i = 0; i < e.data.length; i++) {
          extraBlobs.push(e.data.charCodeAt(i));
        }
        extraOffset += e.data.length;
      }
    } else if (e.tag === 0x8825) {
      const gpsStart = extraOffset;
      entryValues.push(gpsStart);
      // Minimal GPS IFD with 1 entry: GPSLatitude (tag 0x0002)
      const gpsBytes: number[] = [];
      const gPush16 = (val: number) =>
        le ? gpsBytes.push(val & 0xff, (val >> 8) & 0xff) : gpsBytes.push((val >> 8) & 0xff, val & 0xff);
      const gPush32 = (val: number) =>
        le
          ? gpsBytes.push(val & 0xff, (val >> 8) & 0xff, (val >> 16) & 0xff, (val >>> 24) & 0xff)
          : gpsBytes.push((val >>> 24) & 0xff, (val >> 16) & 0xff, (val >> 8) & 0xff, val & 0xff);
      gPush16(1); // count = 1
      gPush16(0x0002); // GPSLatitude tag
      gPush16(5); // RATIONAL
      gPush32(3); // 3 rationals
      gPush32(0); // dummy offset
      gPush32(0); // next IFD
      extraBlobs.push(...gpsBytes);
      extraOffset += gpsBytes.length;
    }
  }

  tPush16(entries.length);
  entries.forEach((e, idx) => {
    tPush16(e.tag);
    tPush16(e.type);
    tPush32(e.count);
    tPush32(entryValues[idx]);
  });
  tPush32(0); // next IFD offset
  tiffBytes.push(...extraBlobs);

  // JPEG SOI
  bytes.push(0xff, 0xd8);
  // APP1 marker + length + "Exif\0\0" + TIFF
  bytes.push(0xff, 0xe1);
  const segLen = 2 + 6 + tiffBytes.length;
  pushU16(segLen, false);
  bytes.push(0x45, 0x78, 0x69, 0x66, 0x00, 0x00);
  bytes.push(...tiffBytes);
  // SOS + EOI
  bytes.push(0xff, 0xda, 0x00, 0x02, 0xff, 0xd9);

  return new Uint8Array(bytes).buffer;
}

test('readJpegExif reads little-endian GPS + Apple iPhone Make/Model', () => {
  const buf = buildSyntheticExifJpeg({
    littleEndian: true,
    make: 'Apple',
    model: 'iPhone 15 Pro',
    includeGps: true,
  });
  const info = fixer.readJpegExif(buf);
  assert.equal(info.isJpeg, true);
  assert.equal(info.hasLocation, true);
  assert.equal(info.camera, 'Apple iPhone 15 Pro');
  assert.equal(fixer.formatExifLine(info), 'Location found: yes · Camera: Apple iPhone 15 Pro · Removed');
});

test('readJpegExif reads big-endian Canon camera with no GPS', () => {
  const buf = buildSyntheticExifJpeg({
    littleEndian: false,
    make: 'Canon',
    model: 'Canon EOS R5',
    includeGps: false,
  });
  const info = fixer.readJpegExif(buf);
  assert.equal(info.isJpeg, true);
  assert.equal(info.hasLocation, false);
  assert.equal(info.camera, 'Canon EOS R5');
  assert.equal(fixer.formatExifLine(info), 'Location found: no · Camera: Canon EOS R5 · Removed');
});

test('readJpegExif safely handles non-JPEG and truncated buffers', () => {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]).buffer;
  const info = fixer.readJpegExif(pngBytes);
  assert.equal(info.isJpeg, false);
  assert.equal(info.hasLocation, false);
  assert.equal(info.camera, null);
  assert.equal(fixer.formatExifLine(info), 'Location and camera data: Removed on save');

  const truncated = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x20, 0x45, 0x78]).buffer;
  assert.doesNotThrow(() => fixer.readJpegExif(truncated));
});

test('computeTargetDimensions respects preset limits and never upscales', () => {
  assert.deepEqual(fixer.computeTargetDimensions(4000, 3000, 'original'), { width: 4000, height: 3000 });
  assert.deepEqual(fixer.computeTargetDimensions(4000, 3000, 'large'), { width: 2048, height: 1536 });
  assert.deepEqual(fixer.computeTargetDimensions(1500, 3000, 'medium'), { width: 640, height: 1280 });
  assert.deepEqual(fixer.computeTargetDimensions(600, 400, 'small'), { width: 600, height: 400 });
  assert.deepEqual(fixer.computeTargetDimensions(600, 400, 'large'), { width: 600, height: 400 });
});

test('buildOutputFilename swaps extensions cleanly', () => {
  assert.equal(fixer.buildOutputFilename('IMG_1234.HEIC', 'jpg'), 'IMG_1234.jpg');
  assert.equal(fixer.buildOutputFilename('my.vacation.photo.webp', 'png'), 'my.vacation.photo.png');
  assert.equal(fixer.buildOutputFilename('photo', 'webp'), 'photo.webp');
});

test('isHeicFile detects extension, MIME type, and ISO BMFF ftyp brand', () => {
  assert.equal(fixer.isHeicFile({ name: 'IMG_001.HEIC', type: '' }), true);
  assert.equal(fixer.isHeicFile({ name: 'pic.bin', type: 'image/heif' }), true);
  const ftyp = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]).buffer;
  assert.equal(fixer.isHeicFile({ name: 'upload.dat', type: '' }, ftyp), true);
  assert.equal(fixer.isHeicFile({ name: 'photo.jpg', type: 'image/jpeg' }), false);
});

test('formatBytes and formatSavings produce readable labels', () => {
  assert.equal(fixer.formatBytes(512), '512 B');
  assert.equal(fixer.formatBytes(1536), '1.5 KB');
  assert.equal(fixer.formatBytes(2.5 * 1024 * 1024), '2.50 MB');
  assert.equal(fixer.formatSavings(1000, 250), '75% smaller');
  assert.equal(fixer.formatSavings(1000, 1200), '20% larger');
});

test('all 13 static HTML pages have valid SEO metadata, JSON-LD, ad slot rules, and sitemap entries', () => {
  const docsDir = path.resolve(process.cwd(), 'docs');
  const toolPages = [
    'index.html',
    'heic-to-jpg.html',
    'heic-to-png.html',
    'webp-to-png.html',
    'webp-to-jpg.html',
    'png-to-jpg.html',
    'avif-to-jpg.html',
    'compress-image.html',
    'remove-photo-location.html',
  ];
  const trustPages = ['about.html', 'contact.html', 'disclosure.html', 'privacy.html'];
  const allPages = [...toolPages, ...trustPages];

  const sitemap = fs.readFileSync(path.join(docsDir, 'sitemap.xml'), 'utf8');
  const robots = fs.readFileSync(path.join(docsDir, 'robots.txt'), 'utf8');
  assert.match(robots, /Sitemap: https:\/\/welles-carbert\.github\.io\/photo-fixer\/sitemap\.xml/);

  for (const page of allPages) {
    const filePath = path.join(docsDir, page);
    assert.equal(fs.existsSync(filePath), true, `Missing page: ${page}`);
    const html = fs.readFileSync(filePath, 'utf8');

    assert.match(html, /<title>.*Photo Fixer<\/title>/, `${page} missing title suffix`);
    assert.match(html, /<meta name="description" content="[^"]{50,}">/, `${page} missing meta description`);
    assert.match(html, /<link rel="canonical" href="https:\/\/welles-carbert\.github\.io\/photo-fixer\//, `${page} missing canonical`);
    assert.match(html, /<meta property="og:title"/, `${page} missing og:title`);
    assert.match(html, /<meta property="og:description"/, `${page} missing og:description`);
    assert.doesNotMatch(html, /https?:\/\/cdn|fonts\.googleapis\.com/i, `${page} must not load external CDNs or web fonts`);

    // Validate JSON-LD parses cleanly
    const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ldMatch, `${page} missing JSON-LD`);
    const parsedLd = JSON.parse(ldMatch[1]);
    assert.ok(parsedLd['@context'], `${page} invalid JSON-LD`);

    // Check sitemap includes page
    const expectedUrl =
      page === 'index.html'
        ? 'https://welles-carbert.github.io/photo-fixer/'
        : `https://welles-carbert.github.io/photo-fixer/${page}`;
    assert.ok(sitemap.includes(`<loc>${expectedUrl}</loc>`), `sitemap.xml missing ${expectedUrl}`);

    // Check ad spot rules
    const adSlots = (html.match(/class="ad-slot"/g) || []).length;
    if (toolPages.includes(page)) {
      assert.equal(adSlots, 2, `${page} should have exactly 2 ad spots`);
      assert.ok(html.includes('<!-- AD SPOT 1 of 2 -->'), `${page} missing AD SPOT 1 comment`);
      assert.ok(html.includes('<!-- AD SPOT 2 of 2 -->'), `${page} missing AD SPOT 2 comment`);
      assert.ok(html.includes('data-photo-tool'), `${page} missing tool container`);
      assert.ok(html.includes('Also called:'), `${page} missing visible Also called line`);
    } else {
      assert.equal(adSlots, 0, `Trust page ${page} must have 0 ad spots`);
    }

    // Verify all relative internal .html links resolve to existing files in docs/
    const hrefMatches = html.matchAll(/href="([^"#?]+\.html)"/g);
    for (const m of hrefMatches) {
      if (/^https?:\/\//i.test(m[1])) {
        continue;
      }
      assert.equal(
        fs.existsSync(path.join(docsDir, m[1])),
        true,
        `Broken internal link ${m[1]} in ${page}`
      );
    }
  }
});
