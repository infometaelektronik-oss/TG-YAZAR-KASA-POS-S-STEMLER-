import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { askBusinessAssistant, type AssistantInsightResult } from './businessAssistant.ts';

let cachedTtsKey: string | null = null;
let cachedTtsAi: GoogleGenAI | null = null;

function getV1BetaAiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY' || key.length <= 10) {
    return null;
  }
  if (!cachedTtsAi || cachedTtsKey !== key) {
    cachedTtsKey = key;
    // Per Gemini API Speech & Audio + Live API specs: requires dedicated v1beta client
    cachedTtsAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedTtsAi;
}

function wrapRawPcmBufferAsWavBase64(
  pcmBuf: Buffer,
  sampleRate = 24000,
  channels = 1,
  bitsPerSample = 16
): string {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuf.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuf.length, 40);
  return Buffer.concat([header, pcmBuf]).toString('base64');
}

const ttsCache = new Map<string, { audioBase64: string; mimeType: string }>();
const inFlightTts = new Map<string, Promise<VoiceSynthesisResult>>();
const modelCooldownUntil = new Map<string, number>();

function getDiskCachePath(cacheKey: string): string {
  const hash = crypto.createHash('sha256').update(cacheKey).digest('hex').slice(0, 24);
  const dir = process.env.TG_POS_DATA_DIR
    ? path.resolve(process.env.TG_POS_DATA_DIR, 'tts_cache')
    : path.join(process.cwd(), 'data', 'tts_cache');
  return path.join(dir, `${hash}.wav`);
}

function readDiskCache(cacheKey: string): { audioBase64: string; mimeType: string } | null {
  try {
    const filePath = getDiskCachePath(cacheKey);
    if (!fs.existsSync(filePath)) return null;
    const buf = fs.readFileSync(filePath);
    if (buf.length < 44) return null;
    return { audioBase64: buf.toString('base64'), mimeType: 'audio/wav' };
  } catch {
    return null;
  }
}

const MAX_TTS_DISK_CACHE_FILES = 200;

function writeDiskCache(cacheKey: string, audioBase64: string, mimeType: string): void {
  if (!/wav/i.test(mimeType)) return;
  try {
    const filePath = getDiskCachePath(cacheKey);
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const entries = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.wav'))
      .map((f) => {
        const p = path.join(dir, f);
        try {
          return { p, mtime: fs.statSync(p).mtimeMs };
        } catch {
          return { p, mtime: 0 };
        }
      });
    if (entries.length >= MAX_TTS_DISK_CACHE_FILES) {
      entries.sort((a, b) => a.mtime - b.mtime);
      const excess = entries.length - MAX_TTS_DISK_CACHE_FILES + 1;
      for (let i = 0; i < excess; i++) {
        try {
          fs.unlinkSync(entries[i].p);
        } catch {
          // ignore
        }
      }
    }
    fs.writeFileSync(filePath, Buffer.from(audioBase64, 'base64'));
  } catch {
    // non-fatal disk cache failure
  }
}

async function synthesizeViaTtsModel(
  ttsAi: GoogleGenAI,
  model: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts',
  cleanText: string,
  voiceName: string
): Promise<{ audioBase64: string; mimeType: string } | null> {
  const resp = await ttsAi.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: cleanText,
            speechMetadata: {
              style: 'Warm, clear, friendly Turkish retail store assistant with natural conversational tone',
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });

  const parts = resp.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p) => p?.inlineData?.data)?.inlineData;
  if (!audioPart?.data) return null;

  let mimeType = audioPart.mimeType || 'audio/wav';
  let audioBase64 = audioPart.data;
  if (/^audio\/(l16|pcm)/i.test(mimeType)) {
    audioBase64 = wrapRawPcmBufferAsWavBase64(Buffer.from(audioPart.data, 'base64'));
    mimeType = 'audio/wav';
  }
  return { audioBase64, mimeType };
}

async function synthesizeViaLiveAudio(
  liveAi: GoogleGenAI,
  cleanText: string,
  voiceName: string
): Promise<{ audioBase64: string; mimeType: string } | null> {
  return new Promise((resolve, reject) => {
    const pcmChunks: Buffer[] = [];
    let settled = false;
    let sessionRef: any = null;

    const cleanup = () => {
      try {
        sessionRef?.close?.();
      } catch {
        // ignore
      }
    };

    const finishSuccess = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      if (pcmChunks.length === 0) {
        resolve(null);
        return;
      }
      const audioBase64 = wrapRawPcmBufferAsWavBase64(Buffer.concat(pcmChunks), 24000, 1, 16);
      resolve({ audioBase64, mimeType: 'audio/wav' });
    };

    const finishError = (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      reject(err);
    };

    const timer = setTimeout(() => {
      if (pcmChunks.length > 0) {
        finishSuccess();
      } else {
        finishError(new Error('Live audio timeout'));
      }
    }, 12000);

    liveAi.live
      .connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction:
            'Sen TG POS sesli asistanısın. Gönderilen Türkçe cümleyi hiçbir kelime eklemeden, yorum yapmadan, birebir ve sıcak bir mağaza danışmanı tonuyla seslendir.',
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const parts = message.serverContent?.modelTurn?.parts ?? [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                pcmChunks.push(Buffer.from(part.inlineData.data, 'base64'));
              }
            }
            if (message.serverContent?.turnComplete || message.serverContent?.generationComplete) {
              finishSuccess();
            }
          },
          onerror: (err: any) => {
            finishError(err);
          },
          onclose: () => {
            if (!settled) {
              if (pcmChunks.length > 0) finishSuccess();
              else finishError(new Error('Live audio session closed early'));
            }
          },
        },
      })
      .then((session) => {
        sessionRef = session;
        if (settled) {
          cleanup();
          return;
        }
        session.sendRealtimeInput({
          text: `Şu metni birebir seslendir: ${cleanText}`,
        });
      })
      .catch(finishError);
  });
}

export interface VoiceSynthesisResult {
  ok: boolean;
  engine: 'gemini_tts' | 'gemini_live_audio';
  audioBase64?: string;
  mimeType?: string;
  statusCode?: number;
  errorCode?: string;
  error?: string;
}

export async function synthesizeAssistantVoice(
  rawText: string,
  voiceName = 'Kore'
): Promise<VoiceSynthesisResult> {
  const cleanText = rawText.replace(/\s+/g, ' ').trim().slice(0, 320);
  if (!cleanText) {
    return {
      ok: false,
      engine: 'gemini_tts',
      statusCode: 400,
      errorCode: 'EMPTY_TEXT',
      error: 'Seslendirilecek metin boş olamaz.',
    };
  }

  const aiClient = getV1BetaAiClient();
  if (!aiClient) {
    return {
      ok: false,
      engine: 'gemini_tts',
      statusCode: 503,
      errorCode: 'MISSING_API_KEY',
      error: 'Yapay zekâ sesi için Settings > Secrets bölümünden Gemini API anahtarı seçilmelidir.',
    };
  }

  const cacheKey = `${voiceName}:${cleanText}`;
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    return {
      ok: true,
      engine: 'gemini_tts',
      audioBase64: cached.audioBase64,
      mimeType: cached.mimeType,
    };
  }

  const diskCached = readDiskCache(cacheKey);
  if (diskCached) {
    ttsCache.set(cacheKey, diskCached);
    return {
      ok: true,
      engine: 'gemini_tts',
      audioBase64: diskCached.audioBase64,
      mimeType: diskCached.mimeType,
    };
  }

  const existingInFlight = inFlightTts.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const work = (async (): Promise<VoiceSynthesisResult> => {
    let lastError: any = null;
    const now = Date.now();
    const ttsModels: ('gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts')[] = [
      'gemini-3.8-flash-lite-tts',
      'gemini-3.8-flash-tts',
    ];

    for (const model of ttsModels) {
      const blockedUntil = modelCooldownUntil.get(model) || 0;
      if (blockedUntil > now) {
        continue;
      }
      try {
        const res = await synthesizeViaTtsModel(aiClient, model, cleanText, voiceName);
        if (res?.audioBase64) {
          if (ttsCache.size >= 60) {
            const oldestKey = ttsCache.keys().next().value;
            if (oldestKey) ttsCache.delete(oldestKey);
          }
          ttsCache.set(cacheKey, res);
          writeDiskCache(cacheKey, res.audioBase64, res.mimeType);
          return {
            ok: true,
            engine: 'gemini_tts',
            audioBase64: res.audioBase64,
            mimeType: res.mimeType,
          };
        }
      } catch (err: any) {
        lastError = err;
        const code = Number(err?.status || err?.statusCode || 0);
        if (code === 429) {
          modelCooldownUntil.set(model, Date.now() + 15 * 60 * 1000);
        }
        // Stop immediately on invalid/unauthorized key; otherwise try next Gemini voice model
        if (code === 400 || code === 403) break;
      }
    }

    // Native Gemini 4 Live audio synthesis when standard TTS model quota is exhausted
    if (Number(lastError?.status || lastError?.statusCode || 0) !== 400 && Number(lastError?.status || lastError?.statusCode || 0) !== 403) {
      try {
        const liveRes = await synthesizeViaLiveAudio(aiClient, cleanText, voiceName);
        if (liveRes?.audioBase64) {
          if (ttsCache.size >= 60) {
            const oldestKey = ttsCache.keys().next().value;
            if (oldestKey) ttsCache.delete(oldestKey);
          }
          ttsCache.set(cacheKey, liveRes);
          writeDiskCache(cacheKey, liveRes.audioBase64, liveRes.mimeType);
          return {
            ok: true,
            engine: 'gemini_live_audio',
            audioBase64: liveRes.audioBase64,
            mimeType: liveRes.mimeType,
          };
        }
      } catch (liveErr: any) {
        lastError = liveErr;
      }
    }

    const statusCode = Number(lastError?.status || lastError?.statusCode || 502);
    const rawMessage = String(lastError?.message || 'Gemini AI TTS hatası');
    console.warn('[TG AI TTS Warning]', statusCode, rawMessage.slice(0, 220));
    const errorCode =
      statusCode === 400
        ? 'API_KEY_INVALID'
        : statusCode === 403
        ? 'PERMISSION_DENIED'
        : statusCode === 429
        ? 'RESOURCE_EXHAUSTED'
        : 'TTS_UPSTREAM_ERROR';
    return {
      ok: false,
      engine: 'gemini_tts',
      statusCode: statusCode >= 400 && statusCode < 600 ? statusCode : 502,
      errorCode,
      error:
        statusCode === 400 || statusCode === 403
          ? 'Gemini API anahtarı geçersiz veya yetkisiz. Lütfen Settings > Secrets bölümünden anahtarı kontrol edin.'
          : statusCode === 429
          ? 'Gemini AI ses kotası doldu. Kesintisiz yapay zekâ sesi için Settings > Secrets bölümünden faturalandırmalı bir API anahtarı seçebilirsiniz.'
          : 'Gemini AI ses servisi şu anda yanıt veremedi.',
    };
  })();

  inFlightTts.set(cacheKey, work);
  try {
    return await work;
  } finally {
    inFlightTts.delete(cacheKey);
  }
}

export interface AssistantChatResponse extends AssistantInsightResult {
  actionRoute?: string | null;
}

function inferNavigationRoute(question: string): string | null {
  const q = question.toLowerCase();
  if (q.includes('donanım') || q.includes('yazıcı') || q.includes('terazi') || q.includes('ötc') || q.includes('ökc') || q.includes('yazar kasa')) {
    return 'settings_hardware';
  }
  if (q.includes('satış ekran') || q.includes('kasa')) return 'pos';
  if (q.includes('ürün ekle') || q.includes('yeni ürün')) return 'add_product';
  if (q.includes('ürün list') || q.includes('stok')) return 'product_list';
  if (q.includes('z rapor')) return 'z_report';
  if (q.includes('ciro')) return 'revenue_report';
  if (q.includes('rapor')) return 'sales_report';
  if (q.includes('etiket') || q.includes('barkod')) return 'print_label';
  if (q.includes('scraper') || q.includes('katalog')) return 'smart_scraper';
  if (q.includes('ayar')) return 'settings';
  return null;
}

export async function askPosAssistantChat(options: {
  question: string;
  businessId?: string;
  currentScreen?: string;
  isAuthenticated?: boolean;
}): Promise<AssistantChatResponse> {
  const q = options.question.trim();
  const route = inferNavigationRoute(q);

  if (!options.isAuthenticated) {
    const qLower = q.toLowerCase();
    let answer =
      'Kurulum sihirbazından faaliyet gösterdiğiniz sektörü (22 sektör arasından tekli veya hibrit) seçebilir, ardından işletme bilgilerinizi ve yönetici şifrenizi belirleyerek kasa ekranını hemen açabilirsiniz.';
    if (qLower.includes('donanım') || qLower.includes('terazi') || qLower.includes('yazar kasa') || qLower.includes('yazıcı')) {
      answer =
        'Kurulum tamamlandıktan sonra Ayarlar > Evrensel Donanım Merkezi ekranından "AI ile Donanımı Tara & Otomatik Kur" butonuna basarak ÖKC, terazi, yazıcı ve barkod okuyucularınızı saniyeler içinde tanıtabilirsiniz.';
    } else if (qLower.includes('sektör')) {
      answer =
        'Market, Manav, Kasap, Kafe, Elektronik, Giyim, Eczane, Kozmetik ve Parfümeri dahil 22 sektörün tamamı desteklenir. Birden fazla alanda çalışıyorsanız Hibrit İşletme modunu açabilirsiniz.';
    }
    return {
      answer,
      aiEngineUsed: 'sqlite_analytics',
      highlights: [
        { label: 'Durum', value: 'Kurulum Hazır', severity: 'info' },
        { label: 'Sektör', value: '22 Sektör Aktif', severity: 'info' },
      ],
      suggestedActions: [],
      actionRoute: route,
    };
  }

  const insight = await askBusinessAssistant(q, options.businessId || 'biz-default');
  return {
    ...insight,
    actionRoute: route,
  };
}

export const PUBLIC_HELPER_PHRASES = {
  login_greeting:
    'Hoş geldiniz! Müşteri girişi için kullanıcı adınızı, şifrenizi ve lisans anahtarınızı girin. İşletme adı alanı isteğe bağlıdır. Takıldığınız yerde bana sorabilirsiniz.',
  register_greeting:
    'Hoş geldiniz! İlk kez giriş yapıyorsanız işletme adınızı, kullanıcı adınızı, şifrenizi ve lisans anahtarınızı girerek hesabınızı hemen oluşturabilirsiniz. Yardım için bana sorabilirsiniz.',
  welcome_greeting:
    "Hoş geldin! Ben TG AI asistanın. İşletme kurulum adımlarını beraber kolayca yapalım; başlamak için 'Kuruluma Başla' butonuna basabilirsin.",
  faq_business_name:
    'İşletme Adı alanı isteğe bağlıdır. Tek şube kullanıyorsanız boş bırakabilirsiniz; birden fazla işletmeniz varsa kendi işletme adınızı (örneğin Yılmaz Market) yazarak giriş yapabilirsiniz.',
  faq_license_key:
    'Lisans anahtarınız TGPOS-XXXX-XXXX-XXXX-XXXX biçimindedir. Satın alma sonrası size verilen anahtarı eksiksiz yapıştırın. Hata alırsanız anahtarı kopyalarken başında veya sonunda boşluk olmadığından emin olun.',
  faq_password_lock:
    '5 kez hatalı şifre girildiğinde güvenlik için hesap 15 dakika kilitlenir. Şifrenizi unuttuysanız veya kilidi hemen açtırmak istiyorsanız teknik destek yöneticiniz uzaktan panelden şifrenizi sıfırlayıp kilidi açabilir.',
  faq_first_register:
    'Hesabınız henüz yoksa "İlk Kayıt & Aktivasyon" sekmesine geçip kullanıcı adınızı, şifrenizi (en az 6 karakter) ve lisans anahtarınızı girerek mağazanızı saniyeler içinde açabilirsiniz.',
  faq_server_url:
    'Android veya harici Windows cihazdan bağlanıyorsanız formun üstündeki "Sunucu Bağlantısı" bölümüne merkezi sunucu adresini yazıp Test Et ve Kaydet butonuna basın.',
  faq_default:
    'Giriş için Kullanıcı Adı, Şifre ve TGPOS lisans anahtarınızı girmeniz yeterlidir. İşletme Adı isteğe bağlıdır. Yeni müşteriyseniz üstteki "İlk Kayıt" bölümünden hesabınızı oluşturabilir veya destek yöneticinizden yardım isteyebilirsiniz.',
} as const;

export type PublicHelperPhraseKey = keyof typeof PUBLIC_HELPER_PHRASES;

let prewarmStarted = false;
export function prewarmCoreAssistantVoices(): void {
  if (prewarmStarted) return;
  prewarmStarted = true;
  if (!getV1BetaAiClient()) return;

  const coreKeys: PublicHelperPhraseKey[] = [
    'login_greeting',
    'register_greeting',
    'welcome_greeting',
  ];

  // Warm sequentially in the background so startup never blocks or bursts API quota
  void (async () => {
    for (const key of coreKeys) {
      try {
        await synthesizeAssistantVoice(PUBLIC_HELPER_PHRASES[key], 'Kore');
      } catch {
        break;
      }
    }
  })();
}

