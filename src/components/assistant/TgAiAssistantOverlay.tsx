import React, { useEffect, useRef, useState } from 'react';
import {
  EyeOff,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  Navigation,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  assistantEventBus,
  AssistantAnimState,
  AssistantBubbleMessage,
  AssistantPrefs,
} from '../../services/assistantEventBus';
import { apiFetch } from '../../services/apiClient';
import { audioService } from '../../services/audioService';
import { TgAiAssistant3D } from './TgAiAssistant3D';

interface TgAiAssistantOverlayProps {
  activeContext: string;
  onNavigate?: (target: string) => void;
  mode?: 'pos' | 'auth_helper';
  isFirstRegister?: boolean;
  avoidSidebar?: boolean;
}

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actionRoute?: string;
}

const ROUTE_LABELS: Record<string, string> = {
  pos: 'Satış Ekranına Git',
  add_product: 'Ürün Ekle Ekranına Git',
  product_list: 'Ürün & Stok Listesini Aç',
  z_report: 'Gün Sonu Z Raporunu Aç',
  settings_hardware: 'Donanım & AI Kurulumunu Aç',
  smart_scraper: 'Ayarlar › Smart Scraper Aç',
  business_ops: 'Ayarlar › AI Yönetimi Aç',
};

const QUICK_PROMPTS = [
  'Nasıl hızlı satış ve fiş keserim?',
  'Yazıcı, terazi veya ÖKC nasıl kurulur?',
  'Azalan stokları nereden görürüm?',
  'Günlük Z raporunu nasıl alırım?',
];

const AUTH_HELPER_QUICK_PROMPTS = [
  'İşletme adı nedir, boş bırakabilir miyim?',
  'Lisans anahtarımı nereye yazacağım?',
  'Şifremi unuttum veya hesap kilitlendi',
  'Android veya Windows sunucuya nasıl bağlanırım?',
];

export const TgAiAssistantOverlay: React.FC<TgAiAssistantOverlayProps> = ({
  activeContext,
  onNavigate,
  mode = 'pos',
  isFirstRegister = false,
  avoidSidebar = false,
}) => {
  const isAuthHelper = mode === 'auth_helper';
  const anchorPosClass = avoidSidebar
    ? 'bottom-3 left-3 md:left-[108px]'
    : 'bottom-3 left-3';
  const [snap, setSnap] = useState<{
    prefs: AssistantPrefs;
    bubble: AssistantBubbleMessage | null;
    animState: AssistantAnimState;
    isSpeaking: boolean;
    voiceError: string | null;
    needsUserGesture: boolean;
  }>(() => assistantEventBus.getSnapshot());

  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [hasArrived, setHasArrived] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [sending, setSending] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [messages, setMessages] = useState<ChatEntry[]>([
    {
      id: 'init-1',
      role: 'assistant',
      text: "Hoş geldin! Ben TG AI asistanın. İşletme kurulumunda ve günlük satışlarda sana adım adım yardımcı olmak için buradayım.",
    },
  ]);

  const recognitionRef = useRef<any>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unsub = assistantEventBus.subscribe(() => {
      setSnap(assistantEventBus.getSnapshot());
    });
    setSnap(assistantEventBus.getSnapshot());
    return unsub;
  }, []);

  useEffect(() => {
    if (isAuthHelper) {
      assistantEventBus.triggerLoginHelperGreeting(isFirstRegister);
    }
  }, [isAuthHelper, isFirstRegister]);

  // Ensure she finishes walking forward from the distance, then opens her mouth and greets the customer
  useEffect(() => {
    if (snap.prefs.isHidden) {
      assistantEventBus.notifyEntranceComplete();
      setHasArrived(true);
      return;
    }
    const timer = setTimeout(() => {
      setHasArrived(true);
      assistantEventBus.notifyEntranceComplete();
    }, 3100);
    return () => clearTimeout(timer);
  }, [snap.prefs.isHidden]);

  useEffect(() => {
    if (isPanelOpen) {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isPanelOpen]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || sending) return;

    audioService.clickKey();
    setChatInput('');
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: question },
    ]);

    if (isAuthHelper) {
      const localAnswer = assistantEventBus.answerLoginHelperLocal(question);
      assistantEventBus.setAnimState('talking', 3500);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-local-${Date.now()}`,
          role: 'assistant',
          text: localAnswer.text,
        },
      ]);
      if (snap.prefs.voiceEnabled) {
        assistantEventBus.speakText(localAnswer.text, false, localAnswer.phraseKey).catch(() => {});
      }
      return;
    }

    setSending(true);
    assistantEventBus.setAnimState('talking', 5000);

    try {
      const resp = await apiFetch('/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ question, activeContext }),
      });

      if (resp.ok) {
        const data = (await resp.json()) as {
          answer: string;
          actionRoute?: string;
        };
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: data.answer,
            actionRoute: data.actionRoute,
          },
        ]);
        if (snap.prefs.voiceEnabled) {
          assistantEventBus.speakText(data.answer, false).catch(() => {});
        }
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-err-${Date.now()}`,
            role: 'assistant',
            text: 'Şu anda yanıt hazırlanırken kısa bir kesinti oluştu. Donanım veya satış menülerini doğrudan kullanabilirsin.',
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-off-${Date.now()}`,
          role: 'assistant',
          text: 'Çevrimdışı modda çalışıyorsun; yerel kasa, stok ve donanım işlemleri sorunsuz devam eder.',
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const toggleVoiceInput = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMessages((prev) => [
        ...prev,
        {
          id: `mic-nosup-${Date.now()}`,
          role: 'assistant',
          text: 'Bu tarayıcıda sesli komut dinleme desteklenmiyor. Sorunu yazılı olarak sorabilirsin.',
        },
      ]);
      return;
    }

    if (isListening) {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
      setIsListening(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'tr-TR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev: any) => {
        const transcript = ev?.results?.[0]?.[0]?.transcript;
        if (transcript) {
          sendQuestion(transcript);
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
      audioService.clickKey();
    } catch {
      setIsListening(false);
    }
  };

  if (snap.prefs.isHidden) {
    return (
      <div className={`fixed ${anchorPosClass} z-40`}>
        <button
          type="button"
          data-testid="tg-assistant-restore-btn"
          onClick={() => {
            audioService.clickKey();
            assistantEventBus.updatePrefs({ isHidden: false });
          }}
          className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 shadow-[0_10px_24px_rgba(15,23,42,0.2)] text-xs font-extrabold flex items-center gap-2 cursor-pointer"
        >
          <MessageCircle className="w-4 h-4 text-sky-600" />
          <span>TG AI Asistan</span>
        </button>
      </div>
    );
  }

  const showBubble =
    Boolean(snap.bubble) &&
    (!snap.prefs.bubblesDisabled ||
      snap.bubble?.category === 'welcome' ||
      snap.bubble?.category === 'wizard');

  const isHeadBubbleOpen = hasArrived && ((showBubble && Boolean(snap.bubble)) || isPanelOpen);

  return (
    <div
      className={`fixed ${anchorPosClass} ${
        hasArrived ? 'z-40' : 'z-10'
      } flex flex-col items-start gap-0 pointer-events-none select-none`}
    >
      {/* Head-Anchored White Speech Bubble directly above the character's head */}
      {isHeadBubbleOpen && (
        <div
          className="tg-ai-bubble-pop pointer-events-auto relative w-[308px] sm:w-[338px] max-w-[calc(100vw-24px)] ml-1 mb-2.5 bg-white text-slate-900 border border-sky-300/80 rounded-2xl shadow-[0_14px_40px_rgba(14,165,233,0.28)] transition-all duration-200"
        >
          {/* Compact White Header inside Speech Bubble */}
          <div className="px-3.5 py-2 border-b border-slate-100 flex items-center justify-between gap-2 rounded-t-2xl bg-slate-50/80">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  snap.isSpeaking ? 'bg-emerald-500 animate-pulse' : 'bg-sky-500'
                }`}
              />
              <span className="text-[11px] font-extrabold text-slate-900 tracking-tight truncate">
                TG AI Asistan
              </span>
              {snap.isSpeaking && (
                <span className="text-[10px] font-semibold text-sky-600 truncate">
                  Konuşuyor...
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  audioService.clickKey();
                  assistantEventBus.updatePrefs({ voiceEnabled: !snap.prefs.voiceEnabled });
                }}
                title={snap.prefs.voiceEnabled ? 'Asistan Sesini Kapat' : 'Asistan Sesini Aç'}
                className="p-1 rounded-md hover:bg-slate-200/70 text-slate-600 hover:text-sky-700 cursor-pointer transition-colors"
              >
                {snap.prefs.voiceEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-sky-600" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>
              <button
                type="button"
                data-testid="tg-assistant-hide-btn"
                onClick={() => {
                  audioService.clickKey();
                  setIsPanelOpen(false);
                  assistantEventBus.updatePrefs({ isHidden: true });
                }}
                title="Asistanı Küçült"
                className="p-1 rounded-md hover:bg-slate-200/70 text-slate-500 hover:text-amber-700 cursor-pointer transition-colors"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="tg-assistant-bubble-close"
                onClick={() => {
                  audioService.clickKey();
                  setIsPanelOpen(false);
                  assistantEventBus.dismissBubble();
                }}
                title="Balonu Kapat"
                className="p-1 rounded-md hover:bg-slate-200/70 text-slate-500 hover:text-slate-900 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Active Guided / Contextual Message */}
          {showBubble && snap.bubble && (
            <div data-testid="tg-assistant-bubble" className="px-3.5 pt-2.5 pb-2.5 space-y-2">
              <p className="text-[13px] leading-snug text-slate-800 font-medium">
                {snap.bubble.text}
              </p>
              {snap.voiceError && (
                <p className="text-[11px] leading-snug text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                  {snap.voiceError}
                </p>
              )}
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    audioService.clickKey();
                    assistantEventBus.speakText(snap.bubble!.text, true).catch(() => {});
                  }}
                  className={`text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    snap.needsUserGesture
                      ? 'px-2 py-0.5 rounded-md bg-sky-600 text-white hover:bg-sky-700 animate-pulse'
                      : 'text-sky-700 hover:text-sky-800'
                  }`}
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{snap.needsUserGesture ? 'Sesi Başlat' : 'Tekrar Dinle'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    audioService.clickKey();
                    setIsPanelOpen((prev) => !prev);
                  }}
                  className="text-[11px] font-bold text-slate-700 hover:text-sky-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{isPanelOpen ? 'Sohbeti Gizle' : 'Soru Sor'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Inline Expandable Q&A Drawer inside the SAME White Speech Bubble */}
          {isPanelOpen && (
            <div
              data-testid="tg-assistant-panel"
              className="border-t border-slate-200 bg-slate-50/70 rounded-b-2xl flex flex-col"
            >
              {/* Chat Thread */}
              <div className="px-3 py-2.5 space-y-2 max-h-44 overflow-y-auto">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] px-2.5 py-1.5 rounded-xl text-xs leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-sky-600 text-white font-semibold'
                          : 'bg-white border border-slate-200 text-slate-800'
                      }`}
                    >
                      {m.text}
                    </div>
                    {m.actionRoute && onNavigate && (
                      <button
                        type="button"
                        onClick={() => {
                          audioService.clickKey();
                          onNavigate(m.actionRoute!);
                        }}
                        className="mt-1 px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Navigation className="w-3 h-3" />
                        <span>{ROUTE_LABELS[m.actionRoute] || 'İlgili Ekrana Git'}</span>
                      </button>
                    )}
                  </div>
                ))}
                {sending && (
                  <div className="text-[11px] font-semibold text-sky-700">
                    TG AI yanıt hazırlıyor...
                  </div>
                )}
                <div ref={chatBottomRef} />
              </div>

              {/* Quick Prompts */}
              <div className="px-3 py-1.5 border-t border-slate-200/80 flex flex-wrap gap-1 bg-white">
                {(isAuthHelper ? AUTH_HELPER_QUICK_PROMPTS : QUICK_PROMPTS).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendQuestion(q)}
                    className="px-2 py-1 rounded-md bg-slate-100 hover:bg-sky-50 border border-slate-200 text-[10px] text-slate-700 font-semibold cursor-pointer text-left transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Input + tr-TR Mic + Send */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendQuestion(chatInput);
                }}
                className="p-2 border-t border-slate-200 flex items-center gap-1.5 bg-white"
              >
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  title={isListening ? 'Dinlemeyi Durdur' : 'Sesle Sor'}
                  className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                    isListening
                      ? 'bg-red-600 border-red-500 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-sky-700'
                  }`}
                >
                  {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                </button>
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Sorunu yaz veya mikrofonla sor..."
                  className="flex-1 min-w-0 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-500 focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={sending || !chatInput.trim()}
                  className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>

              {/* Footer Preference Toggle inside White Bubble */}
              <div className="px-3 py-1.5 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500 rounded-b-2xl bg-slate-50">
                <button
                  type="button"
                  onClick={() => {
                    audioService.clickKey();
                    assistantEventBus.updatePrefs({
                      bubblesDisabled: !snap.prefs.bubblesDisabled,
                    });
                  }}
                  className="hover:text-slate-900 font-semibold cursor-pointer"
                >
                  {snap.prefs.bubblesDisabled
                    ? 'Ekran İpuçlarını Aç'
                    : 'Bilgi Baloncuklarını Kapat'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    audioService.clickKey();
                    setIsPanelOpen(false);
                    assistantEventBus.updatePrefs({ isHidden: true });
                  }}
                  className="inline-flex items-center gap-1 hover:text-amber-700 font-semibold cursor-pointer"
                >
                  <EyeOff className="w-3 h-3" />
                  <span>Asistanı Gizle</span>
                </button>
              </div>
            </div>
          )}

          {/* Pointed Speech Tail Aimed Directly Down at the Character's Head */}
          <svg
            aria-hidden="true"
            width="22"
            height="12"
            viewBox="0 0 22 12"
            className="absolute -bottom-[11px] left-[118px] pointer-events-none drop-shadow-[0_4px_4px_rgba(15,23,42,0.08)]"
          >
            <path d="M0 0 L22 0 L11 11 Z" fill="#ffffff" />
            <path
              d="M0.5 0 L11 11 L21.5 0"
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      )}

      {/* Box-Free Directly Floating Larger TG POS Corporate Presenter walking out from behind the window */}
      <div
        onAnimationEnd={(e) => {
          if (
            e.target === e.currentTarget &&
            (e.animationName === 'tgAiWalkApproach' || e.animationName === 'tgAiWalkFromSidebar') &&
            !hasArrived
          ) {
            setHasArrived(true);
            assistantEventBus.notifyEntranceComplete();
          }
        }}
        className={`pointer-events-auto group relative flex items-end justify-center w-[238px] h-[310px] sm:w-[292px] sm:h-[382px] lg:w-[326px] lg:h-[426px] pl-1 overflow-visible ${
          hasArrived ? '' : avoidSidebar ? 'tg-ai-walk-from-sidebar' : 'tg-ai-walk-approach'
        }`}
      >
        {/* Micro floating controls ONLY when head speech bubble is closed */}
        {!isHeadBubbleOpen && (
          <div className="absolute top-1 left-1 z-30 flex items-center gap-1 opacity-85 group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                audioService.clickKey();
                setIsPanelOpen(true);
              }}
              title="Soru Sor / Balonu Aç"
              className="p-1.5 rounded-full bg-white hover:bg-sky-50 text-sky-700 border border-slate-200 cursor-pointer shadow-md"
            >
              <MessageCircle className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                audioService.clickKey();
                assistantEventBus.updatePrefs({ voiceEnabled: !snap.prefs.voiceEnabled });
              }}
              title={snap.prefs.voiceEnabled ? 'Sesi Kapat' : 'Sesi Aç'}
              className="p-1.5 rounded-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 cursor-pointer shadow-md"
            >
              {snap.prefs.voiceEnabled ? (
                <Volume2 className="w-3 h-3 text-sky-600" />
              ) : (
                <VolumeX className="w-3 h-3 text-slate-400" />
              )}
            </button>
            <button
              type="button"
              data-testid="tg-assistant-hide-btn"
              onClick={(e) => {
                e.stopPropagation();
                audioService.clickKey();
                setIsPanelOpen(false);
                assistantEventBus.updatePrefs({ isHidden: true });
              }}
              title="Asistanı Küçült"
              className="p-1.5 rounded-full bg-white hover:bg-amber-50 text-slate-600 hover:text-amber-700 border border-slate-200 cursor-pointer shadow-md"
            >
              <EyeOff className="w-3 h-3" />
            </button>
          </div>
        )}

        <TgAiAssistant3D
          animState={snap.animState}
          isSpeaking={snap.isSpeaking}
          isWalking={!hasArrived}
          characterModel="model2"
          onClick={() => {
            audioService.clickKey();
            setIsPanelOpen((prev) => !prev);
          }}
          className="w-full h-full"
        />
      </div>
    </div>
  );
};
