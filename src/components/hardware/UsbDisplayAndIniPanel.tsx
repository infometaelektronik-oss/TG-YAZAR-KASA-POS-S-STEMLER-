import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCode2,
  Monitor,
  RefreshCw,
  RotateCcw,
  Save,
  Upload,
  Usb,
} from 'lucide-react';
import { MARKET_HARDWARE_CATALOG, type MarketHardwareModel } from '../../shared/hardwareCatalog';
import {
  cloneDefaultCustomerDisplaySettings,
  loadCustomerDisplaySettings,
  parseMusteriEkranIni,
  saveCustomerDisplaySettings,
  serializeMusteriEkranIni,
  type CustomerDisplayColumnConfig,
  type CustomerDisplaySettings,
} from '../../shared/customerDisplayConfig';
import { apiJson, getAuthToken } from '../../services/apiClient';
import type { InstalledHardwareDevice } from '../../types/pos';

interface UsbDisplayAndIniPanelProps {
  installedDevices: InstalledHardwareDevice[];
  onRefreshHardware?: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

const USB_DISPLAY_MODELS: MarketHardwareModel[] = MARKET_HARDWARE_CATALOG.filter((m) =>
  m.id.startsWith('usb-display-')
);

const OS_DRIVER_GUIDE: Record<
  string,
  { windows: string; linux: string; macos: string; chipset: string }
> = {
  'usb-display-displaylink': {
    chipset: 'DisplayLink DL-1x5 / DL-3xxx / DL-6xxx (VID 17e9)',
    windows: 'DisplayLink Graphics Driver (Synaptics) / Windows Update',
    linux: 'EVDI kernel modülü + displaylink-driver servisi (udev/DKMS)',
    macos: 'DisplayLink Manager (Ekran Kaydı izni ile)',
  },
  'usb-display-fresco-fl2000': {
    chipset: 'Fresco Logic FL2000 (VID 1d5c)',
    windows: 'Fresco Logic USB Display Driver v2.1.34054+',
    linux: 'fl2000_drm / xserver-xorg-video-fbdev',
    macos: 'Yalnızca kısıtlı legacy destek (Windows/Linux önerilir)',
  },
  'usb-display-silicon-motion': {
    chipset: 'Silicon Motion SM750 / SM768 (VID 090c)',
    windows: 'Silicon Motion InstantView Windows Driver',
    linux: 'smifb / InstantView Linux paketi',
    macos: 'Silicon Motion InstantView for macOS',
  },
  'usb-display-macrosilicon-ms912x': {
    chipset: 'MacroSilicon MS912x / MS2109 (VID 345f / 534d)',
    windows: 'MacroSilicon USB Display (WinUSB / MS912x)',
    linux: 'ms912x DRM sürücüsü veya evdi-libusb köprüsü',
    macos: 'USB Video / MS Display aracı',
  },
  'usb-display-mct-trigger': {
    chipset: 'MCT Trigger T6 / T5 (VID 0711)',
    windows: 'MCT / j5create USB Display Driver',
    linux: 'udl / evdi sürücü köprüsü',
    macos: 'j5create / MCT macOS Display Driver',
  },
  'usb-display-pos-panel': {
    chipset: 'Posiflex / Sunmi / iMin Entegre USB Panel (VID 0d3a / 2d95)',
    windows: 'Dahili GPU / DisplayLink veya üretici 2. panel sürücüsü',
    linux: 'DRM / XRandR ikinci çıktı (HDMI/USB)',
    macos: 'Standart genişletilmiş ekran',
  },
  'usb-display-touch-waveshare': {
    chipset: 'Waveshare / Elecrow HID Touch + HDMI',
    windows: 'Tak-çalıştır USB HID Touch (sürücü gerekmez)',
    linux: 'usbhid / libinput otomatik algılama',
    macos: 'Tak-çalıştır HDMI + HID dokunmatik',
  },
};

export const UsbDisplayAndIniPanel: React.FC<UsbDisplayAndIniPanelProps> = ({
  installedDevices,
  onRefreshHardware,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<'ini' | 'usb'>('ini');
  const [iniSettings, setIniSettings] = useState<CustomerDisplaySettings>(() =>
    loadCustomerDisplaySettings()
  );
  const [iniLoading, setIniLoading] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [webUsbDetected, setWebUsbDetected] = useState<
    Array<{ vendorId: string; productId: string; productName: string; matchedModel?: string }>
  >([]);
  const [webUsbStatus, setWebUsbStatus] = useState<string | null>(null);

  const installedModelIds = useMemo(
    () => new Set(installedDevices.map((d) => d.deviceId)),
    [installedDevices]
  );

  const orderedColumns = useMemo(
    () => [...iniSettings.columns].sort((a, b) => a.index - b.index || a.colIndex - b.colIndex),
    [iniSettings.columns]
  );

  const applyAndBroadcastIni = (next: CustomerDisplaySettings, message?: string) => {
    const saved = saveCustomerDisplaySettings(next);
    setIniSettings(saved);
    if (message) onToast(message);
  };

  const handleUploadIniFile = async (file: File | undefined) => {
    if (!file) return;
    setIniLoading(true);
    try {
      const buf = await file.arrayBuffer();
      let text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
      if ((text.match(/\uFFFD/g) || []).length > 0) {
        text = new TextDecoder('windows-1254').decode(buf);
      }
      const parsed = parseMusteriEkranIni(text, file.name);
      applyAndBroadcastIni(
        parsed,
        `${file.name} yüklendi (${parsed.columns.filter((c) => c.visible).length}/${parsed.columns.length} kolon görünür)`
      );
    } catch {
      onToast('INI dosyası okunamadı');
    } finally {
      setIniLoading(false);
    }
  };

  const handleLoadAttachedIniPreset = async () => {
    setIniLoading(true);
    try {
      const resp = await fetch('/assets/aistudio/MusteriEkran_bb1fe94d.ini');
      if (!resp.ok) throw new Error('Ekli INI bulunamadı');
      const text = await resp.text();
      const parsed = parseMusteriEkranIni(text, 'MusteriEkran_bb1fe94d.ini');
      applyAndBroadcastIni(
        parsed,
        `MusteriEkran_bb1fe94d.ini uygulandı ("${parsed.bandCaption}")`
      );
    } catch {
      const def = cloneDefaultCustomerDisplaySettings();
      applyAndBroadcastIni(def, 'Varsayılan MusteriEkran.ini profili yüklendi');
    } finally {
      setIniLoading(false);
    }
  };

  const handleExportIni = () => {
    const iniText = serializeMusteriEkranIni(iniSettings);
    const blob = new Blob(['\uFEFF' + iniText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'MusteriEkran.ini';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast('MusteriEkran.ini indirildi');
  };

  const updateColumn = (
    key: CustomerDisplayColumnConfig['key'],
    patch: Partial<CustomerDisplayColumnConfig>
  ) => {
    const nextCols = iniSettings.columns.map((c) => (c.key === key ? { ...c, ...patch } : c));
    applyAndBroadcastIni({ ...iniSettings, columns: nextCols });
  };

  const handleInstallUsbDisplayDriver = async (model: MarketHardwareModel) => {
    setInstallingId(model.id);
    try {
      if (!getAuthToken()) {
        onToast('Sürücü profili kaydı için oturum açın');
        return;
      }
      const res = await apiJson<{ ok: boolean }>('/api/hardware/auto-install', {
        method: 'POST',
        body: JSON.stringify({
          devices: [
            {
              modelId: model.id,
              category: model.category,
              brand: model.brand,
              model: model.model,
              protocol: model.defaultProtocol,
              connectionType: model.defaultProtocol,
              portOrAddress: model.usbVendorIds?.[0]
                ? `USB-VID:${model.usbVendorIds[0]}`
                : 'USB-DISPLAY',
              usbVid: model.usbVendorIds?.[0],
              driverPackage: model.driverPackageName,
              driverVersion: model.driverVersion,
              detectionSource: 'catalog_profile',
              connectionStatus: 'driver_ready',
            },
          ],
        }),
      });
      if (res.ok) {
        onToast(`${model.brand} ${model.model} sürücü profili sisteme kaydedildi`);
        await onRefreshHardware?.();
      }
    } catch (err: any) {
      onToast(err?.message || 'Sürücü profili kaydedilemedi');
    } finally {
      setInstallingId(null);
    }
  };

  const handleScanWebUsbDisplay = async () => {
    const nav = navigator as any;
    if (!nav?.usb?.requestDevice) {
      setWebUsbStatus(
        'Bu tarayıcıda WebUSB desteği yok. Chrome/Edge veya masaüstü kurulumunu kullanın.'
      );
      return;
    }
    try {
      const filters = [
        { vendorId: 0x17e9 }, // DisplayLink
        { vendorId: 0x1d5c }, // Fresco Logic FL2000
        { vendorId: 0x090c }, // Silicon Motion
        { vendorId: 0x345f }, // MacroSilicon MS912x
        { vendorId: 0x534d }, // MacroSilicon MS2109
        { vendorId: 0x0711 }, // MCT Trigger
        { vendorId: 0x0d3a }, // Posiflex
        { vendorId: 0x2d95 }, // Sunmi
      ];
      const dev = await nav.usb.requestDevice({ filters });
      const vidHex = Number(dev.vendorId).toString(16).toLowerCase().padStart(4, '0');
      const pidHex = Number(dev.productId).toString(16).toLowerCase().padStart(4, '0');
      const matched = USB_DISPLAY_MODELS.find((m) => m.usbVendorIds?.includes(vidHex));
      setWebUsbDetected((prev) => {
        const filtered = prev.filter((x) => !(x.vendorId === vidHex && x.productId === pidHex));
        return [
          {
            vendorId: vidHex,
            productId: pidHex,
            productName: dev.productName || dev.manufacturerName || 'USB 2. Ekran Adaptörü',
            matchedModel: matched?.displayName,
          },
          ...filtered,
        ];
      });
      setWebUsbStatus(
        matched
          ? `USB 2. ekran algılandı: ${matched.displayName} (VID:${vidHex} PID:${pidHex})`
          : `USB aygıt seçildi (VID:${vidHex} PID:${pidHex})`
      );
      onToast(
        matched
          ? `${matched.brand} USB ekran adaptörü algılandı`
          : `USB aygıt algılandı (${vidHex}:${pidHex})`
      );
    } catch (err: any) {
      if (err?.name === 'NotFoundError') {
        setWebUsbStatus('Cihaz seçimi iptal edildi veya uyumlu USB ekran adaptörü takılı değil.');
      } else {
        setWebUsbStatus(`WebUSB hatası: ${err?.message || 'Bilinmeyen hata'}`);
      }
    }
  };

  return (
    <div className="border border-slate-300 rounded-sm bg-slate-50/90 overflow-hidden">
      {/* Sub-tabs */}
      <div className="flex items-center justify-between gap-1 bg-slate-200 border-b border-slate-300 px-2 py-1.5 flex-wrap">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('ini')}
            className={`px-2.5 py-1 rounded-sm text-[11px] font-extrabold flex items-center gap-1 cursor-pointer ${
              activeTab === 'ini'
                ? 'bg-[#0b238c] text-white'
                : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>MusteriEkran.ini ({orderedColumns.filter((c) => c.visible).length}/{orderedColumns.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('usb')}
            className={`px-2.5 py-1 rounded-sm text-[11px] font-extrabold flex items-center gap-1 cursor-pointer ${
              activeTab === 'usb'
                ? 'bg-[#0b238c] text-white'
                : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
            }`}
          >
            <Usb className="w-3.5 h-3.5" />
            <span>USB 2. Ekran &amp; Sürücüler ({USB_DISPLAY_MODELS.length})</span>
          </button>
        </div>
        <span className="text-[10px] font-mono text-slate-600 font-bold">
          {iniSettings.sourceName} • v{iniSettings.version} • {iniSettings.sourceDpi} DPI
        </span>
      </div>

      {activeTab === 'ini' && (
        <div className="p-2.5 space-y-2 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
              <span className="font-bold text-slate-700 whitespace-nowrap">Band Başlığı:</span>
              <input
                type="text"
                value={iniSettings.bandCaption}
                onChange={(e) =>
                  applyAndBroadcastIni({ ...iniSettings, bandCaption: e.target.value })
                }
                className="flex-1 bg-white border border-slate-300 rounded-sm px-2 py-0.5 text-[11px] font-bold text-slate-900"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={iniLoading}
                onClick={handleLoadAttachedIniPreset}
                className="px-2 py-1 rounded-sm bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Ekli INI Yükle</span>
              </button>
              <label className="px-2 py-1 rounded-sm bg-blue-700 hover:bg-blue-800 text-white font-bold flex items-center gap-1 cursor-pointer">
                <Upload className="w-3 h-3" />
                <span>.INI Yükle</span>
                <input
                  type="file"
                  accept=".ini,.txt"
                  className="hidden"
                  onChange={(e) => handleUploadIniFile(e.target.files?.[0])}
                />
              </label>
              <button
                type="button"
                onClick={handleExportIni}
                className="px-2 py-1 rounded-sm bg-slate-700 hover:bg-slate-800 text-white font-bold flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>.INI İndir</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-300 rounded-sm bg-white">
            <table className="w-full text-left border-collapse text-[10.5px]">
              <thead className="bg-slate-100 border-b border-slate-300 text-slate-700 font-extrabold">
                <tr>
                  <th className="px-2 py-1">Aktif</th>
                  <th className="px-2 py-1">Anahtar</th>
                  <th className="px-2 py-1">Başlık (Caption)</th>
                  <th className="px-2 py-1 text-center">Sıra</th>
                  <th className="px-2 py-1 text-right">Genişlik</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {orderedColumns.map((col) => (
                  <tr key={col.key} className={col.visible ? 'bg-white' : 'bg-slate-50/70 opacity-75'}>
                    <td className="px-2 py-1">
                      <input
                        type="checkbox"
                        checked={col.visible}
                        onChange={(e) => updateColumn(col.key, { visible: e.target.checked })}
                        className="accent-blue-700 cursor-pointer"
                      />
                    </td>
                    <td className="px-2 py-1 font-mono font-bold text-slate-600">{col.key}</td>
                    <td className="px-2 py-1">
                      <input
                        type="text"
                        value={col.caption}
                        onChange={(e) => updateColumn(col.key, { caption: e.target.value })}
                        className="w-full bg-white border border-slate-300 rounded-sm px-1.5 py-0.5 text-[10.5px] font-semibold"
                      />
                    </td>
                    <td className="px-2 py-1 text-center">
                      <input
                        type="number"
                        min={0}
                        max={20}
                        value={col.index}
                        onChange={(e) =>
                          updateColumn(col.key, {
                            index: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-12 text-center bg-white border border-slate-300 rounded-sm px-1 py-0.5 font-mono"
                      />
                    </td>
                    <td className="px-2 py-1 text-right">
                      <input
                        type="number"
                        min={col.realMinWidth}
                        max={400}
                        value={col.realWidth}
                        onChange={(e) =>
                          updateColumn(col.key, {
                            realWidth: Math.max(col.realMinWidth, Number(e.target.value) || col.realMinWidth),
                          })
                        }
                        className="w-14 text-right bg-white border border-slate-300 rounded-sm px-1 py-0.5 font-mono"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-600">
            <span>• Değişiklikler canlı olarak üstteki önizlemeye ve açık 2. monitöre yansır.</span>
            <button
              type="button"
              onClick={() => applyAndBroadcastIni(iniSettings, 'MusteriEkran.ini ayarları kaydedildi')}
              className="text-blue-800 font-bold hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Save className="w-3 h-3" />
              <span>Canlı Gönder</span>
            </button>
          </div>
        </div>
      )}

      {activeTab === 'usb' && (
        <div className="p-2.5 space-y-2.5 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50 border border-blue-200 rounded-sm p-2">
            <div className="text-[10.5px] text-blue-950 font-medium">
              <strong className="font-extrabold">USB 2. Ekran Algılama:</strong> DisplayLink, Fresco Logic FL2000, Silicon Motion, MacroSilicon MS912x ve MCT Trigger T6 adaptörleri tanınır.
            </div>
            <button
              type="button"
              onClick={handleScanWebUsbDisplay}
              className="px-2.5 py-1 rounded-sm bg-[#0b238c] hover:bg-blue-900 text-white font-extrabold text-[10.5px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Usb className="w-3 h-3" />
              <span>WebUSB Ekran Seç</span>
            </button>
          </div>

          {webUsbStatus && (
            <div className="px-2.5 py-1.5 rounded-sm bg-white border border-slate-300 text-[10.5px] font-semibold text-slate-800">
              {webUsbStatus}
            </div>
          )}

          {webUsbDetected.length > 0 && (
            <div className="space-y-1">
              {webUsbDetected.map((d) => (
                <div
                  key={`${d.vendorId}:${d.productId}`}
                  className="flex items-center justify-between px-2 py-1 rounded-sm bg-emerald-50 border border-emerald-300 text-[10.5px]"
                >
                  <span className="font-bold text-emerald-950">
                    {d.matchedModel || d.productName}
                  </span>
                  <span className="font-mono text-emerald-800">
                    VID:{d.vendorId} PID:{d.productId}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-0.5">
            {USB_DISPLAY_MODELS.map((model) => {
              const guide = OS_DRIVER_GUIDE[model.id];
              const isInstalled = installedModelIds.has(model.id);
              const isBusy = installingId === model.id;
              return (
                <div
                  key={model.id}
                  className={`p-2 rounded-sm border bg-white space-y-1 ${
                    isInstalled ? 'border-emerald-400 bg-emerald-50/30' : 'border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-extrabold text-slate-900 flex items-center gap-1.5 flex-wrap">
                        <Monitor className="w-3.5 h-3.5 text-blue-800 flex-shrink-0" />
                        <span className="truncate">{model.displayName}</span>
                        {isInstalled && (
                          <span className="text-[9.5px] px-1.5 py-0.5 rounded-sm bg-emerald-600 text-white font-bold flex items-center gap-0.5">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            <span>Profil Kurulu</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-slate-600">
                        {model.driverPackageName} v{model.driverVersion}
                        {model.usbVendorIds?.length ? ` • VID: ${model.usbVendorIds.join(', ')}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleInstallUsbDisplayDriver(model)}
                      className="px-2 py-1 rounded-sm bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-[10px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      {isBusy ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                      <span>{isInstalled ? 'Güncelle' : 'Profili Kur'}</span>
                    </button>
                  </div>

                  {guide && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 pt-1 border-t border-slate-200 text-[9.5px] text-slate-700">
                      <div>
                        <strong className="text-slate-900">Windows:</strong> {guide.windows}
                      </div>
                      <div>
                        <strong className="text-slate-900">Linux:</strong> {guide.linux}
                      </div>
                      <div>
                        <strong className="text-slate-900">macOS:</strong> {guide.macos}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="text-[10px] text-slate-600 leading-snug">
            • Not: USB grafik adaptörlerinde görüntü çıkışı için işletim sistemi düzeyinde ilgili üretici sürücüsü (ör. DisplayLink Manager / EVDI, FL2000) kurulu olmalıdır; "Profili Kur" işlemi TG POS içindeki 2. ekran köprüsünü ve donanım kaydını aktif eder.
          </div>
        </div>
      )}
    </div>
  );
};
