import { apiFetch } from './apiClient';
import { PosNavKey } from '../components/layout/PosSidebar';

export type AssistantAnimState = 'idle' | 'greeting' | 'talking' | 'success' | 'warning';

export interface AssistantBubbleMessage {
  id: string;
  text: string;
  animState: AssistantAnimState;
  category: 'welcome' | 'screen' | 'event' | 'wizard' | 'chat';
  timestamp: number;
  speak?: boolean;
}

export interface AssistantPrefs {
  isHidden: boolean;
  bubblesDisabled: boolean;
  voiceEnabled: boolean;
  criticalStockVoiceEnabled: boolean;
}

export type AssistantSystemEvent =
  | { type: 'welcome' }
  | { type: 'wizard_step'; step: 1 | 2 | 3; sectorName?: string }
  | { type: 'pos_ready'; sectorName?: string }
  | { type: 'screen_changed'; nav: PosNavKey }
  | { type: 'sale_completed'; receiptNo?: string; total?: number }
  | { type: 'product_added'; productName: string }
  | { type: 'low_stock'; productName: string; remaining?: number }
  | { type: 'daily_report_opened' }
  | { type: 'error'; detail?: string; urgent?: boolean };

const PREFS_KEY = 'tg_pos_assistant_prefs_v1';

const DEFAULT_PREFS: AssistantPrefs = {
  isHidden: false,
  bubblesDisabled: false,
  voiceEnabled: true,
  criticalStockVoiceEnabled: true,
};

const SCREEN_BUBBLES: Record<PosNavKey, string> = {
  pos: 'Buradan sağdaki ürünlere dokunarak hızlıca satış işlemi gerçekleştirebilirsin.',
  add_product: 'Yeni ürünlerini buradan kolayca ekleyebilir ve düzenleyebilirsin.',
  product_list: 'Stok seviyelerini buradan takip edebilir, azalan ürünleri görebilirsin.',
  sales_report: 'İşletmenin günlük, haftalık ve aylık satış performansını inceleyebilirsin.',
  revenue_report: 'Ciro ve kârlılık analizlerini buradan takip edebilirsin.',
  z_report: 'Bugünkü işletme performansına ve Z raporu kapanışına birlikte bakalım.',
  print_label: 'Barkod ve raf etiketlerini hızlıca buradan yazdırabilirsin.',
  smart_scraper: 'İzinli kataloglardan ürün bilgisi ve şeffaf görselleri otomatik aktarabilirsin.',
  business_ops: 'İşletme analizleri, yapay zekâ önerileri ve stok uyarılarını buradan yönetebilirsin.',
  settings: 'Donanım cihazlarını buradan otomatik taratabilir ve çalışma ayarlarını düzenleyebilirsin.',
};

type Listener = () => void;

class AssistantEventBus {
  private prefs: AssistantPrefs = this.loadPrefs();
  private currentBubble: AssistantBubbleMessage | null = null;
  private animState: AssistantAnimState = 'idle';
  private listeners = new Set<Listener>();
  private lastScreenKey: string | null = null;
  private hasWelcomedInSession = false;
  private hasGuidedFirstPos = false;

  // Web Audio API playback engine for Gemini AI WAV audio (bypasses async gesture loss after fetch)
  private playbackCtx: AudioContext | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private audioBufferCache = new Map<string, ArrayBuffer>();
  private isSpeaking = false;
  private voiceError: string | null = null;
  private needsUserGesture = false;
  private pendingBlockedSpeech: string | null = null;
  private pendingFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private stateResetTimer: ReturnType<typeof setTimeout> | null = null;
  private speechNonce = 0;
  private lastErrorTimeByKey = new Map<string, number>();

  constructor() {
    if (typeof window !== 'undefined') {
      const handleUserGesture = () => {
        const unlocked = this.unlockAudioSync();
        if (this.pendingBlockedSpeech && this.prefs.voiceEnabled && unlocked) {
          const textToPlay = this.pendingBlockedSpeech;
          if (this.pendingFlushTimer) {
            clearTimeout(this.pendingFlushTimer);
          }
          // Wait 90ms so if this gesture also triggers navigation (e.g. Kuruluma Başla -> wizard_step 1),
          // the newer step speech replaces the pending welcome speech cleanly without overlap.
          const nonceAtGesture = this.speechNonce;
          this.pendingFlushTimer = setTimeout(() => {
            this.pendingFlushTimer = null;
            if (
              nonceAtGesture === this.speechNonce &&
              this.pendingBlockedSpeech === textToPlay &&
              this.prefs.voiceEnabled
            ) {
              this.pendingBlockedSpeech = null;
              this.needsUserGesture = false;
              this.speakText(textToPlay, false).catch(() => {});
            }
          }, 90);
        }
      };

      window.addEventListener('pointerdown', handleUserGesture, { passive: true, capture: true });
      window.addEventListener('keydown', handleUserGesture, { passive: true, capture: true });
      window.addEventListener('touchstart', handleUserGesture, { passive: true, capture: true });
    }
  }

  public unlockAudioSync(): boolean {
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new AudioCtx();
      }
      if (this.playbackCtx.state === 'suspended') {
        void this.playbackCtx.resume();
        // Play a 1-sample silent impulse inside the synchronous user gesture to unlock Safari/Chrome Web Audio
        const silentBuf = this.playbackCtx.createBuffer(1, 1, 22050);
        const src = this.playbackCtx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(this.playbackCtx.destination);
        src.start(0);
      }
      if (this.playbackCtx.state === 'running') {
        this.needsUserGesture = false;
      }
      return true;
    } catch {
      return false;
    }
  }

  private loadPrefs(): AssistantPrefs {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(PREFS_KEY);
        if (raw) {
          return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
        }
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_PREFS };
  }

  private savePrefs(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
      }
    } catch {
      // ignore
    }
  }

  private emit(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // ignore
      }
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): {
    prefs: AssistantPrefs;
    bubble: AssistantBubbleMessage | null;
    animState: AssistantAnimState;
    isSpeaking: boolean;
    voiceError: string | null;
    needsUserGesture: boolean;
  } {
    return {
      prefs: { ...this.prefs },
      bubble: this.currentBubble,
      animState: this.animState,
      isSpeaking: this.isSpeaking,
      voiceError: this.voiceError,
      needsUserGesture: this.needsUserGesture,
    };
  }

  public updatePrefs(patch: Partial<AssistantPrefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    if (patch.voiceEnabled === false) {
      this.stopSpeaking();
    }
    this.savePrefs();
    this.emit();
  }

  public dismissBubble(): void {
    this.currentBubble = null;
    if (!this.isSpeaking) {
      this.animState = 'idle';
    }
    this.emit();
  }

  public setAnimState(state: AssistantAnimState, holdMs = 4500): void {
    if (this.stateResetTimer) {
      clearTimeout(this.stateResetTimer);
      this.stateResetTimer = null;
    }
    this.animState = state;
    this.emit();
    if (state !== 'idle' && holdMs > 0) {
      this.stateResetTimer = setTimeout(() => {
        this.animState = this.isSpeaking ? 'talking' : 'idle';
        this.emit();
      }, holdMs);
    }
  }

  public stopSpeaking(): void {
    this.speechNonce += 1;
    this.pendingBlockedSpeech = null;
    if (this.pendingFlushTimer) {
      clearTimeout(this.pendingFlushTimer);
      this.pendingFlushTimer = null;
    }
    if (this.currentSource) {
      try {
        this.currentSource.onended = null;
        this.currentSource.stop();
        this.currentSource.disconnect();
      } catch {
        // ignore
      }
      this.currentSource = null;
    }
    if (this.isSpeaking) {
      this.isSpeaking = false;
      this.animState = 'idle';
      this.emit();
    }
  }

  private async fetchGeminiTtsBuffer(cleanText: string): Promise<{ buffer?: ArrayBuffer; error?: string }> {
    const cached = this.audioBufferCache.get(cleanText);
    if (cached) {
      return { buffer: cached.slice(0) };
    }

    const resp = await apiFetch('/api/assistant/tts', {
      method: 'POST',
      body: JSON.stringify({ text: cleanText.slice(0, 320), voiceName: 'Kore' }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      audioBase64?: string;
      error?: string;
    };

    if (!resp.ok || !data.audioBase64) {
      return { error: data.error || 'Gemini AI ses servisi yanıt vermedi.' };
    }

    const binary = atob(data.audioBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const rawBuffer = bytes.buffer;
    if (this.audioBufferCache.size >= 30) {
      const oldest = this.audioBufferCache.keys().next().value;
      if (oldest) this.audioBufferCache.delete(oldest);
    }
    this.audioBufferCache.set(cleanText, rawBuffer.slice(0));
    return { buffer: rawBuffer };
  }

  public async speakText(rawText: string, forceSpeak = false): Promise<void> {
    const cleanText = rawText.replace(/\s+/g, ' ').trim();
    if (!cleanText || (!this.prefs.voiceEnabled && !forceSpeak)) return;

    if (forceSpeak) {
      this.unlockAudioSync();
    }

    this.stopSpeaking();
    const myNonce = this.speechNonce;
    this.voiceError = null;
    this.isSpeaking = true;
    if (this.animState === 'idle') {
      this.animState = 'talking';
    }
    this.emit();

    const finish = (errMsg?: string) => {
      if (myNonce !== this.speechNonce) return;
      this.isSpeaking = false;
      this.currentSource = null;
      if (errMsg) {
        this.voiceError = errMsg;
      }
      if (this.animState === 'talking') {
        this.animState = 'idle';
      }
      this.emit();
    };

    try {
      const { buffer, error } = await this.fetchGeminiTtsBuffer(cleanText);
      if (myNonce !== this.speechNonce) return;

      if (!buffer) {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(cleanText);
            u.lang = 'tr-TR';
            u.onend = () => finish();
            u.onerror = () => finish();
            window.speechSynthesis.speak(u);
            return;
          } catch {
            // fallback error handled below
          }
        }
        finish(error || 'Gemini AI ses servisi yanıt vermedi.');
        return;
      }

      const userActivated =
        typeof navigator !== 'undefined' && 'userActivation' in navigator
          ? Boolean((navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive)
          : Boolean(this.playbackCtx && this.playbackCtx.state === 'running');

      if (!userActivated && (!this.playbackCtx || this.playbackCtx.state !== 'running')) {
        // WAV buffer is already cached in audioBufferCache; wait cleanly for first gesture without console warnings or hanging resume()
        this.pendingBlockedSpeech = cleanText;
        this.needsUserGesture = true;
        finish();
        return;
      }

      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        finish('Bu tarayıcıda Web Audio oynatıcı desteklenmiyor.');
        return;
      }

      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new AudioCtx();
      }
      if (this.playbackCtx.state === 'suspended') {
        try {
          await Promise.race([
            this.playbackCtx.resume(),
            new Promise<void>((resolve) => setTimeout(resolve, 120)),
          ]);
        } catch {
          // ignore; state check below handles autoplay suspension cleanly
        }
      }

      if (myNonce !== this.speechNonce) return;

      if (this.playbackCtx.state !== 'running') {
        this.pendingBlockedSpeech = cleanText;
        this.needsUserGesture = true;
        finish();
        return;
      }

      const decoded = await this.playbackCtx.decodeAudioData(buffer.slice(0));
      if (myNonce !== this.speechNonce) return;

      const source = this.playbackCtx.createBufferSource();
      source.buffer = decoded;
      source.connect(this.playbackCtx.destination);
      this.currentSource = source;
      this.needsUserGesture = false;
      source.onended = () => finish();
      source.start(0);
    } catch {
      if (myNonce !== this.speechNonce) return;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(cleanText);
          u.lang = 'tr-TR';
          u.onend = () => finish();
          u.onerror = () => finish();
          window.speechSynthesis.speak(u);
          return;
        } catch {
          // ignore
        }
      }
      finish('Gemini AI ses dosyası oynatılamadı.');
    }
  }

  public showBubble(msg: Omit<AssistantBubbleMessage, 'id' | 'timestamp'>): void {
    const full: AssistantBubbleMessage = {
      ...msg,
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
    };
    this.currentBubble = full;
    this.setAnimState(msg.animState, msg.animState === 'greeting' ? 5200 : 4800);
    if (msg.speak && this.prefs.voiceEnabled && !this.prefs.isHidden) {
      this.speakText(msg.text).catch(() => {});
    }
    this.emit();
  }

  public triggerGreeting(forceSpeak = true): void {
    this.hasWelcomedInSession = true;
    this.showBubble({
      text: "Hoş geldin! Ben TG AI asistanın. İşletme kurulum adımlarını beraber kolayca yapalım; başlamak için 'Kuruluma Başla' butonuna basabilirsin.",
      animState: 'greeting',
      category: 'welcome',
      speak: forceSpeak,
    });
  }

  public emitEvent(ev: AssistantSystemEvent): void {
    switch (ev.type) {
      case 'welcome': {
        if (this.hasWelcomedInSession) return;
        this.triggerGreeting(true);
        break;
      }
      case 'wizard_step': {
        const text =
          ev.step === 1
            ? "Kurulum adımlarını beraber yapalım! Önce mağazana uygun sektörü seç, birden fazla alanda çalışıyorsan Karma Sektör'ü işaretle, sonra 'Devam Et' butonuna bas."
            : ev.step === 2
            ? `${ev.sectorName || 'Seçili sektör'} için ikinci adıma geçtik! Terazili satış, barkod ve fiş tercihlerini seçtikten sonra 'Devam Et' ile ilerle.`
            : "Son adımdayız! Mağaza adını ve yönetici şifreni yazıp 'Kurulumu Tamamla ve POS'a Geç' butonuna bastığında kasan hazır olacak.";
        this.showBubble({
          text,
          animState: 'talking',
          category: 'wizard',
          speak: true,
        });
        break;
      }
      case 'pos_ready': {
        if (this.hasGuidedFirstPos) return;
        this.hasGuidedFirstPos = true;
        this.lastScreenKey = 'pos';
        this.showBubble({
          text: `${ev.sectorName || 'Mağaza'} kurulumun tamamlandı! Sağdaki ürünlere dokunarak sepete ekleyebilir, alttaki 'KAYDET' veya 'YAZDIR' ile hemen satış yapabilirsin.`,
          animState: 'success',
          category: 'event',
          speak: true,
        });
        break;
      }
      case 'screen_changed': {
        if (this.lastScreenKey === ev.nav) return;
        this.lastScreenKey = ev.nav;
        const msg = SCREEN_BUBBLES[ev.nav];
        if (!msg) return;
        this.showBubble({
          text: msg,
          animState: 'idle',
          category: 'screen',
          speak: false,
        });
        break;
      }
      case 'sale_completed': {
        this.showBubble({
          text: 'Harika! Satış başarıyla tamamlandı.',
          animState: 'success',
          category: 'event',
          speak: true,
        });
        break;
      }
      case 'product_added': {
        this.showBubble({
          text: `Yeni ürünün sisteme eklendi. (${ev.productName})`,
          animState: 'success',
          category: 'event',
          speak: true,
        });
        break;
      }
      case 'low_stock': {
        const remText =
          typeof ev.remaining === 'number'
            ? `, ${Number.isInteger(ev.remaining) ? ev.remaining : ev.remaining.toFixed(1)} adet kaldı`
            : '';
        this.showBubble({
          text: `Dikkat! ${ev.productName} azaldı${remText}.`,
          animState: 'warning',
          category: 'event',
          speak: Boolean(this.prefs.criticalStockVoiceEnabled),
        });
        break;
      }
      case 'daily_report_opened': {
        this.lastScreenKey = 'z_report';
        this.showBubble({
          text: 'Bugünkü işletme performansına birlikte bakalım.',
          animState: 'talking',
          category: 'event',
          speak: false,
        });
        break;
      }
      case 'error': {
        const key = (ev.detail || 'generic').slice(0, 60);
        const now = Date.now();
        const prev = this.lastErrorTimeByKey.get(key) || 0;
        if (now - prev < 20_000) return;
        this.lastErrorTimeByKey.set(key, now);
        this.showBubble({
          text: ev.detail
            ? `Bir sorun oluştu. İstersen birlikte inceleyelim: ${ev.detail}`
            : 'Bir sorun oluştu. İstersen birlikte inceleyelim.',
          animState: 'warning',
          category: 'event',
          speak: Boolean(ev.urgent),
        });
        break;
      }
    }
  }
}

export const assistantEventBus = new AssistantEventBus();
