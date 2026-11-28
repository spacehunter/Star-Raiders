#!/usr/bin/env node
/**
 * Draws the app icons in code (OVERHAUL_PLAN Phase 13, PWA install): the front view's cross hairs
 * (§17.6, $A6) around a Zylon fighter (its ROM sprite, §18.3) among a few stars, on space black.
 * Writes public/icons/icon-192.png, icon-512.png, maskable-512.png, apple-touch-icon.png (180)
 * and public/favicon.svg. No dependencies: a tiny PNG encoder on node:zlib.
 *
 *   node scripts/icons.mjs
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public');

/** The Zylon fighter, 8 colour clocks × 12 scanlines (MANUAL_SPEC §18.3). */
const FIGHTER = [
  '#......#',
  '#......#',
  '#......#',
  '#......#',
  '#.####.#',
  '########',
  '########',
  '#.####.#',
  '#......#',
  '#......#',
  '#......#',
  '#......#',
];

const GRID = 41; // design grid, centre at 20.5
const COLORS = { bg: '#000000', cross: '#3CA884', fighter: '#D8D8D8', near: '#C8FFE8', mid: '#7CE0B8', far: '#3CA884' };

/** The picture as rectangles [x, y, w, h, colour] on the 41-unit grid. */
function scene() {
  const r = [];
  // Cross hairs: two bars either side, one above and one below (front view, §17.6).
  r.push([3, 20, 10, 1, COLORS.cross], [28, 20, 10, 1, COLORS.cross]);
  r.push([20, 4, 1, 8, COLORS.cross], [20, 29, 1, 8, COLORS.cross]);
  // The fighter: 1.5 units per colour clock, 0.75 per scanline, centred.
  const pw = 1.5;
  const ph = 0.75;
  const x0 = 20.5 - (8 * pw) / 2;
  const y0 = 20.5 - (12 * ph) / 2;
  FIGHTER.forEach((row, y) => {
    for (let x = 0; x < 8; x++) if (row[x] === '#') r.push([x0 + x * pw, y0 + y * ph, pw, ph, COLORS.fighter]);
  });
  // Stars, one unit each, in the three star colours.
  const stars = [
    [6, 7, COLORS.near], [33, 9, COLORS.mid], [11, 31, COLORS.mid], [31, 33, COLORS.far],
    [4, 26, COLORS.far], [36, 25, COLORS.near], [15, 4, COLORS.far], [27, 37, COLORS.near],
  ];
  for (const [x, y, c] of stars) r.push([x, y, 1, 1, c]);
  return r;
}

function hex(c) {
  return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
}

/** Render the scene to an RGBA buffer, `content` = fraction of the icon the grid fills. */
function render(size, content) {
  const px = new Uint8Array(size * size * 4);
  const [br, bg, bb] = hex(COLORS.bg);
  for (let i = 0; i < size * size; i++) px.set([br, bg, bb, 255], i * 4);
  const unit = (size * content) / GRID;
  const off = (size - GRID * unit) / 2;
  for (const [x, y, w, h, c] of scene()) {
    const [cr, cg, cb] = hex(c);
    const x1 = Math.round(off + x * unit);
    const y1 = Math.round(off + y * unit);
    const x2 = Math.max(x1 + 1, Math.round(off + (x + w) * unit));
    const y2 = Math.max(y1 + 1, Math.round(off + (y + h) * unit));
    for (let yy = y1; yy < y2; yy++) for (let xx = x1; xx < x2; xx++) px.set([cr, cg, cb, 255], (yy * size + xx) * 4);
  }
  return px;
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function svg() {
  const rects = scene()
    .map(([x, y, w, h, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}" shape-rendering="crispEdges"><rect width="${GRID}" height="${GRID}" fill="${COLORS.bg}"/>${rects}</svg>\n`;
}

mkdirSync(join(OUT, 'icons'), { recursive: true });
// "any" icons fill most of the square; the maskable one keeps everything inside the 80 % safe circle.
writeFileSync(join(OUT, 'icons', 'icon-192.png'), png(192, render(192, 0.94)));
writeFileSync(join(OUT, 'icons', 'icon-512.png'), png(512, render(512, 0.94)));
writeFileSync(join(OUT, 'icons', 'maskable-512.png'), png(512, render(512, 0.72)));
writeFileSync(join(OUT, 'icons', 'apple-touch-icon.png'), png(180, render(180, 0.86)));
writeFileSync(join(OUT, 'favicon.svg'), svg());
console.log('Wrote public/icons/*.png and public/favicon.svg');
