import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getActiveTenantId, getDb, runInTransaction } from '../db/connection.ts';
import { safeFetchNoSsrf, sanitizeSafeFilename, validateImageMagicBytes, validateScraperSourceUrl } from './security.ts';

export interface ProcessedImageResult {
  imageUrl: string;
  localPath: string | null;
  sha256Hash: string;
  mimeType: string;
  deduplicated: boolean;
  licenseType: string;
  sourceDomain?: string;
  isValid: boolean;
}

const DATA_ASSETS_BASE = process.env.TG_POS_DATA_DIR
  ? path.resolve(process.env.TG_POS_DATA_DIR, 'assets')
  : path.resolve(process.cwd(), 'public', 'assets');
const SCRAPED_IMAGE_DIR = path.resolve(DATA_ASSETS_BASE, 'scraped');
const MANUAL_UPLOAD_DIR = path.resolve(DATA_ASSETS_BASE, 'uploads');

function resolveUploadPath(baseDir: string, filename: string): string {
  const safeName = sanitizeSafeFilename(filename);
  const full = path.resolve(baseDir, safeName);
  if (!full.startsWith(baseDir + path.sep)) {
    throw new Error('Güvensiz dosya yolu.');
  }
  return full;
}

export async function processAndStoreProductImage(options: {
  imageUrl?: string | null;
  licenseType?: string;
  downloadRemote?: boolean;
}): Promise<ProcessedImageResult | null> {
  const url = (options.imageUrl || '').trim();
  if (!url) return null;

  // Local pre-verified POS assets (.png / .jpg / .webp)
  if (url.startsWith('/assets/products/') || url.startsWith('/assets/uploads/')) {
    const normalized = url.replace(/\.(svg|jpg)$/i, '.png');
    const hash = crypto.createHash('sha256').update(normalized).digest('hex');
    const mimeType = normalized.endsWith('.png')
      ? 'image/png'
      : normalized.endsWith('.webp')
      ? 'image/webp'
      : 'image/jpeg';
    return {
      imageUrl: normalized,
      localPath: normalized,
      sha256Hash: hash,
      mimeType,
      deduplicated: true,
      licenseType: options.licenseType || 'local_pos_asset',
      sourceDomain: 'local',
      isValid: true,
    };
  }

  // Validate external HTTPS URL against SSRF
  const sec = await validateScraperSourceUrl(url);
  if (!sec.safe || sec.isBuiltinFeed) {
    return null;
  }

  const sourceDomain = sec.parsed?.hostname || undefined;
  const db = getDb();

  if (options.downloadRemote) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 6000);
      const resp = await safeFetchNoSsrf(url, {
        signal: ctrl.signal,
        headers: { 'User-Agent': 'TG-POS-SmartScraper/1.0' },
      });
      clearTimeout(t);

      if (!resp.ok) return null;
      const arrayBuf = await resp.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      if (buf.length < 256 || buf.length > 5 * 1024 * 1024) return null;

      const magic = validateImageMagicBytes(buf);
      if (!magic.valid || !magic.mimeType) return null;

      const sha256Hash = crypto.createHash('sha256').update(buf).digest('hex');

      const existing = db
        .prepare('SELECT local_path, mime_type FROM product_images WHERE sha256_hash = ? LIMIT 1')
        .get(sha256Hash) as { local_path: string | null; mime_type: string | null } | undefined;

      if (existing?.local_path) {
        return {
          imageUrl: url,
          localPath: existing.local_path,
          sha256Hash,
          mimeType: existing.mime_type || magic.mimeType,
          deduplicated: true,
          licenseType: options.licenseType || 'permitted_feed',
          sourceDomain,
          isValid: true,
        };
      }

      if (!fs.existsSync(SCRAPED_IMAGE_DIR)) {
        fs.mkdirSync(SCRAPED_IMAGE_DIR, { recursive: true });
      }
      const ext = magic.mimeType === 'image/png' ? 'png' : magic.mimeType === 'image/webp' ? 'webp' : 'jpg';
      const filename = sanitizeSafeFilename(`${sha256Hash.slice(0, 16)}.${ext}`);
      const fullDest = resolveUploadPath(SCRAPED_IMAGE_DIR, filename);
      fs.writeFileSync(fullDest, buf);

      return {
        imageUrl: url,
        localPath: `/assets/scraped/${filename}`,
        sha256Hash,
        mimeType: magic.mimeType,
        deduplicated: false,
        licenseType: options.licenseType || 'permitted_feed',
        sourceDomain,
        isValid: true,
      };
    } catch {
      return null;
    }
  }

  const hash = crypto.createHash('sha256').update(url).digest('hex');
  return {
    imageUrl: url,
    localPath: url,
    sha256Hash: hash,
    mimeType: url.endsWith('.png') ? 'image/png' : 'image/jpeg',
    deduplicated: false,
    licenseType: options.licenseType || 'permitted_feed',
    sourceDomain,
    isValid: true,
  };
}

export function uploadManualProductImage(options: {
  productId: string;
  base64DataUrl: string;
  setAsPrimary?: boolean;
  approvedBy?: string;
  businessId?: string;
}): { id: string; publicPath: string; mimeType: string; sha256Hash: string } {
  const dbConn = getDb();
  const ownerId = options.businessId || getActiveTenantId();
  const prod = dbConn
    .prepare('SELECT id, business_id FROM products WHERE id = ?')
    .get(options.productId) as { id: string; business_id: string } | undefined;
  if (!prod || (options.businessId && prod.business_id !== ownerId)) {
    throw new Error('Ürün bulunamadı veya bu işletmeye ait değil.');
  }

  const match = options.base64DataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Desteklenen görsel formatı PNG, JPEG veya WEBP olmalıdır.');
  }

  const buf = Buffer.from(match[2], 'base64');
  if (buf.length < 64 || buf.length > 4 * 1024 * 1024) {
    throw new Error('Görsel boyutu 64 bayt ile 4 MB arasında olmalıdır.');
  }

  const magic = validateImageMagicBytes(buf);
  if (!magic.valid || !magic.mimeType) {
    throw new Error('Geçersiz görsel dosya içeriği (magic byte doğrulaması başarısız).');
  }
  const verifiedMimeType: string = magic.mimeType;

  const sha256Hash = crypto.createHash('sha256').update(buf).digest('hex');
  const ext = verifiedMimeType === 'image/png' ? 'png' : verifiedMimeType === 'image/webp' ? 'webp' : 'jpg';
  const safeTenantDir = sanitizeSafeFilename(prod.business_id || 'biz-default');
  const tenantUploadDir = path.resolve(MANUAL_UPLOAD_DIR, safeTenantDir);
  if (!tenantUploadDir.startsWith(MANUAL_UPLOAD_DIR + path.sep)) {
    throw new Error('Güvensiz kiracı yükleme dizini.');
  }
  const filename = sanitizeSafeFilename(`usr_${sha256Hash.slice(0, 18)}.${ext}`);

  if (!fs.existsSync(tenantUploadDir)) {
    fs.mkdirSync(tenantUploadDir, { recursive: true });
  }
  const dest = resolveUploadPath(tenantUploadDir, filename);
  if (!fs.existsSync(dest)) {
    fs.writeFileSync(dest, buf);
  }
  const publicPath = `/assets/uploads/${safeTenantDir}/${filename}`;
  const now = Date.now();
  const imgId = `img-usr-${now}-${Math.random().toString(36).slice(2, 6)}`;

  runInTransaction((db) => {
    if (options.setAsPrimary !== false) {
      db.prepare('UPDATE product_images SET is_primary = 0 WHERE product_id = ?').run(options.productId);
      db.prepare('UPDATE products SET image = ?, emoji = NULL, updated_at = ? WHERE id = ?').run(
        publicPath,
        now,
        options.productId
      );
    }

    db.prepare(
      `INSERT INTO product_images (
        id, product_id, image_url, local_path, sha256_hash, mime_type,
        license_type, source_domain, acquired_at, license_verified, match_confidence,
        verification_status, approved_by, sort_order, user_selected_locked, is_primary, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'user_uploaded', 'local', ?, 1, 100, 'approved', ?, 0, ?, ?, 'active', ?)`
    ).run(
      imgId,
      options.productId,
      publicPath,
      publicPath,
      sha256Hash,
      verifiedMimeType,
      now,
      options.approvedBy || 'operator',
      options.setAsPrimary !== false ? 1 : 0,
      options.setAsPrimary !== false ? 1 : 0,
      now
    );
  });

  return { id: imgId, publicPath, mimeType: verifiedMimeType, sha256Hash };
}

export function selectPrimaryProductImage(
  productId: string,
  imageId: string,
  approvedBy = 'operator',
  businessId?: string
): { ok: boolean; imagePath?: string } {
  const db = getDb();
  const prod = db
    .prepare('SELECT id, business_id FROM products WHERE id = ?')
    .get(productId) as { id: string; business_id: string } | undefined;
  if (!prod || (businessId && prod.business_id !== businessId)) {
    return { ok: false };
  }

  const row = db
    .prepare('SELECT id, local_path, image_url FROM product_images WHERE id = ? AND product_id = ?')
    .get(imageId, productId) as { id: string; local_path: string | null; image_url: string } | undefined;

  if (!row) return { ok: false };
  const targetPath = row.local_path || row.image_url;
  const now = Date.now();

  runInTransaction(() => {
    db.prepare('UPDATE product_images SET is_primary = 0, user_selected_locked = 0 WHERE product_id = ?').run(productId);
    db.prepare(
      `UPDATE product_images
       SET is_primary = 1, user_selected_locked = 1, verification_status = 'approved', approved_by = ?
       WHERE id = ?`
    ).run(approvedBy, imageId);
    db.prepare('UPDATE products SET image = ?, emoji = NULL, updated_at = ? WHERE id = ?').run(
      targetPath,
      now,
      productId
    );
  });

  return { ok: true, imagePath: targetPath };
}
