import type { CustomerDisplayPayload } from '../components/pos/CustomerDisplayScreen';
import type { DesktopCustomerDisplayStatus } from '../types/pos';

const PRESENTATION_URL = '/customer-display';
let activePresentationConn: any = null;
let lastPayloadCache: CustomerDisplayPayload | null = null;

export interface WebDualScreenInfo {
  isDesktop: boolean;
  isExtendedScreen: boolean;
  presentationAvailable: boolean;
  presentationConnected: boolean;
  desktopStatus: DesktopCustomerDisplayStatus | null;
}

export function forwardCustomerDisplayToBridges(payload: CustomerDisplayPayload): void {
  lastPayloadCache = payload;
  if (typeof window === 'undefined') return;

  try {
    if (window.tgDesktop?.syncCustomerDisplay) {
      window.tgDesktop.syncCustomerDisplay(payload);
    }
  } catch {
    // ignore IPC failure
  }

  try {
    if (activePresentationConn && activePresentationConn.state === 'connected') {
      activePresentationConn.send(JSON.stringify(payload));
    }
  } catch {
    // ignore presentation send failure
  }
}

export async function inspectCustomerScreenCapability(): Promise<WebDualScreenInfo> {
  if (typeof window === 'undefined') {
    return {
      isDesktop: false,
      isExtendedScreen: false,
      presentationAvailable: false,
      presentationConnected: false,
      desktopStatus: null,
    };
  }

  if (window.tgDesktop?.getCustomerDisplayStatus) {
    try {
      const desktopStatus = await window.tgDesktop.getCustomerDisplayStatus();
      return {
        isDesktop: true,
        isExtendedScreen: desktopStatus.secondaryCount > 0,
        presentationAvailable: desktopStatus.secondaryCount > 0,
        presentationConnected: desktopStatus.active,
        desktopStatus,
      };
    } catch {
      // fall through
    }
  }

  const isExtendedScreen = Boolean((window.screen as any)?.isExtended);
  let presentationAvailable = false;

  try {
    const PresentationReq = (window as any).PresentationRequest;
    if (typeof PresentationReq === 'function') {
      const req = new PresentationReq([PRESENTATION_URL]);
      const avail = await req.getAvailability();
      presentationAvailable = Boolean(avail?.value);
    }
  } catch {
    presentationAvailable = false;
  }

  return {
    isDesktop: false,
    isExtendedScreen,
    presentationAvailable,
    presentationConnected: Boolean(activePresentationConn && activePresentationConn.state === 'connected'),
    desktopStatus: null,
  };
}

export async function launchCustomerScreenToSecondPanel(options?: {
  displayId?: number | null;
  forceIfSingle?: boolean;
}): Promise<{ ok: boolean; message: string; desktopStatus?: DesktopCustomerDisplayStatus | null }> {
  if (typeof window === 'undefined') {
    return { ok: false, message: 'Tarayıcı ortamı bulunamadı.' };
  }

  if (window.tgDesktop?.openCustomerDisplay) {
    const res = await window.tgDesktop.openCustomerDisplay(options);
    const status = window.tgDesktop.getCustomerDisplayStatus
      ? await window.tgDesktop.getCustomerDisplayStatus().catch(() => null)
      : null;

    if (res.ok) {
      if (lastPayloadCache && window.tgDesktop.syncCustomerDisplay) {
        window.tgDesktop.syncCustomerDisplay(lastPayloadCache);
      }
      return {
        ok: true,
        message: 'Müşteri ekranı ikinci panele tam ekran yansıtıldı.',
        desktopStatus: status,
      };
    }
    if (res.reason === 'no_secondary_display') {
      return {
        ok: false,
        message: 'İkinci monitör/panel algılanmadı. HDMI/DisplayPort bağlantısını kontrol edin.',
        desktopStatus: status,
      };
    }
    return {
      ok: false,
      message: 'İkinci panel açılamadı.',
      desktopStatus: status,
    };
  }

  // W3C Presentation API (Chrome / Edge cast to secondary display without window.open)
  const PresentationReq = (window as any).PresentationRequest;
  if (typeof PresentationReq === 'function') {
    try {
      const req = new PresentationReq([PRESENTATION_URL]);
      const conn = await req.start();
      activePresentationConn = conn;
      conn.onconnect = () => {
        if (lastPayloadCache) {
          try {
            conn.send(JSON.stringify(lastPayloadCache));
          } catch {
            // ignore
          }
        }
      };
      conn.onclose = () => {
        if (activePresentationConn === conn) activePresentationConn = null;
      };
      conn.onterminate = () => {
        if (activePresentationConn === conn) activePresentationConn = null;
      };
      if (conn.state === 'connected' && lastPayloadCache) {
        conn.send(JSON.stringify(lastPayloadCache));
      }
      return {
        ok: true,
        message: 'Müşteri ekranı harici 2. panele aktarıldı.',
      };
    } catch (err: any) {
      if (err?.name === 'NotFoundError') {
        return {
          ok: false,
          message:
            'Tarayıcı modu aktif: Doğrudan otomatik 2. monitör çıkışı için TG POS Masaüstü (.exe / AppImage) uygulamasını kullanın.',
        };
      }
      if (err?.name === 'AbortError' || err?.name === 'NotAllowedError') {
        return { ok: false, message: 'İkinci ekran seçimi iptal edildi.' };
      }
    }
  }

  return {
    ok: false,
    message:
      'Web tarayıcısında otomatik 2. monitör kontrolü kısıtlıdır. TG POS Masaüstü uygulaması açılışta 2. panele otomatik tam ekran açılır.',
  };
}

export async function stopCustomerScreenSecondPanel(): Promise<{
  ok: boolean;
  desktopStatus?: DesktopCustomerDisplayStatus | null;
}> {
  if (typeof window === 'undefined') return { ok: false };

  if (activePresentationConn) {
    try {
      activePresentationConn.terminate();
    } catch {
      // ignore
    }
    activePresentationConn = null;
  }

  if (window.tgDesktop?.closeCustomerDisplay) {
    await window.tgDesktop.closeCustomerDisplay();
    const status = window.tgDesktop.getCustomerDisplayStatus
      ? await window.tgDesktop.getCustomerDisplayStatus().catch(() => null)
      : null;
    return { ok: true, desktopStatus: status };
  }

  return { ok: true };
}
