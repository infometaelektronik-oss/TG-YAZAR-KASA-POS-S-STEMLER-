declare const __TG_APP_VERSION__: string | undefined;

export const APP_VERSION: string =
  typeof __TG_APP_VERSION__ === 'string' && __TG_APP_VERSION__.trim().length > 0
    ? __TG_APP_VERSION__.trim().replace(/^v/i, '')
    : '1.0.0';

export const APP_DISPLAY_NAME = 'TG POS Yazar Kasa';
export const APP_PUBLISHER = 'TG Bilişim';
export const APP_ID = 'com.tgpos.yazarkasa';
