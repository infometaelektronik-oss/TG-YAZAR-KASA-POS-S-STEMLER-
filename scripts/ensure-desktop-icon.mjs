import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = process.cwd();
const targetIcon = path.join(root, 'build', 'icon.png');
const fallbackSource = path.join(root, 'public', 'assets', 'aistudio', 'TG_Yazar_Kasa_POS__konu_85b31b65.png');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function generatePlaceholderPng(outPath, size = 1024) {
  const width = size;
  const height = size;
  const raw = Buffer.alloc((width * 4 + 1) * height);

  const cx = width / 2;
  const cy = height / 2;
  const radius = size * 0.42;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      if (dist <= radius) {
        // Deep emerald/teal circle background
        const inner = dist <= radius * 0.72 && dist >= radius * 0.56;
        if (inner) {
          raw[px] = 245;
          raw[px + 1] = 250;
          raw[px + 2] = 248;
          raw[px + 3] = 255;
        } else {
          raw[px] = 16;
          raw[px + 1] = 128;
          raw[px + 2] = 98;
          raw[px + 3] = 255;
        }
      } else {
        // Slate dark background
        raw[px] = 15;
        raw[px + 1] = 23;
        raw[px + 2] = 42;
        raw[px + 3] = 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, png);
}

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function main() {
  fs.mkdirSync(path.dirname(targetIcon), { recursive: true });

  if (fs.existsSync(targetIcon)) {
    const dims = readPngDimensions(targetIcon);
    if (dims && dims.width >= 1024 && dims.height >= 1024) {
      console.log(`[icon] Using existing build/icon.png (${dims.width}x${dims.height}).`);
      return;
    }
    console.warn(`[icon] Existing build/icon.png is invalid or smaller than 1024x1024.`);
  }

  if (fs.existsSync(fallbackSource)) {
    const dims = readPngDimensions(fallbackSource);
    if (dims && dims.width >= 1024 && dims.height >= 1024) {
      fs.copyFileSync(fallbackSource, targetIcon);
      console.log(`[icon] Copied ${path.relative(root, fallbackSource)} (${dims.width}x${dims.height}) -> build/icon.png.`);
      return;
    }
  }

  generatePlaceholderPng(targetIcon, 1024);
  console.log('[icon] Generated 1024x1024 fallback PNG at build/icon.png.');
}

main();
