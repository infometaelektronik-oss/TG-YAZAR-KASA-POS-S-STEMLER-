import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

const ALLOWED_LOCAL_FEED_HOST = 'feeds.local-catalog';

function parseIpv4Parts(ip: string): number[] | null {
  if (!net.isIPv4(ip)) return null;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return null;
  return parts;
}

function isPrivateIpv4Parts(parts: number[]): boolean {
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT / Alibaba metadata
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 / 192.0.2.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  if (!rawIp) return true;
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 dotted (::ffff:127.0.0.1) and compact hex (::ffff:7f00:1)
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice('::ffff:'.length);
    const v4 = parseIpv4Parts(tail);
    if (v4) return isPrivateIpv4Parts(v4);
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      return isPrivateIpv4Parts([(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff]);
    }
    return true;
  }

  if (
    ip === '::1' ||
    ip === '::' ||
    ip.startsWith('fe80:') ||
    ip.startsWith('fe9') ||
    ip.startsWith('fea') ||
    ip.startsWith('feb') ||
    ip.startsWith('fc') ||
    ip.startsWith('fd') ||
    ip.startsWith('ff')
  ) {
    return true;
  }

  const v4 = parseIpv4Parts(ip);
  if (v4) return isPrivateIpv4Parts(v4);
  if (net.isIPv6(ip)) {
    // Reject non-global IPv6 if unspecified/embedded
    if (ip.startsWith('0:') || ip.startsWith('::')) return true;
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

  if (parsed.username || parsed.password) {
    return {
      safe: false,
      isBuiltinFeed: false,
      error: 'URL içinde gömülü kimlik bilgisine izin verilmez.',
    };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (hostname === ALLOWED_LOCAL_FEED_HOST) {
    return { safe: true, isBuiltinFeed: true, parsed };
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal' ||
    hostname === 'metadata.goog'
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

export async function safeFetchNoSsrf(
  rawUrl: string,
  init: RequestInit = {},
  maxRedirects = 3
): Promise<globalThis.Response> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const sec = await validateScraperSourceUrl(currentUrl);
    if (!sec.safe || sec.isBuiltinFeed || !sec.parsed) {
      throw new Error(sec.error || 'Güvenlik politikası gereği harici URL erişimi engellendi.');
    }
    const resp = await fetch(sec.parsed.toString(), {
      ...init,
      redirect: 'manual',
    });
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        throw new Error(`Yönlendirme hedefi eksik (HTTP ${resp.status}).`);
      }
      if (hop === maxRedirects) {
        throw new Error('Çok fazla yönlendirme (redirect) nedeniyle istek durduruldu.');
      }
      currentUrl = new URL(location, sec.parsed).toString();
      continue;
    }
    return resp;
  }
  throw new Error('İstek yönlendirme sınırını aştı.');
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
