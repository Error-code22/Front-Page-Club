// Generates simple placeholder PWA icons (PNG) without any dependencies.
// Usage: node scripts/gen-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

const FONT = {
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
};

function crc32(buf) {
  let c;
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function inRoundedRect(x, y, x0, y0, w, h, r) {
  if (x < x0 || y < y0 || x >= x0 + w || y >= y0 + h) return false;
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r);
  const cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function renderIcon(size, maskable) {
  const rgba = Buffer.alloc(size * size * 4);
  const bg = [11, 15, 20, 255];
  const amber = [245, 158, 11, 255];
  const fg = [241, 245, 249, 255];
  const safe = maskable ? 0.72 : 0.86; // content scale (maskable keeps inside safe zone)
  const text = 'FPC';
  const textW = text.length * 5 + (text.length - 1) * 1; // 17 cells
  const cell = Math.max(1, Math.floor((size * safe) / textW));
  const startX = Math.floor((size - cell * textW) / 2);
  const startY = Math.floor((size - cell * 7) / 2);
  const border = Math.max(2, Math.floor(size * 0.025));
  const radius = maskable ? Math.floor(size * 0.5) : Math.floor(size * 0.2);
  const inset = maskable ? Math.floor(size * 0.1) : Math.floor(size * 0.06);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let px = bg;
      const outer = inRoundedRect(x, y, inset, inset, size - inset * 2, size - inset * 2, radius);
      const inner = inRoundedRect(
        x,
        y,
        inset + border,
        inset + border,
        size - (inset + border) * 2,
        size - (inset + border) * 2,
        Math.max(2, radius - border),
      );
      if (outer && !inner) px = amber;
      // draw letters after border so they stay on top
      if (outer) {
        const gx = Math.floor((x - startX) / cell);
        const gy = Math.floor((y - startY) / cell);
        if (gx >= 0 && gy >= 0 && gx < textW && gy < 7) {
          const letterIdx = Math.floor(gx / 6);
          const col = gx % 6;
          if (col < 5) {
            const glyph = FONT[text[letterIdx]];
            if (glyph && glyph[gy][col] === '1') px = fg;
          }
        }
      }
      const i = (y * size + x) * 4;
      rgba[i] = px[0];
      rgba[i + 1] = px[1];
      rgba[i + 2] = px[2];
      rgba[i + 3] = px[3];
    }
  }
  return encodePng(size, size, rgba);
}

const files = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, true],
];
for (const [name, size, maskable] of files) {
  fs.writeFileSync(path.join(outDir, name), renderIcon(size, maskable));
  console.log('wrote', path.join('public', 'icons', name));
}
