import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = process.cwd();
const targetPng = path.join(root, 'build', 'icon.png');
const targetIco = path.join(root, 'build', 'icon.ico');
const sourceLogo = path.join(root, 'public', 'assets', 'aistudio', 'TG_Yazar_Kasa_POS__konu_85b31b65.png');
const ICO_SIZES = [16, 32, 48, 64, 128, 256];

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

function encodeRgbaToPng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngToRgba(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 33 || buf.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error('Geçersiz PNG dosyası.');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  let interlace = 0;
  const idatChunks = [];
  let palette = null;
  let trns = null;

  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > buf.length) break;
    const chunkData = buf.subarray(dataStart, dataEnd);

    if (type === 'IHDR') {
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8];
      colorType = chunkData[9];
      interlace = chunkData[12];
    } else if (type === 'PLTE') {
      palette = chunkData;
    } else if (type === 'tRNS') {
      trns = chunkData;
    } else if (type === 'IDAT') {
      idatChunks.push(chunkData);
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (bitDepth !== 8 || interlace !== 0) {
    throw new Error(`Desteklenmeyen PNG biçimi (bitDepth=${bitDepth}, interlace=${interlace}).`);
  }

  const channels =
    colorType === 6 ? 4 :
    colorType === 2 ? 3 :
    colorType === 4 ? 2 :
    colorType === 0 || colorType === 3 ? 1 : 0;

  if (!channels) {
    throw new Error(`Desteklenmeyen PNG renk türü: ${colorType}`);
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);

  let inOff = 0;
  for (let y = 0; y < height; y++) {
    const filter = inflated[inOff++];
    const rowOut = y * stride;
    const prevRowOut = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const rawVal = inflated[inOff++];
      const a = x >= channels ? pixels[rowOut + x - channels] : 0;
      const b = y > 0 ? pixels[prevRowOut + x] : 0;
      const c = x >= channels && y > 0 ? pixels[prevRowOut + x - channels] : 0;

      let recon = rawVal;
      if (filter === 1) recon = (rawVal + a) & 0xff;
      else if (filter === 2) recon = (rawVal + b) & 0xff;
      else if (filter === 3) recon = (rawVal + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (rawVal + paethPredictor(a, b, c)) & 0xff;
      pixels[rowOut + x] = recon;
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const dst = i * 4;
    if (colorType === 6) {
      const src = i * 4;
      rgba[dst] = pixels[src];
      rgba[dst + 1] = pixels[src + 1];
      rgba[dst + 2] = pixels[src + 2];
      rgba[dst + 3] = pixels[src + 3];
    } else if (colorType === 2) {
      const src = i * 3;
      rgba[dst] = pixels[src];
      rgba[dst + 1] = pixels[src + 1];
      rgba[dst + 2] = pixels[src + 2];
      rgba[dst + 3] = 255;
    } else if (colorType === 4) {
      const src = i * 2;
      rgba[dst] = pixels[src];
      rgba[dst + 1] = pixels[src];
      rgba[dst + 2] = pixels[src];
      rgba[dst + 3] = pixels[src + 1];
    } else if (colorType === 3 && palette) {
      const idx = pixels[i];
      rgba[dst] = palette[idx * 3] || 0;
      rgba[dst + 1] = palette[idx * 3 + 1] || 0;
      rgba[dst + 2] = palette[idx * 3 + 2] || 0;
      rgba[dst + 3] = trns && idx < trns.length ? trns[idx] : 255;
    } else {
      const g = pixels[i];
      rgba[dst] = g;
      rgba[dst + 1] = g;
      rgba[dst + 2] = g;
      rgba[dst + 3] = 255;
    }
  }

  return { width, height, rgba };
}

function downsampleRgba(srcRgba, srcW, srcH, dstSize) {
  const out = Buffer.alloc(dstSize * dstSize * 4);
  const scaleX = srcW / dstSize;
  const scaleY = srcH / dstSize;

  for (let y = 0; y < dstSize; y++) {
    const sy0 = Math.floor(y * scaleY);
    const sy1 = Math.min(srcH, Math.max(sy0 + 1, Math.floor((y + 1) * scaleY)));

    for (let x = 0; x < dstSize; x++) {
      const sx0 = Math.floor(x * scaleX);
      const sx1 = Math.min(srcW, Math.max(sx0 + 1, Math.floor((x + 1) * scaleX)));

      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      let count = 0;

      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const p = (sy * srcW + sx) * 4;
          const a = srcRgba[p + 3];
          rSum += srcRgba[p] * a;
          gSum += srcRgba[p + 1] * a;
          bSum += srcRgba[p + 2] * a;
          aSum += a;
          count++;
        }
      }

      const dstIdx = (y * dstSize + x) * 4;
      if (aSum > 0 && count > 0) {
        out[dstIdx] = Math.round(rSum / aSum);
        out[dstIdx + 1] = Math.round(gSum / aSum);
        out[dstIdx + 2] = Math.round(bSum / aSum);
        out[dstIdx + 3] = Math.round(aSum / count);
      }
    }
  }
  return out;
}

function generateFallbackRgba(size = 1024) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.42;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (y * size + x) * 4;
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= radius) {
        const ring = dist <= radius * 0.72 && dist >= radius * 0.56;
        rgba[px] = ring ? 245 : 16;
        rgba[px + 1] = ring ? 250 : 128;
        rgba[px + 2] = ring ? 248 : 98;
        rgba[px + 3] = 255;
      } else {
        rgba[px] = 2;
        rgba[px + 1] = 7;
        rgba[px + 2] = 20;
        rgba[px + 3] = 255;
      }
    }
  }
  return rgba;
}

function buildMultiSizeIco(pngImagesBySize) {
  const count = pngImagesBySize.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let imageOffset = 6 + count * 16;

  for (const item of pngImagesBySize) {
    const entry = Buffer.alloc(16);
    entry[0] = item.size >= 256 ? 0 : item.size;
    entry[1] = item.size >= 256 ? 0 : item.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // 32 bpp
    entry.writeUInt32LE(item.png.length, 8);
    entry.writeUInt32LE(imageOffset, 12);
    dirEntries.push(entry);
    imageOffset += item.png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngImagesBySize.map((i) => i.png)]);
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
  fs.mkdirSync(path.dirname(targetPng), { recursive: true });

  if (!fs.existsSync(targetPng)) {
    const dims = fs.existsSync(sourceLogo) ? readPngDimensions(sourceLogo) : null;
    if (dims && dims.width >= 512 && dims.height >= 512) {
      fs.copyFileSync(sourceLogo, targetPng);
      console.log(`[icon] Copied ${path.relative(root, sourceLogo)} (${dims.width}x${dims.height}) -> build/icon.png.`);
    } else {
      const rgba = generateFallbackRgba(1024);
      fs.writeFileSync(targetPng, encodeRgbaToPng(1024, 1024, rgba));
      console.log('[icon] Generated 1024x1024 fallback PNG at build/icon.png.');
    }
  } else {
    const dims = readPngDimensions(targetPng);
    console.log(`[icon] Using build/icon.png (${dims?.width || '?'}x${dims?.height || '?'}).`);
  }

  // Generate multi-size Windows .ico (16, 32, 48, 64, 128, 256)
  let decoded;
  try {
    decoded = decodePngToRgba(targetPng);
  } catch (err) {
    console.warn(`[icon] PNG decode warning (${err.message}); using generated TG POS fallback.`);
    decoded = { width: 1024, height: 1024, rgba: generateFallbackRgba(1024) };
  }

  const icoImages = ICO_SIZES.map((size) => {
    const resized = downsampleRgba(decoded.rgba, decoded.width, decoded.height, size);
    return {
      size,
      png: encodeRgbaToPng(size, size, resized),
    };
  });

  const icoBuf = buildMultiSizeIco(icoImages);
  fs.writeFileSync(targetIco, icoBuf);
  console.log(`[icon] Wrote multi-size build/icon.ico (${ICO_SIZES.join(', ')} px, ${(icoBuf.length / 1024).toFixed(1)} KB).`);
}

main();
