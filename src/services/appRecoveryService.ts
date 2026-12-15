import { hardwareManager } from './hardwareService';

/**
 * Cleanly recovers from UI hangs/freezes by closing open hardware streams,
 * clearing transient UI/lock flags in sessionStorage (preserving SQLite data,
 * auth sessions, offline queue, and device configs), and restarting Electron
 * or reloading the Web runtime.
 */
export async function restartPosApplication(): Promise<void> {
  try {
    await hardwareManager.disconnectAllStreams();
  } catch {
    // non-fatal during recovery
  }

  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('tg_pos_ui_lock');
      sessionStorage.removeItem('tg_pos_transient_modal');
    }
  } catch {
    // ignore storage errors
  }

  if (typeof window !== 'undefined') {
    if (window.tgDesktop?.isDesktop && typeof window.tgDesktop.restartApp === 'function') {
      await window.tgDesktop.restartApp();
      return;
    }
    if (typeof document !== 'undefined' && document.querySelector('[data-pos-embedded="1"]')) {
      window.dispatchEvent(new CustomEvent('tg-pos-embedded-restart'));
      return;
    }
    window.location.reload();
  }
}
