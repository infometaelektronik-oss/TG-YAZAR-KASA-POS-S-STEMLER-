import { apiFetch, getAuthToken } from './apiClient';
import { PosNavKey } from '../components/layout/PosSidebar';

export type AssistantAnimState = 'idle' | 'greeting' | 'talking' | 'success' | 'warning';

export interface LipSyncFrame {
  openness: number; // 0..1 jaw/mouth opening driven by vowel energy
  width: number;    // 0..1 lip spread driven by mid-high frequency energy
  energy: number;   // 0..1 overall vocal energy for head nod / emphasis
  active: boolean;  // true while Gemini audio is actively playing
}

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
  private analyser: AnalyserNode | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private activeTtsAbort: AbortController | null = null;
  private audioBufferCache = new Map<string, ArrayBuffer>();
  private isSpeaking = false;
  private voiceError: string | null = null;
  private needsUserGesture = false;
  private pendingBlockedSpeech: string | null = null;
  private pendingBlockedPhraseKey: string | undefined = undefined;
  private pendingFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private stateResetTimer: ReturnType<typeof setTimeout> | null = null;
  private speechNonce = 0;
  private lastErrorTimeByKey = new Map<string, number>();
  private hasGreetedLoginHelper = false;

  // Entrance arrival sequencing (wait for character to walk/glide in from afar before speaking)
  private entranceReady = false;
  private entranceFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private deferredSpeech: { text: string; phraseKey?: string } | null = null;

  // 60fps sample-accurate lip-sync timeline bus (pre-analyzed directly from decoded Gemini AudioBuffer)
  private lipSyncListeners = new Set<(frame: LipSyncFrame) => void>();
  private lipRafId: number | null = null;
  private activeEnvelope: {
    openness: Float32Array;
    width: Float32Array;
    energy: Float32Array;
    fps: number;
    durationSec: number;
    startCtxTime: number;
  } | null = null;
  private lastOpenness = 0;
  private lastWidth = 0.5;
  private lastEnergy = 0;
  private lipFrame: LipSyncFrame = { openness: 0, width: 0.5, energy: 0, active: false };

  constructor() {
    if (typeof window !== 'undefined') {
      const handleUserGesture = () => {
        const unlocked = this.unlockAudioSync();
        if (this.pendingBlockedSpeech && this.prefs.voiceEnabled && unlocked) {
          const textToPlay = this.pendingBlockedSpeech;
          const pkToPlay = this.pendingBlockedPhraseKey;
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
              this.pendingBlockedPhraseKey = undefined;
              this.needsUserGesture = false;
              this.speakText(textToPlay, false, pkToPlay).catch(() => {});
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

  public subscribeLipSync(listener: (frame: LipSyncFrame) => void): () => void {
    this.lipSyncListeners.add(listener);
    listener(this.lipFrame);
    return () => {
      this.lipSyncListeners.delete(listener);
    };
  }

  private emitLipSync(active: boolean): void {
    this.lipFrame = {
      openness: this.lastOpenness,
      width: this.lastWidth,
      energy: this.lastEnergy,
      active,
    };
    for (const cb of this.lipSyncListeners) {
      try {
        cb(this.lipFrame);
      } catch {
        // ignore
      }
    }
  }

  private buildAudioEnvelope(buffer: AudioBuffer, startCtxTime: number): void {
    const fps = 60;
    const ch = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const durationSec = buffer.duration;
    const frameCount = Math.max(1, Math.ceil(durationSec * fps));
    const winSamples = Math.max(1, Math.floor(sr / fps));

    const rawRms = new Float32Array(frameCount);
    const rawZcr = new Float32Array(frameCount);

    let peakRms = 0.08;
    for (let f = 0; f < frameCount; f++) {
      const start = Math.floor((f / fps) * sr);
      const end = Math.min(ch.length, start + winSamples * 1.35);
      let sumSq = 0;
      let crossings = 0;
      let prev = start < ch.length ? ch[start] : 0;
      const len = Math.max(1, end - start);
      for (let i = start; i < end; i++) {
        const s = ch[i];
        sumSq += s * s;
        if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) crossings++;
        prev = s;
      }
      const rms = Math.sqrt(sumSq / len);
      rawRms[f] = rms;
      if (rms > peakRms) peakRms = rms;
      // Zero-crossing rate distinguishes bright vowels/sibilants from rounded vowels
      rawZcr[f] = Math.min(1, (crossings / len) * 6.5);
    }

    // Normalize relative to this clip's speech dynamic range (95th-percentile proxy = 0.78 * peak)
    const normScale = Math.max(0.06, peakRms * 0.72);
    const openness = new Float32Array(frameCount);
    const width = new Float32Array(frameCount);
    const energy = new Float32Array(frameCount);

    let smOpen = 0;
    let smWidth = 0.5;
    let smEnergy = 0;

    for (let f = 0; f < frameCount; f++) {
      // 1-frame look-ahead anticipates vowel opening naturally like a real speaker
      const rmsAhead =
        rawRms[f] * 0.55 +
        (f + 1 < frameCount ? rawRms[f + 1] * 0.35 : 0) +
        (f + 2 < frameCount ? rawRms[f + 2] * 0.1 : 0);

      const norm = Math.min(1, rmsAhead / normScale);
      // Soft knee curve (NO hard jump threshold!) eliminates syllable stuttering
      const targetOpen = norm < 0.05 ? 0 : Math.pow(Math.min(1, norm), 0.78);

      // Smooth human jaw mechanics: fast opening, natural rounded closure
      const openAlpha = targetOpen > smOpen ? 0.52 : 0.28;
      smOpen += (targetOpen - smOpen) * openAlpha;

      const engAlpha = norm > smEnergy ? 0.45 : 0.24;
      smEnergy += (norm - smEnergy) * engAlpha;

      const targetW = 0.25 + rawZcr[f] * 0.65;
      smWidth += (targetW - smWidth) * 0.28;

      openness[f] = Math.max(0, Math.min(1, smOpen));
      width[f] = Math.max(0.15, Math.min(0.95, smWidth));
      energy[f] = Math.max(0, Math.min(1, smEnergy));
    }

    this.activeEnvelope = { openness, width, energy, fps, durationSec, startCtxTime };
  }

  private stopLipSyncLoop(): void {
    if (this.lipRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.lipRafId);
      this.lipRafId = null;
    }
    this.activeEnvelope = null;
    this.lastOpenness = 0;
    this.lastWidth = 0.5;
    this.lastEnergy = 0;
    this.emitLipSync(false);
  }

  private startLipSyncLoop(): void {
    if (typeof requestAnimationFrame === 'undefined') return;
    if (this.lipRafId !== null) {
      cancelAnimationFrame(this.lipRafId);
      this.lipRafId = null;
    }

    const tick = () => {
      const env = this.activeEnvelope;
      const ctx = this.playbackCtx;
      if (!env || !ctx || !this.currentSource) {
        this.lastOpenness *= 0.72;
        this.lastEnergy *= 0.72;
        this.lastWidth += (0.5 - this.lastWidth) * 0.3;
        if (this.lastOpenness < 0.01 && this.lastEnergy < 0.01) {
          this.stopLipSyncLoop();
          return;
        }
        this.emitLipSync(false);
        this.lipRafId = requestAnimationFrame(tick);
        return;
      }

      const elapsed = ctx.currentTime - env.startCtxTime;
      if (elapsed >= env.durationSec + 0.04) {
        this.stopLipSyncLoop();
        return;
      }

      // Continuous linear interpolation directly between exact 60fps envelope samples
      const exactIdx = Math.max(0, elapsed * env.fps);
      const i0 = Math.min(env.openness.length - 1, Math.floor(exactIdx));
      const i1 = Math.min(env.openness.length - 1, i0 + 1);
      const frac = Math.max(0, Math.min(1, exactIdx - i0));

      this.lastOpenness = env.openness[i0] * (1 - frac) + env.openness[i1] * frac;
      this.lastWidth = env.width[i0] * (1 - frac) + env.width[i1] * frac;
      this.lastEnergy = env.energy[i0] * (1 - frac) + env.energy[i1] * frac;

      this.emitLipSync(true);
      this.lipRafId = requestAnimationFrame(tick);
    };

    this.lipRafId = requestAnimationFrame(tick);
  }

  public notifyEntranceComplete(): void {
    if (this.entranceReady) return;
    this.entranceReady = true;
    if (this.entranceFallbackTimer) {
      clearTimeout(this.entranceFallbackTimer);
      this.entranceFallbackTimer = null;
    }
    const pending = this.deferredSpeech;
    this.deferredSpeech = null;
    if (pending && this.prefs.voiceEnabled && !this.prefs.isHidden) {
      this.speakText(pending.text, false, pending.phraseKey).catch(() => {});
    }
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
    this.pendingBlockedPhraseKey = undefined;
    this.deferredSpeech = null;
    if (this.pendingFlushTimer) {
      clearTimeout(this.pendingFlushTimer);
      this.pendingFlushTimer = null;
    }
    if (this.activeTtsAbort) {
      try {
        this.activeTtsAbort.abort();
      } catch {
        // ignore
      }
      this.activeTtsAbort = null;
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
    this.stopLipSyncLoop();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (this.isSpeaking) {
      this.isSpeaking = false;
      this.animState = 'idle';
      this.emit();
    }
  }

  private async fetchGeminiTtsBuffer(
    cleanText: string,
    options?: { phraseKey?: string; timeoutMs?: number }
  ): Promise<{ buffer?: ArrayBuffer; error?: string }> {
    const cacheKey = options?.phraseKey ? `pk:${options.phraseKey}` : cleanText;
    const cached = this.audioBufferCache.get(cacheKey) || this.audioBufferCache.get(cleanText);
    if (cached) {
      return { buffer: cached.slice(0) };
    }

    const ctrl = new AbortController();
    this.activeTtsAbort = ctrl;
    const timeoutMs = options?.timeoutMs ?? 12000;
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);

    try {
      const hasAuth = Boolean(getAuthToken());
      let resp: Response;

      if (hasAuth) {
        resp = await apiFetch('/api/assistant/tts', {
          method: 'POST',
          signal: ctrl.signal,
          body: JSON.stringify({ text: cleanText.slice(0, 320), voiceName: 'Kore' }),
        });
      } else if (options?.phraseKey) {
        resp = await apiFetch('/api/assistant/public-tts', {
          method: 'POST',
          signal: ctrl.signal,
          body: JSON.stringify({ phraseKey: options.phraseKey, voiceName: 'Kore' }),
        });
      } else {
        return { error: 'Giriş ekranında yalnızca hazır rehber cümleleri seslendirilir.' };
      }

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
      if (this.audioBufferCache.size >= 50) {
        const oldest = this.audioBufferCache.keys().next().value;
        if (oldest) this.audioBufferCache.delete(oldest);
      }
      this.audioBufferCache.set(cleanText, rawBuffer.slice(0));
      if (options?.phraseKey) {
        this.audioBufferCache.set(cacheKey, rawBuffer.slice(0));
      }
      return { buffer: rawBuffer };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { error: 'Gemini ses isteği iptal edildi veya zaman aşımına uğradı.' };
      }
      return { error: 'Gemini AI ses servisine erişilemedi.' };
    } finally {
      clearTimeout(timer);
      if (this.activeTtsAbort === ctrl) {
        this.activeTtsAbort = null;
      }
    }
  }

  public async prewarmGeminiPhrase(cleanText: string, phraseKey?: string): Promise<void> {
    if (!this.prefs.voiceEnabled) return;
    const cacheKey = phraseKey ? `pk:${phraseKey}` : cleanText;
    if (this.audioBufferCache.has(cacheKey) || this.audioBufferCache.has(cleanText)) return;
    await this.fetchGeminiTtsBuffer(cleanText, { phraseKey, timeoutMs: 12000 }).catch(() => {});
  }

  public async speakText(
    rawText: string,
    forceSpeak = false,
    phraseKey?: string
  ): Promise<void> {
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
      this.stopLipSyncLoop();
      if (errMsg) {
        this.voiceError = errMsg;
      }
      if (this.animState === 'talking') {
        this.animState = 'idle';
      }
      this.emit();
    };

    const playDecodedBuffer = async (buffer: ArrayBuffer): Promise<boolean> => {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
        this.playbackCtx = new AudioCtx();
        this.analyser = null;
      }
      if (!this.analyser) {
        const node = this.playbackCtx.createAnalyser();
        node.fftSize = 256;
        node.smoothingTimeConstant = 0.22;
        node.connect(this.playbackCtx.destination);
        this.analyser = node;
      }
      if (this.playbackCtx.state === 'suspended') {
        try {
          await Promise.race([
            this.playbackCtx.resume(),
            new Promise<void>((resolve) => setTimeout(resolve, 140)),
          ]);
        } catch {
          // ignore
        }
      }
      if (myNonce !== this.speechNonce || this.playbackCtx.state !== 'running') {
        return false;
      }
      const decoded = await this.playbackCtx.decodeAudioData(buffer.slice(0));
      if (myNonce !== this.speechNonce) return false;
      const source = this.playbackCtx.createBufferSource();
      source.buffer = decoded;
      source.connect(this.analyser);
      this.currentSource = source;
      this.needsUserGesture = false;
      const startTime = this.playbackCtx.currentTime;
      this.buildAudioEnvelope(decoded, startTime);
      source.onended = () => finish();
      source.start(startTime);
      this.startLipSyncLoop();
      return true;
    };

    try {
      const { buffer, error } = await this.fetchGeminiTtsBuffer(cleanText, {
        phraseKey,
        timeoutMs: 12000,
      });
      if (myNonce !== this.speechNonce) return;

      if (!buffer) {
        finish(error || 'Gemini AI ses servisi yanıt vermedi.');
        return;
      }

      const userActivated =
        typeof navigator !== 'undefined' && 'userActivation' in navigator
          ? Boolean((navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive)
          : Boolean(this.playbackCtx && this.playbackCtx.state === 'running');

      if (!userActivated && (!this.playbackCtx || this.playbackCtx.state !== 'running')) {
        this.pendingBlockedSpeech = cleanText;
        this.pendingBlockedPhraseKey = phraseKey;
        this.needsUserGesture = true;
        finish();
        return;
      }

      const started = await playDecodedBuffer(buffer);
      if (!started && myNonce === this.speechNonce) {
        this.pendingBlockedSpeech = cleanText;
        this.pendingBlockedPhraseKey = phraseKey;
        this.needsUserGesture = true;
        finish();
      }
    } catch {
      if (myNonce !== this.speechNonce) return;
      finish('Gemini AI ses dosyası oynatılamadı.');
    }
  }

  public showBubble(msg: Omit<AssistantBubbleMessage, 'id' | 'timestamp'> & { phraseKey?: string }): void {
    const { phraseKey, ...bubbleData } = msg;
    const full: AssistantBubbleMessage = {
      ...bubbleData,
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
    };
    this.currentBubble = full;
    this.setAnimState(msg.animState, msg.animState === 'greeting' ? 5200 : 4800);
    if (msg.speak && this.prefs.voiceEnabled && !this.prefs.isHidden) {
      if (!this.entranceReady) {
        // Pre-warm audio in background while she glides in from the distance so speech starts instantly upon landing
        this.deferredSpeech = { text: msg.text, phraseKey };
        this.prewarmGeminiPhrase(msg.text, phraseKey).catch(() => {});
        if (!this.entranceFallbackTimer) {
          this.entranceFallbackTimer = setTimeout(() => {
            this.notifyEntranceComplete();
          }, 3400);
        }
      } else {
        this.speakText(msg.text, false, phraseKey).catch(() => {});
      }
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
      phraseKey: 'welcome_greeting',
    });
  }

  public triggerLoginHelperGreeting(isFirstRegister = false): void {
    if (this.hasGreetedLoginHelper) return;
    this.hasGreetedLoginHelper = true;
    const phraseKey = isFirstRegister ? 'register_greeting' : 'login_greeting';
    const text = isFirstRegister
      ? 'Hoş geldiniz! İlk kez giriş yapıyorsanız işletme adınızı, kullanıcı adınızı, şifrenizi ve lisans anahtarınızı girerek hesabınızı hemen oluşturabilirsiniz. Yardım için bana sorabilirsiniz.'
      : 'Hoş geldiniz! Müşteri girişi için kullanıcı adınızı, şifrenizi ve lisans anahtarınızı girin. İşletme adı alanı isteğe bağlıdır. Takıldığınız yerde bana sorabilirsiniz.';
    this.showBubble({
      text,
      animState: 'greeting',
      category: 'welcome',
      speak: true,
      phraseKey,
    });
  }

  public answerLoginHelperLocal(rawQuestion: string): { text: string; phraseKey: string } {
    const q = rawQuestion.toLocaleLowerCase('tr-TR');
    if (q.includes('işletme') || q.includes('firma') || q.includes('kiracı')) {
      return {
        phraseKey: 'faq_business_name',
        text: 'İşletme Adı alanı isteğe bağlıdır. Tek şube kullanıyorsanız boş bırakabilirsiniz; birden fazla işletmeniz varsa kendi işletme adınızı (örneğin Yılmaz Market) yazarak giriş yapabilirsiniz.',
      };
    }
    if (q.includes('lisans') || q.includes('anahtar') || q.includes('key') || q.includes('tgpos')) {
      return {
        phraseKey: 'faq_license_key',
        text: 'Lisans anahtarınız TGPOS-XXXX-XXXX-XXXX-XXXX biçimindedir. Satın alma sonrası size verilen anahtarı eksiksiz yapıştırın. Hata alırsanız anahtarı kopyalarken başında veya sonunda boşluk olmadığından emin olun.',
      };
    }
    if (q.includes('şifre') || q.includes('parola') || q.includes('kilit') || q.includes('unuttum')) {
      return {
        phraseKey: 'faq_password_lock',
        text: '5 kez hatalı şifre girildiğinde güvenlik için hesap 15 dakika kilitlenir. Şifrenizi unuttuysanız veya kilidi hemen açtırmak istiyorsanız teknik destek yöneticiniz uzaktan panelden şifrenizi sıfırlayıp kilidi açabilir.',
      };
    }
    if (q.includes('kayıt') || q.includes('ilk') || q.includes('aktivasyon')) {
      return {
        phraseKey: 'faq_first_register',
        text: 'Hesabınız henüz yoksa "İlk Kayıt & Aktivasyon" sekmesine geçip kullanıcı adınızı, şifrenizi (en az 6 karakter) ve lisans anahtarınızı girerek mağazanızı saniyeler içinde açabilirsiniz.',
      };
    }
    if (q.includes('android') || q.includes('windows') || q.includes('sunucu') || q.includes('bağlan')) {
      return {
        phraseKey: 'faq_server_url',
        text: 'Android veya harici Windows cihazdan bağlanıyorsanız formun üstündeki "Sunucu Bağlantısı" bölümüne merkezi sunucu adresini yazıp Test Et ve Kaydet butonuna basın.',
      };
    }
    return {
      phraseKey: 'faq_default',
      text: 'Giriş için Kullanıcı Adı, Şifre ve TGPOS lisans anahtarınızı girmeniz yeterlidir. İşletme Adı isteğe bağlıdır. Yeni müşteriyseniz üstteki "İlk Kayıt" bölümünden hesabınızı oluşturabilir veya destek yöneticinizden yardım isteyebilirsiniz.',
    };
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
