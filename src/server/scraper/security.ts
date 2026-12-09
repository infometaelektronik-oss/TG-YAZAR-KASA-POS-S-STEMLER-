import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

const ALLOWED_LOCAL_FEED_HOST = 'feeds.local-catalog';

export function isPrivateOrReservedIp(ip: string): boolean {
  if (!ip) return true;
  if (ip === '::1' || ip === '::' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) {
    return true;
  }
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => isNaN(p))) return true;
    const [a, b] = parts;
    if (a === 0) return true;
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a >= 224) return true; // multicast / reserved
  }
  return false;
}

export async function validateScraperSourceUrl(rawUrl: string): Promise<{
  safe: boolean;
  isBuiltinFeed: boolean;
  parsed?: URL;
  error?: string;
}> {
  let parsed: URL;
  try {
    parsed = new URL((rawUrl || '').trim());
  } catch {
    return { safe: false, isBuiltinFeed: false, error: 'Geçersiz kaynak URL formatı.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      safe: false,
      isBuiltinFeed: false,
      error: 'Güvenlik politikası gereği yalnızca HTTPS kaynak URL adreslerine izin verilir.',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname === ALLOWED_LOCAL_FEED_HOST) {
    return { safe: true, isBuiltinFeed: true, parsed };
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    return {
      safe: false,
      isBuiltinFeed: false,
      error: 'Dahili/yerel ağ adresleri (SSRF koruması) tarayıcı kaynakları için engellendi.',
    };
  }

  if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
    return {
      safe: false,
      isBuiltinFeed: false,
      error: 'Özel IP aralığına (SSRF) erişim reddedildi.',
    };
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (records.length === 0 || records.some((r) => isPrivateOrReservedIp(r.address))) {
      return {
        safe: false,
        isBuiltinFeed: false,
        error: 'Alan adı özel/loopback IP adresine çözümlendiği için engellendi.',
      };
    }
  } catch {
    return {
      safe: false,
      isBuiltinFeed: false,
      error: `Alan adı DNS çözümlemesi başarısız: ${hostname}`,
    };
  }

  return { safe: true, isBuiltinFeed: false, parsed };
}

export function validateImageMagicBytes(buf: Buffer): { valid: boolean; mimeType?: string } {
  if (!buf || buf.length < 12) return { valid: false };
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { valid: true, mimeType: 'image/jpeg' };
  }
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { valid: true, mimeType: 'image/png' };
  }
  // WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { valid: true, mimeType: 'image/webp' };
  }
  // GIF
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') {
    return { valid: true, mimeType: 'image/gif' };
  }
  return { valid: false };
}

export function sanitizeSafeFilename(name: string): string {
  return path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
}
