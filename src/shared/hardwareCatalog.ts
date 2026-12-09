import type { PrinterConnectionType, ScaleMode, ScaleProtocol } from '../types/pos';

export type HardwareCategory =
  | 'okc_pos'
  | 'scale'
  | 'printer'
  | 'scanner'
  | 'drawer'
  | 'vfd'
  | 'kds'
  | 'rfid_msr';

export type HardwareProtocolId =
  | 'rs232_serial'
  | 'usb_serial'
  | 'webusb_hid'
  | 'ethernet_tcp'
  | 'bluetooth_spp'
  | 'gib_gmp3_okc'
  | 'esc_pos'
  | 'zpl_tspl_cpcl'
  | 'keyboard_wedge'
  | 'browser_print'
  | 'opos_upos_javapos'
  | 'ipp_snmp_print'
  | 'webbluetooth_gatt'
  | 'nfc_rfid_msr'
  | 'gib_earsiv_tsm'
  | 'kds_display';

export interface ProtocolDefinition {
  id: HardwareProtocolId;
  name: string;
  shortLabel: string;
  transportLayer: string;
  defaultPorts: string;
  description: string;
  supportedCategories: HardwareCategory[];
}

export interface MarketHardwareModel {
  id: string;
  category: HardwareCategory;
  brand: string;
  model: string;
  displayName: string;
  popularInTurkey: boolean;
  supportedProtocols: HardwareProtocolId[];
  defaultProtocol: HardwareProtocolId;
  usbVendorIds?: string[]; // lowercase 4-hex e.g. '04b8'
  usbProductIds?: string[]; // lowercase 4-hex
  defaultTcpPort?: number;
  defaultBaudRate?: number;
  dataBits?: 7 | 8;
  stopBits?: 1 | 2;
  parity?: 'none' | 'even' | 'odd';
  flowControl?: 'none' | 'hardware';
  scaleProtocol?: ScaleProtocol;
  scalePollCommand?: string;
  printerConnectionType?: PrinterConnectionType;
  paperWidth?: 58 | 80;
  driverPackageName: string;
  driverVersion: string;
  notes: string;
}

export interface UsbVendorDescriptor {
  vid: string;
  vendorName: string;
  chipsetOrBrand: string;
  likelyCategories: HardwareCategory[];
  suggestedBaudRate?: number;
}

export const HARDWARE_PROTOCOLS: ProtocolDefinition[] = [
  {
    id: 'gib_gmp3_okc',
    name: 'GİB GMP3 / TSM Mali ÖKC Protokolü',
    shortLabel: 'GİB GMP3',
    transportLayer: 'Ethernet TCP/IP • RS-232 • USB CDC',
    defaultPorts: 'TCP 4100 / 4444 / 5000 / 5001',
    description: 'Yeni Nesil ÖKC yazar kasa POS cihazları ile çift yönlü satış tutarı ve mali fiş eşleştirme protokolü.',
    supportedCategories: ['okc_pos'],
  },
  {
    id: 'gib_earsiv_tsm',
    name: 'GİB e-Arşiv / TSM Bulut Köprüsü',
    shortLabel: 'e-Arşiv/TSM',
    transportLayer: 'HTTPS REST / Mutual TLS • JSON',
    defaultPorts: 'TCP 443 / 8443',
    description: 'Android ÖKC TSM bulut merkezleri ve e-Arşiv/e-Fatura mali mühür servisleriyle doğrudan entegrasyon.',
    supportedCategories: ['okc_pos'],
  },
  {
    id: 'ethernet_tcp',
    name: 'Ethernet LAN TCP/IP Raw Soket',
    shortLabel: 'TCP/IP LAN',
    transportLayer: 'RJ45 LAN / Wi-Fi Soket',
    defaultPorts: '9100 (Yazıcı) • 4001/8000 (Terazi) • 5000 (ÖKC)',
    description: 'Ağ üzerindeki terazi, yazıcı, KDS ve yazar kasa terminallerine doğrudan TCP soket köprüsü ile bağlanır.',
    supportedCategories: ['okc_pos', 'scale', 'printer', 'vfd', 'kds'],
  },
  {
    id: 'rs232_serial',
    name: 'RS-232 Seri Port (COM / TTY)',
    shortLabel: 'RS-232 COM',
    transportLayer: 'DB9 Seri Kablo • /dev/ttyS* • COM1-32',
    defaultPorts: '2400 - 115200 bps (8N1 / 7E1)',
    description: 'Klasik terazi, yazar kasa ve VFD müşteri ekranları için donanımsal seri port iletişimi.',
    supportedCategories: ['okc_pos', 'scale', 'printer', 'scanner', 'vfd'],
  },
  {
    id: 'usb_serial',
    name: 'USB CDC / USB-Seri Dönüştürücü',
    shortLabel: 'USB-COM',
    transportLayer: 'FTDI • CH340 • CP2102 • Prolific PL2303',
    defaultPorts: 'Web Serial • /dev/ttyUSB* • /dev/cu.usb* • COM*',
    description: 'USB kablosu veya USB-RS232 çevirici ile bağlanan tüm terazi, yazıcı ve ÖKC cihazlarını otomatik tanır.',
    supportedCategories: ['okc_pos', 'scale', 'printer', 'scanner', 'vfd'],
  },
  {
    id: 'webusb_hid',
    name: 'WebUSB & USB HID Doğrudan Sürücü',
    shortLabel: 'WebUSB / HID',
    transportLayer: 'Doğrudan USB Endpoint (Sürücüsüz)',
    defaultPorts: 'USB VID/PID Endpoint',
    description: 'Tarayıcı ve Electron içinden doğrudan USB POS yazıcı, okuyucu ve NFC kart terminallerini okur.',
    supportedCategories: ['printer', 'scanner', 'okc_pos', 'rfid_msr'],
  },
  {
    id: 'esc_pos',
    name: 'ESC/POS Termal Fiş & RJ11 Çekmece',
    shortLabel: 'ESC/POS',
    transportLayer: 'USB • Ethernet 9100 • RS-232 • Bluetooth',
    defaultPorts: 'CP857 Türkçe • ESC p Çekmece Darbesi',
    description: '58mm ve 80mm termal fiş basımı, otomatik kağıt kesme ve RJ11 para çekmecesi açma komut seti.',
    supportedCategories: ['printer', 'drawer'],
  },
  {
    id: 'zpl_tspl_cpcl',
    name: 'ZPL II / TSPL / CPCL / EPL Barkod Etiket Dili',
    shortLabel: 'ZPL / TSPL',
    transportLayer: 'USB • Ethernet 9100 • RS-232',
    defaultPorts: 'RAW 9100 / USB-LP',
    description: 'Raf etiketi, terazi barkodu ve ürün etiketi yazıcıları için vektörel barkod yazdırma dili.',
    supportedCategories: ['printer'],
  },
  {
    id: 'opos_upos_javapos',
    name: 'OPOS / UPOS / JavaPOS Birleşik Sürücü',
    shortLabel: 'OPOS / UPOS',
    transportLayer: 'Windows OPOS • Linux/macOS JavaPOS',
    defaultPorts: 'UnifiedPOS Logical Device',
    description: 'NCR, Diebold Nixdorf, Toshiba, Fujitsu ve kurumsal market kasalarıyla tam uyumlu endüstri standardı.',
    supportedCategories: ['okc_pos', 'scale', 'printer', 'scanner', 'drawer', 'vfd', 'rfid_msr'],
  },
  {
    id: 'ipp_snmp_print',
    name: 'IPP / LPD / SNMP Ağ Yazdırma & İzleme',
    shortLabel: 'IPP / SNMP',
    transportLayer: 'TCP 631 (IPP) • TCP 515 (LPD) • UDP 161',
    defaultPorts: 'TCP 631 / 515 / UDP 161',
    description: 'Kurumsal ağ yazıcıları ve Brother/Zebra etiket makineleri için kağıt durumu ve IPP yazdırma desteği.',
    supportedCategories: ['printer'],
  },
  {
    id: 'bluetooth_spp',
    name: 'Bluetooth SPP / Mobil Seri Köprü',
    shortLabel: 'Bluetooth SPP',
    transportLayer: 'Kablosuz Sanal COM / RFCOMM',
    defaultPorts: 'COM Bluetooth / 9600-115200 bps',
    description: 'Mobil saha satış el terminalleri, taşınabilir fiş yazıcıları ve kablosuz barkod okuyucular için.',
    supportedCategories: ['printer', 'scanner', 'okc_pos'],
  },
  {
    id: 'webbluetooth_gatt',
    name: 'WebBluetooth BLE GATT Kablosuz Protokolü',
    shortLabel: 'BLE GATT',
    transportLayer: 'Bluetooth Low Energy 4.x / 5.x GATT',
    defaultPorts: 'BLE Characteristic UUID',
    description: 'Mobil yazıcılar, kablosuz teraziler ve taşınabilir barkod/NFC okuyucularla kablosuz BLE iletişim kurar.',
    supportedCategories: ['printer', 'scale', 'scanner', 'rfid_msr'],
  },
  {
    id: 'keyboard_wedge',
    name: 'HID Klavye Emülasyonu (Tak-Çalıştır)',
    shortLabel: 'HID Klavye',
    transportLayer: 'USB / 2.4GHz Dongle / Bluetooth HID',
    defaultPorts: 'Otomatik Hızlı Tarama + Enter (CR)',
    description: 'Ek sürücü gerektirmeyen kablolu/kablosuz tüm barkod ve kart okuyucuları kasa ekranında otomatik yakalar.',
    supportedCategories: ['scanner', 'rfid_msr'],
  },
  {
    id: 'nfc_rfid_msr',
    name: 'NFC / RFID (ISO 14443) & Manyetik Kart (MSR)',
    shortLabel: 'NFC / MSR',
    transportLayer: 'PC/SC CCID • USB HID • Wiegand-USB',
    defaultPorts: 'PC/SC Akıllı Kart / HID Track 1-2',
    description: 'Personel kartı, sadakat NFC etiketi, Mifare kart ve 3 izli MSR kart okuyucu entegrasyonu.',
    supportedCategories: ['rfid_msr', 'scanner'],
  },
  {
    id: 'kds_display',
    name: 'KDS Mutfak Ekranı & Sipariş Akışı',
    shortLabel: 'KDS Ekran',
    transportLayer: 'LAN WebSocket / TCP / HDMI Dokunmatik',
    defaultPorts: 'TCP 8080 / 9200',
    description: 'Restoran, kafe ve pastanelerde kasadan kesilen adisyonu mutfak/baristaya anlık ileten KDS protokolü.',
    supportedCategories: ['kds', 'vfd'],
  },
  {
    id: 'browser_print',
    name: 'İşletim Sistemi Spooler & PDF Baskı',
    shortLabel: 'OS Spooler',
    transportLayer: 'Windows / macOS / Linux Yazıcı Kuyruğu',
    defaultPorts: 'Sistem Varsayılan Yazıcı',
    description: 'Bilgisayarda halihazırda kurulu masaüstü veya ağ yazıcı sürücüleri üzerinden sorunsuz çıktı alır.',
    supportedCategories: ['printer'],
  },
];

export const USB_VENDOR_MAP: UsbVendorDescriptor[] = [
  { vid: '0403', vendorName: 'FTDI', chipsetOrBrand: 'FT232R USB-to-RS232 Köprüsü', likelyCategories: ['scale', 'okc_pos', 'printer', 'vfd'], suggestedBaudRate: 9600 },
  { vid: '1a86', vendorName: 'QinHeng Electronics', chipsetOrBrand: 'CH340 / CH341 USB-Seri & Yazıcı', likelyCategories: ['scale', 'printer', 'okc_pos'], suggestedBaudRate: 9600 },
  { vid: '10c4', vendorName: 'Silicon Labs', chipsetOrBrand: 'CP2102 / CP210x USB-UART Köprüsü', likelyCategories: ['scale', 'okc_pos', 'printer'], suggestedBaudRate: 9600 },
  { vid: '067b', vendorName: 'Prolific', chipsetOrBrand: 'PL2303 USB-RS232 Dönüştürücü', likelyCategories: ['scale', 'okc_pos', 'vfd'], suggestedBaudRate: 9600 },
  { vid: '04b8', vendorName: 'Seiko Epson', chipsetOrBrand: 'Epson TM Serisi ESC/POS Termal', likelyCategories: ['printer'], suggestedBaudRate: 38400 },
  { vid: '0519', vendorName: 'Star Micronics', chipsetOrBrand: 'Star TSP Termal Yazıcı', likelyCategories: ['printer'], suggestedBaudRate: 9600 },
  { vid: '1504', vendorName: 'Bixolon', chipsetOrBrand: 'Bixolon SRP / SLP Yazıcı', likelyCategories: ['printer'], suggestedBaudRate: 9600 },
  { vid: '04e8', vendorName: 'Samsung / Bixolon', chipsetOrBrand: 'Bixolon / Sam4s USB Termal Yazıcı', likelyCategories: ['printer'], suggestedBaudRate: 9600 },
  { vid: '0483', vendorName: 'STMicroelectronics / POS', chipsetOrBrand: 'Xprinter / Rongta / PosLab USB POS', likelyCategories: ['printer', 'okc_pos'], suggestedBaudRate: 9600 },
  { vid: '20d1', vendorName: 'HPRT / Xiamen Hanin', chipsetOrBrand: 'HPRT Termal Fiş & Etiket Yazıcı', likelyCategories: ['printer'], suggestedBaudRate: 9600 },
  { vid: '154f', vendorName: 'SNBC', chipsetOrBrand: 'SNBC BTP Termal Yazıcı', likelyCategories: ['printer'], suggestedBaudRate: 9600 },
  { vid: '0a5f', vendorName: 'Zebra Technologies', chipsetOrBrand: 'Zebra Etiket Yazıcı (ZPL)', likelyCategories: ['printer'], suggestedBaudRate: 9600 },
  { vid: '1203', vendorName: 'TSC Auto ID', chipsetOrBrand: 'TSC Barkod Etiket Yazıcı (TSPL)', likelyCategories: ['printer'], suggestedBaudRate: 9600 },
  { vid: '04f9', vendorName: 'Brother Industries', chipsetOrBrand: 'Brother QL / TD Etiket Yazıcı', likelyCategories: ['printer'], suggestedBaudRate: 9600 },
  { vid: '0dd4', vendorName: 'Custom Engineering', chipsetOrBrand: 'Custom K3 / VKP Termal & Mali Yazıcı', likelyCategories: ['printer', 'okc_pos'], suggestedBaudRate: 115200 },
  { vid: '0fe6', vendorName: 'ICS / Kontron POS', chipsetOrBrand: 'Rongta / Citizen / POS Termal Yazıcı', likelyCategories: ['printer'], suggestedBaudRate: 9600 },
  { vid: '0d3a', vendorName: 'Posiflex', chipsetOrBrand: 'Posiflex POS Yazıcı / VFD Ekran', likelyCategories: ['printer', 'vfd'], suggestedBaudRate: 9600 },
  { vid: '0c2e', vendorName: 'Honeywell', chipsetOrBrand: 'Honeywell Voyager / Xenon Okuyucu', likelyCategories: ['scanner'], suggestedBaudRate: 9600 },
  { vid: '05e0', vendorName: 'Symbol / Zebra', chipsetOrBrand: 'Symbol LS2208 / DS2208 Barkod Okuyucu', likelyCategories: ['scanner'], suggestedBaudRate: 9600 },
  { vid: '05f9', vendorName: 'Datalogic', chipsetOrBrand: 'Datalogic QuickScan / Magellan Okuyucu', likelyCategories: ['scanner'], suggestedBaudRate: 9600 },
  { vid: '1eab', vendorName: 'Newland', chipsetOrBrand: 'Newland HR / FR Barkod Okuyucu', likelyCategories: ['scanner'], suggestedBaudRate: 9600 },
  { vid: '080c', vendorName: 'Opticon', chipsetOrBrand: 'Opticon Lazer & 2D Barkod Okuyucu', likelyCategories: ['scanner'], suggestedBaudRate: 9600 },
  { vid: '13ba', vendorName: 'PCPlay / CipherLab', chipsetOrBrand: 'CipherLab / Generic HID Barkod & MSR', likelyCategories: ['scanner', 'rfid_msr'], suggestedBaudRate: 9600 },
  { vid: '0b00', vendorName: 'Ingenico', chipsetOrBrand: 'Ingenico Yeni Nesil ÖKC POS', likelyCategories: ['okc_pos'], suggestedBaudRate: 115200 },
  { vid: '079b', vendorName: 'Sagem / Ingenico', chipsetOrBrand: 'ÖKC / PINPad Terminali', likelyCategories: ['okc_pos'], suggestedBaudRate: 115200 },
  { vid: '11ca', vendorName: 'VeriFone', chipsetOrBrand: 'VeriFone VX / V240m ÖKC & PINPad', likelyCategories: ['okc_pos'], suggestedBaudRate: 115200 },
  { vid: '2fb8', vendorName: 'PAX Technology', chipsetOrBrand: 'PAX A920 / S900 Android ÖKC', likelyCategories: ['okc_pos'], suggestedBaudRate: 115200 },
  { vid: '1b1f', vendorName: 'Olivetti / EPS', chipsetOrBrand: 'Olivetti Yeni Nesil Yazar Kasa', likelyCategories: ['okc_pos'], suggestedBaudRate: 115200 },
  { vid: '2d95', vendorName: 'Sunmi', chipsetOrBrand: 'Sunmi Android POS Terminali', likelyCategories: ['okc_pos', 'printer'], suggestedBaudRate: 115200 },
  { vid: '072f', vendorName: 'ACS (Advanced Card)', chipsetOrBrand: 'ACR122U NFC / RFID Akıllı Kart Okuyucu', likelyCategories: ['rfid_msr'], suggestedBaudRate: 115200 },
  { vid: '040b', vendorName: 'Weltrend / MagTek', chipsetOrBrand: 'MSR Manyetik Şeritli Kart Okuyucu', likelyCategories: ['rfid_msr'], suggestedBaudRate: 9600 },
  { vid: '0525', vendorName: 'Netchip USB Gadget', chipsetOrBrand: 'Android POS / iMin / Telpo USB CDC', likelyCategories: ['okc_pos', 'printer'], suggestedBaudRate: 115200 },
  { vid: '2341', vendorName: 'POS Denetleyici', chipsetOrBrand: 'Kasa Çekmecesi / Seri Terazi Kontrolcüsü', likelyCategories: ['scale', 'drawer', 'vfd'], suggestedBaudRate: 9600 },
];

export const MARKET_HARDWARE_CATALOG: MarketHardwareModel[] = [
  // =========================================================================
  // 1. ÖKC / YENİ NESİL YAZAR KASA & ENDÜSTRİYEL POS TERMİNALLERİ (23 MODEL)
  // =========================================================================
  {
    id: 'okc-beko-220tr',
    category: 'okc_pos',
    brand: 'Beko',
    model: '220 TR',
    displayName: 'Beko 220 TR Mobil Yeni Nesil ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'usb_serial', 'rs232_serial', 'ethernet_tcp'],
    defaultProtocol: 'gib_gmp3_okc',
    usbVendorIds: ['0403', '10c4', '1a86'],
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    driverPackageName: 'TG-OKC-Beko-GMP3-Driver',
    driverVersion: '3.4.1',
    notes: 'GİB GMP3 uyumlu USB CDC / RS-232 veya Wi-Fi TCP:5000 üzerinden tutar gönderimi ve fiş kapatma.',
  },
  {
    id: 'okc-beko-300tr',
    category: 'okc_pos',
    brand: 'Beko',
    model: '300 TR',
    displayName: 'Beko 300 TR Masaüstü & Mobil ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'ethernet_tcp', 'usb_serial', 'rs232_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    usbVendorIds: ['0403', '10c4'],
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    driverPackageName: 'TG-OKC-Beko300-GMP3',
    driverVersion: '4.1.0',
    notes: 'Ethernet TCP:5000 ve USB üzerinden yüksek hızlı GMP3 haberleşme profili.',
  },
  {
    id: 'okc-beko-400tr',
    category: 'okc_pos',
    brand: 'Beko',
    model: '400 TR Android',
    displayName: 'Beko 400 TR Android ÖKC POS',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'gib_earsiv_tsm', 'ethernet_tcp', 'usb_serial', 'bluetooth_spp'],
    defaultProtocol: 'gib_gmp3_okc',
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Beko400-TSM',
    driverVersion: '4.2.0',
    notes: 'Android yeni nesil yazar kasa POS; LAN IP eşleştirme ve tek tuş kasa entegrasyonu.',
  },
  {
    id: 'okc-beko-1000tr',
    category: 'okc_pos',
    brand: 'Beko',
    model: '1000 TR',
    displayName: 'Beko 1000 TR Masaüstü ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'ethernet_tcp', 'rs232_serial', 'usb_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Beko1000-ECR',
    driverVersion: '3.8.2',
    notes: 'Süpermarket ve yoğun kasalar için seri + Ethernet çift yedekli masaüstü ÖKC.',
  },
  {
    id: 'okc-ingenico-move5000f',
    category: 'okc_pos',
    brand: 'Ingenico',
    model: 'Move/5000F',
    displayName: 'Ingenico Move/5000F Yeni Nesil ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'ethernet_tcp', 'usb_serial', 'bluetooth_spp'],
    defaultProtocol: 'gib_gmp3_okc',
    usbVendorIds: ['0b00', '079b'],
    defaultTcpPort: 4100,
    defaultBaudRate: 115200,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    driverPackageName: 'TG-OKC-Ingenico-GMP3',
    driverVersion: '5.0.4',
    notes: 'Türkiye yaygın GMP3 TCP:4100 ve USB-Serial sürücü profili.',
  },
  {
    id: 'okc-ingenico-desk5000',
    category: 'okc_pos',
    brand: 'Ingenico',
    model: 'Desk/5000 / iDE280',
    displayName: 'Ingenico Desk/5000 & iDE280 Masaüstü ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'ethernet_tcp', 'rs232_serial', 'usb_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    usbVendorIds: ['0b00', '079b'],
    defaultTcpPort: 4100,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Ingenico-Desk-GMP3',
    driverVersion: '5.1.0',
    notes: 'LAN TCP:4100 veya RS-232 COM kablosu ile otomatik ödeme ve mali fiş bağlantısı.',
  },
  {
    id: 'okc-hugin-t300',
    category: 'okc_pos',
    brand: 'Hugin',
    model: 'T300 / Tiger T300',
    displayName: 'Hugin T300 / Tiger T300 Yeni Nesil ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'ethernet_tcp', 'rs232_serial', 'usb_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    usbVendorIds: ['0403', '10c4'],
    defaultTcpPort: 4444,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Hugin-FPU-GMP3',
    driverVersion: '2.9.6',
    notes: 'Hugin T300 Ethernet TCP:4444 ve RS-232/USB seri haberleşme sürücüsü.',
  },
  {
    id: 'okc-hugin-ft202',
    category: 'okc_pos',
    brand: 'Hugin',
    model: 'FT-202 / VX675 ECR',
    displayName: 'Hugin FT-202 Mali Onaylı Yazıcı / ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'rs232_serial', 'usb_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    defaultTcpPort: 4444,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Hugin-FT202',
    driverVersion: '2.6.0',
    notes: 'RS-232 veya USB-Serial üzerinden mali fiş yazdırma sürücüsü.',
  },
  {
    id: 'okc-profilo-yk8200',
    category: 'okc_pos',
    brand: 'Profilo',
    model: 'YK-8200 / S900',
    displayName: 'Profilo YK-8200 & S900 Yeni Nesil ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'ethernet_tcp', 'rs232_serial', 'usb_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Profilo-GMP3',
    driverVersion: '3.2.0',
    notes: 'Profilo YK-8200 ve S900 Android ÖKC TCP/Seri otomatik bağlantı profili.',
  },
  {
    id: 'okc-vera-delta',
    category: 'okc_pos',
    brand: 'Vera',
    model: 'Delta / Vera 2020',
    displayName: 'Vera Delta & Vera 2020 ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'ethernet_tcp', 'usb_serial', 'rs232_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    defaultTcpPort: 5001,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Vera-GMP3',
    driverVersion: '2.8.1',
    notes: 'Vera Delta Ethernet TCP:5001 ve USB seri sürücü paketi.',
  },
  {
    id: 'okc-pavo-n86',
    category: 'okc_pos',
    brand: 'Pavo',
    model: 'N86',
    displayName: 'Pavo N86 Android Yeni Nesil ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'gib_earsiv_tsm', 'ethernet_tcp', 'usb_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Pavo-N86',
    driverVersion: '3.1.4',
    notes: 'Pavo N86 Android yazar kasa POS LAN & USB bağlantı sürücüsü.',
  },
  {
    id: 'okc-inpos-m530',
    category: 'okc_pos',
    brand: 'Inpos',
    model: 'M530',
    displayName: 'Inpos M530 Yeni Nesil ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'ethernet_tcp', 'usb_serial', 'rs232_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Inpos-M530',
    driverVersion: '2.5.0',
    notes: 'Inpos M530 seri, USB ve TCP haberleşme profili.',
  },
  {
    id: 'okc-paygo-sp630',
    category: 'okc_pos',
    brand: 'Paygo',
    model: 'SP630 / SP630 Pro',
    displayName: 'Paygo SP630 Yeni Nesil ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'gib_earsiv_tsm', 'ethernet_tcp', 'usb_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Paygo-SP630',
    driverVersion: '2.4.2',
    notes: 'Paygo SP630 TCP & USB GMP3 yazar kasa bağlantısı.',
  },
  {
    id: 'okc-verifone-v240m',
    category: 'okc_pos',
    brand: 'VeriFone',
    model: 'V240m / VX520 / VX680',
    displayName: 'VeriFone V240m / VX520 / VX680 ÖKC & EFT-POS',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'ethernet_tcp', 'usb_serial', 'rs232_serial', 'bluetooth_spp'],
    defaultProtocol: 'gib_gmp3_okc',
    usbVendorIds: ['11ca'],
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-VeriFone-V240',
    driverVersion: '4.3.0',
    notes: 'VeriFone V240m, VX520 ve VX680 EFT-POS / ÖKC terminalleri için tam VIPA & GMP3 köprüsü.',
  },
  {
    id: 'okc-pax-a920pro',
    category: 'okc_pos',
    brand: 'PAX',
    model: 'A920 Pro / S900 / A910',
    displayName: 'PAX A920 Pro / S900 Android ÖKC',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'gib_earsiv_tsm', 'ethernet_tcp', 'usb_serial', 'webbluetooth_gatt'],
    defaultProtocol: 'gib_gmp3_okc',
    usbVendorIds: ['2fb8', '10c4'],
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-PAX-A920Pro',
    driverVersion: '3.7.0',
    notes: 'PAX Android ÖKC ve TSM bulut ödeme terminalleri için çift yönlü LAN / USB / BLE bağlantısı.',
  },
  {
    id: 'okc-olivetti-olipos',
    category: 'okc_pos',
    brand: 'Olivetti',
    model: 'OliPOS / PBT-990',
    displayName: 'Olivetti OliPOS / PBT-990 Yazar Kasa',
    popularInTurkey: true,
    supportedProtocols: ['gib_gmp3_okc', 'rs232_serial', 'ethernet_tcp', 'usb_serial'],
    defaultProtocol: 'gib_gmp3_okc',
    usbVendorIds: ['1b1f'],
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Olivetti-OliPOS',
    driverVersion: '2.9.0',
    notes: 'Olivetti mali onaylı yazar kasa ve PC-POS entegrasyon sürücüsü.',
  },
  {
    id: 'okc-datecs-wp50',
    category: 'okc_pos',
    brand: 'Datecs',
    model: 'WP-50 / FP-700',
    displayName: 'Datecs WP-50 / FP-700 Mali Yazıcı & POS',
    popularInTurkey: false,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'ethernet_tcp', 'bluetooth_spp'],
    defaultProtocol: 'usb_serial',
    defaultTcpPort: 4999,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Datecs-FP',
    driverVersion: '3.0.1',
    notes: 'Datecs mali protokol (STX/LEN/CMD) uyumlu RS-232, USB ve TCP sürücüsü.',
  },
  {
    id: 'okc-sharp-casio-vr200',
    category: 'okc_pos',
    brand: 'Sharp / Casio',
    model: 'UP-X300 / V-R200 / V-R7000',
    displayName: 'Sharp UP-X300 & Casio V-R200 POS Terminali',
    popularInTurkey: false,
    supportedProtocols: ['ethernet_tcp', 'rs232_serial', 'opos_upos_javapos'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 9100,
    defaultBaudRate: 38400,
    driverPackageName: 'TG-POS-SharpCasio-UPOS',
    driverVersion: '2.2.4',
    notes: 'Sharp ve Casio perakende & restoran POS terminalleri için TCP ve OPOS sürücüsü.',
  },
  {
    id: 'okc-custom-k3',
    category: 'okc_pos',
    brand: 'Custom',
    model: 'K3 / BigPlus ECR',
    displayName: 'Custom K3 / BigPlus Mali Yazıcı & POS',
    popularInTurkey: false,
    supportedProtocols: ['ethernet_tcp', 'usb_serial', 'rs232_serial', 'esc_pos'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['0dd4'],
    defaultTcpPort: 9100,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-POS-Custom-K3',
    driverVersion: '3.3.0',
    notes: 'Custom Engineering K3 / BigPlus yüksek hızlı mali ve ESC/POS sürücüsü.',
  },
  {
    id: 'okc-micrelec-helios',
    category: 'okc_pos',
    brand: 'Micrelec',
    model: 'Helios / MikroPOS',
    displayName: 'Micrelec Helios / MikroPOS Mali Terminali',
    popularInTurkey: false,
    supportedProtocols: ['gib_gmp3_okc', 'ethernet_tcp', 'rs232_serial', 'usb_serial'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 5000,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-OKC-Micrelec-Helios',
    driverVersion: '2.1.0',
    notes: 'Micrelec Helios yazar kasa Ethernet ve seri protokol sürücüsü.',
  },
  {
    id: 'okc-sunmi-t2s',
    category: 'okc_pos',
    brand: 'Sunmi',
    model: 'T2s / V2 Pro / D2s',
    displayName: 'Sunmi T2s / V2 Pro POS Terminali',
    popularInTurkey: true,
    supportedProtocols: ['ethernet_tcp', 'usb_serial', 'bluetooth_spp', 'esc_pos', 'webbluetooth_gatt'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['2d95'],
    defaultTcpPort: 9100,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-POS-Sunmi-Unified',
    driverVersion: '2.1.0',
    notes: 'Sunmi dahili 58/80mm yazıcı ve ikincil müşteri ekranı uyumlu POS sürücüsü.',
  },
  {
    id: 'okc-imin-d4',
    category: 'okc_pos',
    brand: 'iMin / Telpo / Urovo',
    model: 'iMin D4 / Telpo TPS680 / Urovo i9000S',
    displayName: 'iMin D4 • Telpo TPS680 • Urovo i9000S Android POS',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'webbluetooth_gatt', 'gib_earsiv_tsm'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['0525', '1a86'],
    defaultTcpPort: 9100,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-POS-iMinTelpoUrovo',
    driverVersion: '2.8.0',
    notes: 'iMin, Telpo ve Urovo masaüstü/mobil Android POS ailesi için birleşik yazıcı ve çekmece sürücüsü.',
  },
  {
    id: 'okc-ncr-toshiba-fujitsu',
    category: 'okc_pos',
    brand: 'NCR / Diebold / Toshiba / Fujitsu',
    model: 'RealPOS XR7 / BEETLE / TCx 800 / TeamPOS',
    displayName: 'NCR • Diebold Nixdorf • Toshiba • Fujitsu Kurumsal POS',
    popularInTurkey: true,
    supportedProtocols: ['opos_upos_javapos', 'ethernet_tcp', 'rs232_serial', 'esc_pos'],
    defaultProtocol: 'opos_upos_javapos',
    defaultTcpPort: 9100,
    defaultBaudRate: 38400,
    driverPackageName: 'TG-POS-Enterprise-OPOS-UPOS',
    driverVersion: '6.0.0',
    notes: 'Büyük süpermarket ve zincir mağaza kasaları için OPOS / JavaPOS / UPOS tam entegrasyon paketi.',
  },

  // =========================================================================
  // 2. TERAZİLER (RS-232 / USB-SERİ / ETHERNET LAN / BLE) (15 MODEL)
  // =========================================================================
  {
    id: 'scale-cas-er-plus',
    category: 'scale',
    brand: 'CAS',
    model: 'ER Plus / PR-II / PD-II',
    displayName: 'CAS ER Plus / PR-II / PD-II Market Terazisi',
    popularInTurkey: true,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'ethernet_tcp'],
    defaultProtocol: 'rs232_serial',
    usbVendorIds: ['0403', '1a86', '10c4', '067b'],
    defaultBaudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    scaleProtocol: 'CAS',
    scalePollCommand: 'W\r\n',
    driverPackageName: 'TG-Scale-CAS-Serial',
    driverVersion: '2.2.0',
    notes: 'Standart CAS çerçevesi (ST,GS,+001.450kg). 9600 bps 8N1.',
  },
  {
    id: 'scale-cas-cl5000',
    category: 'scale',
    brand: 'CAS',
    model: 'CL5000 / CL3000 LAN',
    displayName: 'CAS CL5000 / CL3000 Barkodlu & Ethernet Terazi',
    popularInTurkey: true,
    supportedProtocols: ['ethernet_tcp', 'rs232_serial'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 4001,
    defaultBaudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    scaleProtocol: 'CAS',
    driverPackageName: 'TG-Scale-CAS-CL-LAN',
    driverVersion: '2.4.0',
    notes: 'TCP port 4001/20304 üzerinden ağ ağırlık sorgulama ve PLU terazi barkodu (27/28/29 öneki) uyumu.',
  },
  {
    id: 'scale-tem-ege',
    category: 'scale',
    brand: 'TEM',
    model: 'EGE / ATA / T-EK',
    displayName: 'TEM EGE / ATA / T-EK Serisi Terazi',
    popularInTurkey: true,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'ethernet_tcp'],
    defaultProtocol: 'rs232_serial',
    usbVendorIds: ['0403', '1a86', '10c4'],
    defaultBaudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    scaleProtocol: 'TEM',
    driverPackageName: 'TG-Scale-TEM-Universal',
    driverVersion: '2.0.5',
    notes: 'Yerli TEM teraziler için WN001.450kg çerçeve ayrıştırıcısı.',
  },
  {
    id: 'scale-dikomsan-js',
    category: 'scale',
    brand: 'Dikomsan',
    model: 'JS / HT / JGS',
    displayName: 'Dikomsan JS / HT / JGS Terazi',
    popularInTurkey: true,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'ethernet_tcp'],
    defaultProtocol: 'rs232_serial',
    usbVendorIds: ['0403', '1a86', '067b'],
    defaultBaudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    scaleProtocol: 'DIKOMSAN',
    driverPackageName: 'TG-Scale-Dikomsan',
    driverVersion: '1.9.2',
    notes: 'Dikomsan sürekli akış / tuş tetikli RS-232 ve USB-COM sürücüsü.',
  },
  {
    id: 'scale-desis-h2c',
    category: 'scale',
    brand: 'Desis',
    model: 'H2C / S3 / B5',
    displayName: 'Desis H2C / S3 / B5 Terazi',
    popularInTurkey: true,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'ethernet_tcp'],
    defaultProtocol: 'rs232_serial',
    usbVendorIds: ['0403', '1a86', '10c4'],
    defaultBaudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    scaleProtocol: 'DESIS',
    driverPackageName: 'TG-Scale-Desis',
    driverVersion: '1.8.0',
    notes: 'Desis ticari teraziler için 9600 8N1 protokol sürücüsü.',
  },
  {
    id: 'scale-mettler-8217',
    category: 'scale',
    brand: 'Mettler Toledo',
    model: '8217 / Ariva / bPlus',
    displayName: 'Mettler Toledo 8217 / Ariva / bPlus Kasa Terazisi',
    popularInTurkey: true,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'ethernet_tcp', 'opos_upos_javapos'],
    defaultProtocol: 'rs232_serial',
    defaultTcpPort: 4001,
    defaultBaudRate: 9600,
    dataBits: 7,
    stopBits: 1,
    parity: 'even',
    scaleProtocol: 'METTLER_TOLEDO',
    scalePollCommand: 'W\r\n',
    driverPackageName: 'TG-Scale-Mettler-MT-SICS',
    driverVersion: '3.1.0',
    notes: 'MT-SICS / 8217 kasa terazileri (7E1 veya 8N1) için otomatik stabil tartım algılama.',
  },
  {
    id: 'scale-avery-xm',
    category: 'scale',
    brand: 'Avery Berkel',
    model: 'XM / XT / M200',
    displayName: 'Avery Berkel XM / XT / M200 Terazisi',
    popularInTurkey: false,
    supportedProtocols: ['ethernet_tcp', 'rs232_serial', 'opos_upos_javapos'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 4001,
    defaultBaudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    scaleProtocol: 'AVERY_BERKEL',
    driverPackageName: 'TG-Scale-AveryBerkel',
    driverVersion: '2.1.0',
    notes: 'Avery Berkel mağaza terazileri için LAN ve seri bağlantı profili.',
  },
  {
    id: 'scale-bizerba-sc',
    category: 'scale',
    brand: 'Bizerba',
    model: 'SC-H / XC / K-Class',
    displayName: 'Bizerba SC-H / XC Şarküteri & Kasa Terazisi',
    popularInTurkey: true,
    supportedProtocols: ['ethernet_tcp', 'rs232_serial', 'opos_upos_javapos'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 4001,
    defaultBaudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    scaleProtocol: 'CUSTOM',
    driverPackageName: 'TG-Scale-Bizerba-Dialog',
    driverVersion: '2.6.0',
    notes: 'Bizerba TCP/IP ve RS-232 tartım + barkod etiket uyumlu profil.',
  },
  {
    id: 'scale-digi-sm100',
    category: 'scale',
    brand: 'Digi',
    model: 'SM-100 / SM-5300',
    displayName: 'Digi SM-100 / SM-5300 Barkodlu Terazi',
    popularInTurkey: true,
    supportedProtocols: ['ethernet_tcp', 'rs232_serial'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 4001,
    defaultBaudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    scaleProtocol: 'CAS',
    driverPackageName: 'TG-Scale-Digi-SM',
    driverVersion: '2.3.1',
    notes: 'Digi SM serisi terazi TCP/RS-232 ve EAN-13 tartılı barkod okuyucu eşleşmesi.',
  },
  {
    id: 'scale-ishida-uni',
    category: 'scale',
    brand: 'Ishida',
    model: 'Uni-3 / Uni-7 / Astra',
    displayName: 'Ishida Uni-3 / Uni-7 Barkodlu Süpermarket Terazisi',
    popularInTurkey: true,
    supportedProtocols: ['ethernet_tcp', 'rs232_serial', 'opos_upos_javapos'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 4001,
    defaultBaudRate: 9600,
    scaleProtocol: 'CAS',
    driverPackageName: 'TG-Scale-Ishida-Uni',
    driverVersion: '2.5.0',
    notes: 'Ishida Ethernet TCP ve seri PLU/tartım entegrasyon profili.',
  },
  {
    id: 'scale-dibal-d900',
    category: 'scale',
    brand: 'Dibal',
    model: 'D-900 / G-310 / Mistral',
    displayName: 'Dibal D-900 / G-310 Barkodlu Terazi',
    popularInTurkey: true,
    supportedProtocols: ['ethernet_tcp', 'rs232_serial'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 4001,
    defaultBaudRate: 9600,
    scaleProtocol: 'METTLER_TOLEDO',
    driverPackageName: 'TG-Scale-Dibal-D900',
    driverVersion: '2.2.0',
    notes: 'Dibal D-900/G-310 protokolü ve tartılı barkod çözünürlüğü.',
  },
  {
    id: 'scale-baykon-bx1',
    category: 'scale',
    brand: 'Baykon',
    model: 'BX1 / BX30 / BXR',
    displayName: 'Baykon BX1 / BX30 Endüstriyel & Depo Terazisi',
    popularInTurkey: true,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'ethernet_tcp'],
    defaultProtocol: 'rs232_serial',
    usbVendorIds: ['0403', '10c4'],
    defaultTcpPort: 4001,
    defaultBaudRate: 9600,
    scaleProtocol: 'CAS',
    driverPackageName: 'TG-Scale-Baykon-BX',
    driverVersion: '2.0.1',
    notes: 'Yerli endüstriyel Baykon baskül ve terazi indikatörleri için RS-232/TCP sürücüsü.',
  },
  {
    id: 'scale-sartorius-entris',
    category: 'scale',
    brand: 'Sartorius',
    model: 'Entris II / Midrics',
    displayName: 'Sartorius Entris II / Midrics Hassas Terazi',
    popularInTurkey: false,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'ethernet_tcp'],
    defaultProtocol: 'usb_serial',
    defaultBaudRate: 9600,
    dataBits: 7,
    stopBits: 1,
    parity: 'odd',
    scaleProtocol: 'CUSTOM',
    driverPackageName: 'TG-Scale-Sartorius-SBI',
    driverVersion: '1.9.0',
    notes: 'Kuyumcu, eczane ve aktariye için 0.001g hassas Sartorius SBI/xBPI sürücüsü.',
  },
  {
    id: 'scale-ohaus-defender',
    category: 'scale',
    brand: 'Ohaus',
    model: 'Defender 3000 / 5000 / Ranger',
    displayName: 'Ohaus Defender / Ranger Ticari & Endüstriyel Terazi',
    popularInTurkey: false,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'ethernet_tcp'],
    defaultProtocol: 'rs232_serial',
    defaultBaudRate: 9600,
    scaleProtocol: 'CAS',
    scalePollCommand: 'P\r\n',
    driverPackageName: 'TG-Scale-Ohaus-T31P',
    driverVersion: '2.1.0',
    notes: 'Ohaus Defender serisi sürekli veya anlık P komutu ile tartım sürücüsü.',
  },
  {
    id: 'scale-kern-ifs',
    category: 'scale',
    brand: 'Kern',
    model: 'EOE / IFS / PCB',
    displayName: 'Kern EOE / IFS Hassas & Sayıcı Terazi',
    popularInTurkey: false,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'webbluetooth_gatt'],
    defaultProtocol: 'rs232_serial',
    defaultBaudRate: 9600,
    scaleProtocol: 'CUSTOM',
    scalePollCommand: 'w\r\n',
    driverPackageName: 'TG-Scale-Kern-KCP',
    driverVersion: '1.7.0',
    notes: 'Kern KCP protokolü ile hassas gram ve adet sayımı desteği.',
  },

  // =========================================================================
  // 3. TERMAL FİŞ & BARKOD ETİKET YAZICILARI (18 MODEL)
  // =========================================================================
  {
    id: 'printer-epson-tmt20iii',
    category: 'printer',
    brand: 'Epson',
    model: 'TM-T20III / TM-T88VI / TM-M30',
    displayName: 'Epson TM-T20III / TM-T88VI ESC/POS Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'webusb_hid', 'rs232_serial', 'opos_upos_javapos', 'browser_print'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['04b8'],
    defaultTcpPort: 9100,
    defaultBaudRate: 38400,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-Epson-TM-ESCPOS',
    driverVersion: '4.5.0',
    notes: 'CP857 Türkçe karakter tablosu, otomatik kesici (GS V) ve RJ11 para çekmecesi desteği.',
  },
  {
    id: 'printer-star-tsp100',
    category: 'printer',
    brand: 'Star Micronics',
    model: 'TSP100III / TSP143III',
    displayName: 'Star TSP100III / TSP143 Termal Fiş Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'webusb_hid', 'usb_serial', 'opos_upos_javapos', 'browser_print'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['0519'],
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-StarPRNT-ESCPOS',
    driverVersion: '3.9.0',
    notes: 'Star TSP100 LAN/USB hızlı fiş baskısı ve çekmece darbesi.',
  },
  {
    id: 'printer-bixolon-srp330',
    category: 'printer',
    brand: 'Bixolon',
    model: 'SRP-330II / SRP-350plusIII',
    displayName: 'Bixolon SRP-330II / 350plusIII Termal Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'rs232_serial', 'webusb_hid', 'webbluetooth_gatt'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['1504', '04e8'],
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-Bixolon-SRP',
    driverVersion: '3.6.2',
    notes: 'Bixolon termal fiş yazıcıları için LAN:9100, USB ve RS-232 sürücüsü.',
  },
  {
    id: 'printer-xprinter-q200',
    category: 'printer',
    brand: 'Xprinter',
    model: 'XP-Q200 / XP-80C / XP-58IIH',
    displayName: 'Xprinter XP-Q200 / XP-80C / XP-58IIH',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'webusb_hid', 'bluetooth_spp', 'webbluetooth_gatt', 'browser_print'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['0483', '1a86', '04b8'],
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-Xprinter-ESCPOS',
    driverVersion: '3.2.4',
    notes: 'Piyasadaki en yaygın 58mm/80mm Xprinter modelleri için evrensel ESC/POS sürücüsü.',
  },
  {
    id: 'printer-hprt-tp805',
    category: 'printer',
    brand: 'HPRT',
    model: 'TP805 / TP808',
    displayName: 'HPRT TP805 / TP808 Yüksek Hızlı Fiş Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'webusb_hid'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['20d1'],
    defaultTcpPort: 9100,
    defaultBaudRate: 115200,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-HPRT-TP',
    driverVersion: '2.7.0',
    notes: 'HPRT USB/LAN termal yazıcılar ve RJ11 kasa çekmecesi uyumu.',
  },
  {
    id: 'printer-posiflex-pp6900',
    category: 'printer',
    brand: 'Posiflex',
    model: 'PP-6900 / Aura-6900',
    displayName: 'Posiflex PP-6900 / Aura Termal Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'rs232_serial', 'opos_upos_javapos'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['0d3a'],
    defaultTcpPort: 9100,
    defaultBaudRate: 19200,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-Posiflex-PP',
    driverVersion: '2.9.0',
    notes: 'Posiflex endüstriyel POS terminalleri için seri/USB/LAN yazıcı sürücüsü.',
  },
  {
    id: 'printer-snbc-btp',
    category: 'printer',
    brand: 'SNBC',
    model: 'BTP-S80 / BTP-R880NP',
    displayName: 'SNBC BTP-S80 / R880NP Termal Fiş Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'rs232_serial'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['154f'],
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-SNBC-BTP',
    driverVersion: '2.3.0',
    notes: 'SNBC seri ve ağ tabanlı termal yazıcılar için hazır profil.',
  },
  {
    id: 'printer-sewoo-slk',
    category: 'printer',
    brand: 'Sewoo / Lukhan',
    model: 'SLK-TS400 / LK-T21',
    displayName: 'Sewoo SLK-TS400 / LK-T21 Fiş Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'rs232_serial'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-Sewoo-SLK',
    driverVersion: '2.1.5',
    notes: 'Sewoo / Lukhan termal yazıcılar için Ethernet 9100 ve COM sürücüsü.',
  },
  {
    id: 'printer-citizen-cts310',
    category: 'printer',
    brand: 'Citizen',
    model: 'CT-S310II / CT-S801 / CL-S521',
    displayName: 'Citizen CT-S310II / CT-S801 Termal & Etiket Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'zpl_tspl_cpcl', 'ethernet_tcp', 'usb_serial', 'rs232_serial'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['0fe6', '1d90'],
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-Citizen-CTS',
    driverVersion: '3.4.0',
    notes: 'Citizen yüksek dayanımlı fiş ve barkod yazıcıları için ESC/POS ve ZPL emülasyon sürücüsü.',
  },
  {
    id: 'printer-rongta-rp326',
    category: 'printer',
    brand: 'Rongta',
    model: 'RP326 / RPP300 / RP80',
    displayName: 'Rongta RP326 / RPP300 Masaüstü & Mobil Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'bluetooth_spp', 'webbluetooth_gatt'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['0fe6', '0483'],
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-Rongta-RP',
    driverVersion: '2.6.0',
    notes: 'Rongta 80mm masaüstü ve Bluetooth mobil yazıcılar için hazır profil.',
  },
  {
    id: 'printer-sam4s-giant100',
    category: 'printer',
    brand: 'Sam4s',
    model: 'GIANT-100 / ELLIX 40',
    displayName: 'Sam4s GIANT-100 / ELLIX 40 Termal Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'rs232_serial', 'opos_upos_javapos'],
    defaultProtocol: 'ethernet_tcp',
    usbVendorIds: ['04e8', '1504'],
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-Sam4s-Giant',
    driverVersion: '3.1.0',
    notes: 'Kompakt kasa önü Sam4s GIANT-100 için Ethernet/USB/Seri çoklu arayüz sürücüsü.',
  },
  {
    id: 'printer-bematech-mp4200',
    category: 'printer',
    brand: 'Bematech',
    model: 'MP-4200 TH / LR2000',
    displayName: 'Bematech MP-4200 TH / LR2000 POS Yazıcı',
    popularInTurkey: false,
    supportedProtocols: ['esc_pos', 'ethernet_tcp', 'usb_serial', 'rs232_serial'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 9100,
    defaultBaudRate: 115200,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 80,
    driverPackageName: 'TG-Print-Bematech-MP4200',
    driverVersion: '2.4.0',
    notes: 'Bematech hızlı termal kesicili fiş yazıcı profili.',
  },
  {
    id: 'printer-zebra-zd220',
    category: 'printer',
    brand: 'Zebra',
    model: 'ZD220 / GK420d',
    displayName: 'Zebra ZD220 / GK420d Barkod Etiket Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['zpl_tspl_cpcl', 'ethernet_tcp', 'usb_serial', 'webusb_hid', 'ipp_snmp_print', 'browser_print'],
    defaultProtocol: 'zpl_tspl_cpcl',
    usbVendorIds: ['0a5f'],
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 58,
    driverPackageName: 'TG-Label-Zebra-ZPL2',
    driverVersion: '4.0.1',
    notes: 'Raf etiketi ve ürün barkodu için ZPL II doğrudan yazdırma sürücüsü.',
  },
  {
    id: 'printer-tsc-te200',
    category: 'printer',
    brand: 'TSC',
    model: 'TE200 / TTP-244 Pro',
    displayName: 'TSC TE200 / TTP-244 Pro Barkod Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['zpl_tspl_cpcl', 'ethernet_tcp', 'usb_serial', 'webusb_hid'],
    defaultProtocol: 'zpl_tspl_cpcl',
    usbVendorIds: ['1203'],
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'usb_serial',
    paperWidth: 58,
    driverPackageName: 'TG-Label-TSC-TSPL',
    driverVersion: '3.1.2',
    notes: 'TSC TSPL/TSPL2 etiket yazıcıları için raf & ürün barkod sürücüsü.',
  },
  {
    id: 'printer-godex-g500',
    category: 'printer',
    brand: 'Godex',
    model: 'G500 / EZ1100 Plus',
    displayName: 'Godex G500 / EZ1100 Plus Barkod Etiket Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['zpl_tspl_cpcl', 'ethernet_tcp', 'usb_serial', 'rs232_serial'],
    defaultProtocol: 'zpl_tspl_cpcl',
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 58,
    driverPackageName: 'TG-Label-Godex-EZPL',
    driverVersion: '2.8.0',
    notes: 'Godex EZPL ve GEPL emülasyonlu tekstil/kuyum/market etiket yazıcı profili.',
  },
  {
    id: 'printer-argox-os214',
    category: 'printer',
    brand: 'Argox',
    model: 'OS-214 Plus / CP-2140',
    displayName: 'Argox OS-214 Plus / CP-2140 Barkod Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['zpl_tspl_cpcl', 'usb_serial', 'rs232_serial', 'ethernet_tcp'],
    defaultProtocol: 'zpl_tspl_cpcl',
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'usb_serial',
    paperWidth: 58,
    driverPackageName: 'TG-Label-Argox-PPLA',
    driverVersion: '2.5.1',
    notes: 'Argox PPLA/PPLB/ZPL uyumlu raf ve ürün etiketi sürücüsü.',
  },
  {
    id: 'printer-brother-ql800',
    category: 'printer',
    brand: 'Brother',
    model: 'QL-800 / TD-2120N / PJ-863',
    displayName: 'Brother QL-800 / TD-2120N Etiket & Mobil Yazıcı',
    popularInTurkey: true,
    supportedProtocols: ['ipp_snmp_print', 'esc_pos', 'usb_serial', 'webbluetooth_gatt', 'browser_print'],
    defaultProtocol: 'ipp_snmp_print',
    usbVendorIds: ['04f9'],
    defaultTcpPort: 631,
    defaultBaudRate: 115200,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 58,
    driverPackageName: 'TG-Label-Brother-bPAC',
    driverVersion: '3.2.0',
    notes: 'Brother ağ (IPP 631), USB ve Bluetooth BLE etiket & makbuz yazdırma profili.',
  },
  {
    id: 'printer-datamax-eclass',
    category: 'printer',
    brand: 'Datamax-O\'Neil',
    model: 'E-Class Mark III / Apex 4',
    displayName: 'Datamax-O\'Neil E-Class Mark III Barkod Yazıcı',
    popularInTurkey: false,
    supportedProtocols: ['zpl_tspl_cpcl', 'ethernet_tcp', 'rs232_serial', 'usb_serial'],
    defaultProtocol: 'zpl_tspl_cpcl',
    defaultTcpPort: 9100,
    defaultBaudRate: 9600,
    printerConnectionType: 'ethernet_tcp',
    paperWidth: 58,
    driverPackageName: 'TG-Label-Datamax-DPL',
    driverVersion: '2.2.0',
    notes: 'Endüstriyel depo/lojistik DPL ve ZPL uyumlu etiket yazıcı sürücüsü.',
  },

  // =========================================================================
  // 4. BARKOD, NFC/RFID/MSR, PARA ÇEKMECESİ, VFD & KDS EKRANLARI (11 MODEL)
  // =========================================================================
  {
    id: 'scanner-honeywell-1250g',
    category: 'scanner',
    brand: 'Honeywell',
    model: 'Voyager 1250g / 1470g / Xenon XP',
    displayName: 'Honeywell Voyager 1250g / 1470g / Xenon Okuyucu',
    popularInTurkey: true,
    supportedProtocols: ['keyboard_wedge', 'webusb_hid', 'usb_serial', 'rs232_serial', 'bluetooth_spp'],
    defaultProtocol: 'keyboard_wedge',
    usbVendorIds: ['0c2e'],
    defaultBaudRate: 9600,
    driverPackageName: 'TG-Scan-Honeywell-HID-COM',
    driverVersion: '2.5.0',
    notes: 'HID Klavye Wedge + USB-COM modu ile EAN-13, QR ve Karekod otomatik yakalama.',
  },
  {
    id: 'scanner-zebra-ls2208',
    category: 'scanner',
    brand: 'Zebra / Symbol',
    model: 'LS2208 / DS2208 / DS9308',
    displayName: 'Zebra Symbol LS2208 / DS2208 Barkod Okuyucu',
    popularInTurkey: true,
    supportedProtocols: ['keyboard_wedge', 'webusb_hid', 'usb_serial', 'rs232_serial', 'opos_upos_javapos'],
    defaultProtocol: 'keyboard_wedge',
    usbVendorIds: ['05e0'],
    defaultBaudRate: 9600,
    driverPackageName: 'TG-Scan-Zebra-Symbol-HID',
    driverVersion: '2.8.0',
    notes: 'Dünya standardı masaüstü ve el tipi 1D/2D barkod okuyucu sürücüsü.',
  },
  {
    id: 'scanner-datalogic-qd2430',
    category: 'scanner',
    brand: 'Datalogic',
    model: 'QuickScan QD2430 / Magellan 1500i',
    displayName: 'Datalogic QuickScan QD2430 / Magellan Okuyucu',
    popularInTurkey: true,
    supportedProtocols: ['keyboard_wedge', 'webusb_hid', 'usb_serial', 'rs232_serial', 'opos_upos_javapos'],
    defaultProtocol: 'keyboard_wedge',
    usbVendorIds: ['05f9'],
    defaultBaudRate: 9600,
    driverPackageName: 'TG-Scan-Datalogic-HID',
    driverVersion: '2.4.0',
    notes: 'Süpermarket kasa önü 2D çok yönlü masaüstü ve el okuyucuları için tam destek.',
  },
  {
    id: 'scanner-newland-hr22',
    category: 'scanner',
    brand: 'Newland / Perkon',
    model: 'Newland HR22 / Perkon Spider / Sunlux',
    displayName: 'Newland HR22 / Perkon / Sunlux Barkod Okuyucu',
    popularInTurkey: true,
    supportedProtocols: ['keyboard_wedge', 'webusb_hid', 'usb_serial', 'bluetooth_spp'],
    defaultProtocol: 'keyboard_wedge',
    usbVendorIds: ['1eab'],
    defaultBaudRate: 9600,
    driverPackageName: 'TG-Scan-Newland-Universal',
    driverVersion: '2.2.1',
    notes: 'Perakende mağazalarında yaygın 1D/2D USB ve kablosuz okuyucu profili.',
  },
  {
    id: 'scanner-opticon-opl6845',
    category: 'scanner',
    brand: 'Opticon',
    model: 'OPL-6845 / L-46X / OPN-2006',
    displayName: 'Opticon OPL-6845 / L-46X Lazer & 2D Okuyucu',
    popularInTurkey: true,
    supportedProtocols: ['keyboard_wedge', 'webusb_hid', 'usb_serial', 'webbluetooth_gatt'],
    defaultProtocol: 'keyboard_wedge',
    usbVendorIds: ['080c'],
    defaultBaudRate: 9600,
    driverPackageName: 'TG-Scan-Opticon-HID',
    driverVersion: '2.0.0',
    notes: 'Opticon yüksek hızlı lazer ve kablosuz Bluetooth cep barkod okuyucu profili.',
  },
  {
    id: 'scanner-cipherlab-1500',
    category: 'scanner',
    brand: 'CipherLab',
    model: '1500P / 1560 Bluetooth / RK25',
    displayName: 'CipherLab 1500P / 1560 Kablosuz Okuyucu',
    popularInTurkey: true,
    supportedProtocols: ['keyboard_wedge', 'bluetooth_spp', 'usb_serial'],
    defaultProtocol: 'keyboard_wedge',
    usbVendorIds: ['13ba'],
    defaultBaudRate: 9600,
    driverPackageName: 'TG-Scan-CipherLab-HID',
    driverVersion: '2.1.0',
    notes: 'Depo sayım ve kasa önü kablosuz CipherLab barkod okuyucu desteği.',
  },
  {
    id: 'scanner-cognex-dataman',
    category: 'scanner',
    brand: 'Cognex',
    model: 'DataMan 8050 / 8700',
    displayName: 'Cognex DataMan 8050 Endüstriyel Okuyucu',
    popularInTurkey: false,
    supportedProtocols: ['ethernet_tcp', 'usb_serial', 'rs232_serial', 'keyboard_wedge'],
    defaultProtocol: 'ethernet_tcp',
    defaultTcpPort: 23,
    defaultBaudRate: 115200,
    driverPackageName: 'TG-Scan-Cognex-DM',
    driverVersion: '3.0.0',
    notes: 'Endüstriyel yedek parça ve yüksek yoğunluklu DataMatrix barkod okuma.',
  },
  {
    id: 'rfid-acs-acr122u',
    category: 'rfid_msr',
    brand: 'ACS',
    model: 'ACR122U NFC / ISO 14443',
    displayName: 'ACS ACR122U NFC / RFID Sadakat & Personel Kart Okuyucu',
    popularInTurkey: true,
    supportedProtocols: ['nfc_rfid_msr', 'webusb_hid', 'keyboard_wedge'],
    defaultProtocol: 'nfc_rfid_msr',
    usbVendorIds: ['072f'],
    driverPackageName: 'TG-NFC-ACS-ACR122U-CCID',
    driverVersion: '2.4.0',
    notes: 'Mifare, NTAG ve temassız müşteri/kasiyer kart girişi için PC/SC ve HID sürücüsü.',
  },
  {
    id: 'msr-magnetic-reader',
    category: 'rfid_msr',
    brand: 'Evrensel MSR',
    model: '3-Track USB HID / OPOS Kart Okuyucu',
    displayName: 'MSR 1-2-3 Track Manyetik Personel & Sadakat Okuyucu',
    popularInTurkey: true,
    supportedProtocols: ['nfc_rfid_msr', 'keyboard_wedge', 'webusb_hid', 'opos_upos_javapos'],
    defaultProtocol: 'keyboard_wedge',
    usbVendorIds: ['040b', '13ba'],
    driverPackageName: 'TG-MSR-HID-Unified',
    driverVersion: '1.5.0',
    notes: 'Yalnızca sadakat ve kasiyer girişi içindir (ham banka kartı verisi PCI-DSS gereği reddedilir).',
  },
  {
    id: 'drawer-rj11-standard',
    category: 'drawer',
    brand: 'Evrensel RJ11',
    model: '12V / 24V Kasa Para Çekmecesi',
    displayName: 'RJ11 12V/24V Otomatik Para Çekmecesi (ESC/POS)',
    popularInTurkey: true,
    supportedProtocols: ['esc_pos', 'opos_upos_javapos'],
    defaultProtocol: 'esc_pos',
    driverPackageName: 'TG-Drawer-RJ11-KickPulse',
    driverVersion: '1.4.0',
    notes: 'Termal yazıcının DK/RJ11 portuna bağlanır; ESC p 0 25 250 darbesi ile otomatik açılır.',
  },
  {
    id: 'vfd-posiflex-pd2600',
    category: 'vfd',
    brand: 'Posiflex / Partner',
    model: 'PD-2600 / CD-7220 2x20 VFD',
    displayName: 'Posiflex / Partner 2x20 Müşteri Ekranı (VFD)',
    popularInTurkey: true,
    supportedProtocols: ['rs232_serial', 'usb_serial', 'opos_upos_javapos'],
    defaultProtocol: 'rs232_serial',
    usbVendorIds: ['0d3a', '067b', '0403'],
    defaultBaudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none',
    driverPackageName: 'TG-VFD-CD5220-2x20',
    driverVersion: '1.6.0',
    notes: 'Kasa önü 2 satır 20 karakter VFD müşteri ekranı (CD5220 / Epson D101 komut seti).',
  },
  {
    id: 'kds-kitchen-display',
    category: 'kds',
    brand: 'TG KDS / Evrensel',
    model: 'Mutfak & Barista Sipariş Ekranı (LAN/TCP)',
    displayName: 'TG KDS Mutfak & Barista Dokunmatik Sipariş Ekranı',
    popularInTurkey: true,
    supportedProtocols: ['kds_display', 'ethernet_tcp'],
    defaultProtocol: 'kds_display',
    defaultTcpPort: 8080,
    driverPackageName: 'TG-KDS-Display-Bridge',
    driverVersion: '2.0.0',
    notes: 'Kafe, restoran ve pastanelerde satış tamamlandığında sipariş fişini anında mutfak ekranına düşürür.',
  },
];

export interface HardwareDescriptorInput {
  usbVendorId?: string | number | null;
  usbProductId?: string | number | null;
  manufacturer?: string | null;
  productName?: string | null;
  portPath?: string | null;
  tcpPort?: number | null;
}

export function normalizeHexId(val?: string | number | null): string | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'number') {
    return val.toString(16).toLowerCase().padStart(4, '0');
  }
  const clean = String(val).trim().toLowerCase().replace(/^0x/, '');
  if (!clean) return undefined;
  if (/^\d+$/.test(clean) && clean.length > 4) {
    return Number(clean).toString(16).toLowerCase().padStart(4, '0');
  }
  return clean.padStart(4, '0');
}

export function lookupUsbVendor(usbVendorId?: string | number | null): UsbVendorDescriptor | undefined {
  const hex = normalizeHexId(usbVendorId);
  if (!hex) return undefined;
  return USB_VENDOR_MAP.find((v) => v.vid === hex);
}

export function matchHardwareByDescriptors(input: HardwareDescriptorInput): {
  vendorDescriptor?: UsbVendorDescriptor;
  matchedModels: MarketHardwareModel[];
  confidence: number;
  reason: string;
} {
  const vidHex = normalizeHexId(input.usbVendorId);
  const vendorDescriptor = lookupUsbVendor(vidHex);
  const text = `${input.manufacturer || ''} ${input.productName || ''} ${input.portPath || ''}`.toLowerCase();

  const scored = MARKET_HARDWARE_CATALOG.map((model) => {
    let score = 0;
    const brandLower = model.brand.toLowerCase();
    const modelTokens = model.model.toLowerCase().split(/[\s/]+/).filter((t) => t.length >= 2);

    if (vidHex && model.usbVendorIds?.includes(vidHex)) {
      score += 55;
    }
    if (text.includes(brandLower) || brandLower.split('/').some((b) => text.includes(b.trim()))) {
      score += 40;
    }
    for (const token of modelTokens) {
      if (text.includes(token)) {
        score += 30;
      }
    }
    if (input.tcpPort && model.defaultTcpPort === input.tcpPort) {
      score += 35;
    }
    if (input.portPath?.includes('/dev/usb/lp') && model.category === 'printer') {
      score += 20;
    }
    return { model, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const matchedModels = scored.slice(0, 6).map((s) => s.model);
  const topScore = scored[0]?.score || 0;

  let reason = 'Genel seri / USB portu tespit edildi';
  if (scored[0]) {
    reason = `${scored[0].model.brand} ${scored[0].model.model} ile eşleşti`;
  } else if (vendorDescriptor) {
    reason = `${vendorDescriptor.vendorName} (${vendorDescriptor.chipsetOrBrand}) yongası algılandı`;
  } else if (input.tcpPort) {
    reason = `TCP Port ${input.tcpPort} donanım servisi açık`;
  }

  return {
    vendorDescriptor,
    matchedModels,
    confidence: Math.min(100, topScore),
    reason,
  };
}

export function buildDriverConfigForModel(
  model: MarketHardwareModel,
  overrides?: {
    portOrAddress?: string;
    tcpPort?: number;
    baudRate?: number;
    protocol?: HardwareProtocolId;
  }
): {
  category: HardwareCategory;
  configKey: 'scale' | 'printer' | 'okc' | 'scanner' | 'drawer' | 'vfd';
  configPatch: Record<string, unknown>;
} {
  const chosenProto = overrides?.protocol || model.defaultProtocol;
  const tcpPort = overrides?.tcpPort || model.defaultTcpPort;
  const baudRate = overrides?.baudRate || model.defaultBaudRate || 9600;
  const addr = overrides?.portOrAddress || (tcpPort ? '192.168.1.100' : 'COM1');

  if (model.category === 'scale') {
    const mode: ScaleMode =
      chosenProto === 'ethernet_tcp'
        ? 'ethernet'
        : chosenProto === 'usb_serial'
        ? 'usb_serial'
        : 'real_serial';
    return {
      category: 'scale',
      configKey: 'scale',
      configPatch: {
        mode,
        protocol: model.scaleProtocol || 'CAS',
        port: addr.startsWith('192.') || addr.startsWith('10.') || addr.startsWith('127.') ? 'COM1' : addr,
        ipAddress: addr.includes('.') ? addr : '192.168.1.50',
        tcpPort: tcpPort || 4001,
        baudRate,
        dataBits: model.dataBits || 8,
        stopBits: model.stopBits || 1,
        parity: model.parity || 'none',
        flowControl: model.flowControl || 'none',
        pollCommand: model.scalePollCommand || '',
        unit: 'kg',
        installedDriver: `${model.driverPackageName} v${model.driverVersion}`,
        installedModel: model.displayName,
      },
    };
  }

  if (model.category === 'printer') {
    const conn: PrinterConnectionType =
      chosenProto === 'ethernet_tcp' || chosenProto === 'zpl_tspl_cpcl' || chosenProto === 'ipp_snmp_print'
        ? model.printerConnectionType || 'ethernet_tcp'
        : chosenProto === 'usb_serial' || chosenProto === 'webusb_hid'
        ? 'usb_serial'
        : chosenProto === 'rs232_serial'
        ? 'rs232_serial'
        : 'browser_print';
    return {
      category: 'printer',
      configKey: 'printer',
      configPatch: {
        connectionType: conn,
        ipAddress: addr.includes('.') ? addr : '192.168.1.100',
        tcpPort: tcpPort || 9100,
        serialPort: addr.includes('.') ? 'COM3' : addr,
        baudRate,
        paperWidth: model.paperWidth || 80,
        usbDeviceName: model.displayName,
        installedDriver: `${model.driverPackageName} v${model.driverVersion}`,
      },
    };
  }

  if (model.category === 'okc_pos') {
    return {
      category: 'okc_pos',
      configKey: 'okc',
      configPatch: {
        enabled: true,
        modelId: model.id,
        brand: model.brand,
        model: model.model,
        protocol: chosenProto,
        connectionType:
          chosenProto === 'usb_serial'
            ? 'usb_serial'
            : chosenProto === 'rs232_serial'
            ? 'rs232_serial'
            : chosenProto === 'bluetooth_spp'
            ? 'bluetooth_spp'
            : 'ethernet_tcp',
        ipAddress: addr.includes('.') ? addr : '192.168.1.150',
        tcpPort: tcpPort || 5000,
        serialPort: addr.includes('.') ? 'COM4' : addr,
        baudRate,
        autoSendAmountOnSale: true,
        installedDriver: `${model.driverPackageName} v${model.driverVersion}`,
      },
    };
  }

  if (model.category === 'scanner' || model.category === 'rfid_msr') {
    return {
      category: model.category,
      configKey: 'scanner',
      configPatch: {
        enabled: true,
        modelId: model.id,
        brand: model.brand,
        model: model.model,
        protocol: chosenProto,
        serialPort: addr.includes('.') ? 'COM5' : addr,
        baudRate,
        keyboardWedgeAutoEnter: true,
        installedDriver: `${model.driverPackageName} v${model.driverVersion}`,
      },
    };
  }

  if (model.category === 'drawer') {
    return {
      category: 'drawer',
      configKey: 'drawer',
      configPatch: {
        enabled: true,
        triggerMode: 'esc_pos_rj11',
        kickPulseHex: '1B 70 00 19 FA',
        openOnCashSale: true,
        installedDriver: `${model.driverPackageName} v${model.driverVersion}`,
      },
    };
  }

  return {
    category: model.category,
    configKey: 'vfd',
    configPatch: {
      enabled: true,
      modelId: model.id,
      protocol: chosenProto,
      ipAddress: addr.includes('.') ? addr : '192.168.1.160',
      tcpPort: tcpPort || 8080,
      serialPort: addr.includes('.') ? 'COM6' : addr,
      baudRate,
      columns: 20,
      rows: 2,
      installedDriver: `${model.driverPackageName} v${model.driverVersion}`,
    },
  };
}
