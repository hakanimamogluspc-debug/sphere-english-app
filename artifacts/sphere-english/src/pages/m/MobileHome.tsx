import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { API } from "@/lib/api-url";
import { useAuth } from "@/hooks/use-auth";
import {
  StatRow, FocusCard, BusinessCard, TabBar, Button,
  PullToRefresh, SwipeableCard,
  colors, fonts, radius,
  type TabKey, type BusinessCardData,
} from "@/components/mobile";
import { ArrowRight, Volume2 } from "lucide-react";
import MobileGuidedJourneyCard from "@/components/journey/MobileGuidedJourneyCard";
import MyBooksCard from "@/components/mobile/MyBooksCard";
import MyHomeworkCard from "@/components/mobile/MyHomeworkCard";

/**
 * Mobil Ana Sayfa — /m/anasayfa
 *
 * TabBar + üst hero (selam + stat row) + FocusCard (bugünkü görev) +
 * günün iş kartı önizleme.
 *
 * Veri: /student/today-task + /student/streak-status +
 *       /student/business-cards/daily
 */

const TOKEN_KEY = "sphere_token";

async function apiFetch(path: string) {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any)?.error || `HTTP ${res.status}`);
  return data;
}

export default function MobileHome() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();

  const [streak, setStreak] = useState<number>(0);
  const [freezeCount, setFreezeCount] = useState<number>(0);
  const [level, setLevel] = useState<string>("—");

  const [todayTask, setTodayTask] = useState<any>(null);
  const [businessCards, setBusinessCards] = useState<BusinessCardData[]>([]);
  const [cardIdx, setCardIdx] = useState<number>(0);
  const [favMap, setFavMap] = useState<Record<number, boolean>>({});
  const [wordOfDay, setWordOfDay] = useState<any>(null);

  const loadAll = async () => {
    await Promise.allSettled([
      apiFetch("/student/streak-status").then((r) => {
        setStreak(r.streak ?? 0);
        setFreezeCount(r.freeze_count ?? 0);
      }),
      apiFetch("/student/today-task").then((r) => setTodayTask(r.task ?? null)),
      apiFetch("/student/business-cards/daily").then((r) => {
        setBusinessCards(r.cards ?? []);
        const favs: Record<number, boolean> = {};
        (r.cards ?? []).forEach((c: any) => { favs[c.id] = !!c.favorited; });
        setFavMap(favs);
      }),
      apiFetch("/word-of-day/today")
        .then((r) => setWordOfDay(r.word ?? null))
        .catch(() => setWordOfDay(null)),
    ]);
  };

  const speakWord = async (text: string) => {
    // 1. Capacitor TextToSpeech plugin (native Android TTS) — en güvenilir
    try {
      const cap = (window as any).Capacitor;
      if (cap?.Plugins?.TextToSpeech) {
        try { await cap.Plugins.TextToSpeech.stop(); } catch {}
        await cap.Plugins.TextToSpeech.speak({
          text,
          lang: "en-US",
          rate: 1.0,
          pitch: 1.0,
          volume: 1.0,
          category: "ambient",
        });
        return;
      }
    } catch (e) { console.warn("[TTS] native fail:", e); }

    // 2. Web Speech API
    if ("speechSynthesis" in window && "SpeechSynthesisUtterance" in window) {
      try {
        const synth = window.speechSynthesis;
        synth.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "en-US";
        u.rate = 0.9;
        const voices = synth.getVoices();
        const enVoice = voices.find(v => v.lang.startsWith("en"));
        if (enVoice) u.voice = enVoice;
        synth.speak(u);
        return;
      } catch (e) { console.warn("[TTS] web speech fail:", e); }
    }

    // 3. Fallback: Google Translate TTS
    try {
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=${encodeURIComponent(text)}`;
      const audio = new Audio(url);
      audio.crossOrigin = "anonymous";
      await audio.play();
    } catch (e) { console.warn("[TTS] google fail:", e); }
  };

  useEffect(() => { loadAll().catch(() => {}); }, []);

  useEffect(() => {
    if (user?.currentLevel) setLevel(user.currentLevel);
  }, [user]);

  const currentCard = businessCards[cardIdx] ?? null;

  const toggleFav = async () => {
    if (!currentCard) return;
    const newVal = !favMap[currentCard.id];
    setFavMap((m) => ({ ...m, [currentCard.id]: newVal }));
    try {
      const token = localStorage.getItem(TOKEN_KEY);
      await fetch(`${API}/student/business-cards/${currentCard.id}/favorite`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {}
  };

  const handleTab = (t: TabKey) => {
    if (t === "home") setLocation("/m/anasayfa");
    else if (t === "practice") setLocation("/m/pratik");
    else if (t === "library") setLocation("/m/kutuphane");
    else if (t === "rewards") setLocation("/m/kazanim");
    else if (t === "profile") setLocation("/m/profil");
  };

  const firstName = (user?.firstName || "Merhaba").split(" ")[0];
  const initial = firstName[0]?.toUpperCase() ?? "H";

  const now = new Date();
  const dateStr = now.toLocaleDateString("tr-TR", {
    weekday: "long", day: "numeric", month: "long",
  });

  const goNext = () => setCardIdx((i) => Math.min(businessCards.length - 1, i + 1));
  const goPrev = () => setCardIdx((i) => Math.max(0, i - 1));

  return (
    <div style={{
      minHeight: "100dvh",
      background: colors.white,
      paddingTop: "env(safe-area-inset-top, 0px)",
      paddingBottom: "calc(88px + env(safe-area-inset-bottom, 0px))",
    }}>
     <PullToRefresh onRefresh={loadAll}>
      {/* HERO */}
      <div style={{ padding: "24px 20px 8px" }}>
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "center",
          marginBottom: 20,
        }}>
          <div>
            <div style={{
              fontFamily: fonts.heading,
              fontWeight: 800,
              fontSize: 24,
              letterSpacing: "-0.02em",
              color: colors.navy,
              lineHeight: 1.1,
            }}>
              Merhaba,<br/>
              <span style={{ position: "relative", display: "inline-block" }}>
                {firstName}
                <span style={{
                  position: "absolute",
                  left: 0, right: 0, bottom: 2,
                  height: 8, background: colors.turq,
                  opacity: 0.9, zIndex: -1,
                }} />
              </span>.
            </div>
            <div style={{
              fontSize: 12,
              color: colors.neutral,
              marginTop: 4,
              textTransform: "capitalize",
            }}>
              {dateStr}
            </div>
          </div>
          <div style={{
            width: 44, height: 44, borderRadius: 14,
            background: colors.brand, color: colors.white,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontFamily: fonts.heading, fontWeight: 800, fontSize: 18,
          }}>
            {initial}
          </div>
        </div>

        <StatRow
          stats={[
            { label: "Seri", value: streak, unit: "gün" },
            { label: "Seviye", value: level },
            { label: "Freeze", value: String(freezeCount).padStart(2, "0") },
          ]}
        />

        {/* Focus Card - bugünkü görev */}
        {todayTask ? (
          <FocusCard
            title={todayTask.title || "Bugün için görevin hazır"}
            description={todayTask.description || "5 dakikada tamamla"}
            meta={[
              { label: "Süre", value: (todayTask.duration_min ?? 5) + " dk" },
              { label: "Seviye", value: todayTask.level || level },
              { label: "Modül", value: todayTask.type || "AI" },
            ]}
            ctaText="Başla"
            ctaIcon={<ArrowRight size={18} strokeWidth={2.5} />}
            onCta={() => {
              const href = todayTask.href || "/dashboard";
              window.location.href = href;
            }}
          />
        ) : (
          <FocusCard
            title="Bugün için hazırlanıyor"
            description="Görev yükleniyor…"
            meta={[]}
            ctaText="Devam"
            onCta={() => setLocation("/m/pratik")}
          />
        )}

        {/* Kitaplarım — yalnızca kitabı olan kullanıcıda görünür */}
        <div style={{ marginTop: 14 }}><MyBooksCard /></div>

        {/* Ödevlerim — yalnızca eğitmeni ödev vermiş öğrencide görünür */}
        <MyHomeworkCard />

        {/* 7 Günlük Başlangıç Planı */}
        <MobileGuidedJourneyCard />

        {/* Kelime Tekrarı CTA */}
        <div
          onClick={() => setLocation("/m/pratik/kelime-hub")}
          style={{
            marginTop: 16,
            background: `linear-gradient(135deg, ${colors.brand}, ${colors.turqDeep})`,
            borderRadius: radius.panel,
            padding: "18px 20px",
            display: "flex", alignItems: "center", gap: 12,
            cursor: "pointer", color: colors.onBrand,
          }}
        >
          <div style={{
            width: 44, height: 44, borderRadius: "50%",
            background: "rgba(255,255,255,0.18)",
            display: "flex", alignItems: "center", justifyContent: "center",
            flexShrink: 0,
          }}>
            <span style={{ fontSize: 22 }}>📚</span>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{
              fontFamily: fonts.heading, fontWeight: 800, fontSize: 15,
              letterSpacing: "-0.01em",
            }}>
              Kelime Keşfet & Tekrar Et
            </div>
            <div style={{
              fontFamily: fonts.body, fontSize: 12,
              opacity: 0.9, marginTop: 2,
            }}>
              1400+ kelime · telaffuz · günlük tekrar
            </div>
          </div>
          <ArrowRight size={20} strokeWidth={2.5} />
        </div>

        {/* Bugünün Kelimesi */}
        {wordOfDay && (
          <div style={{
            position: "relative",
            background: colors.white,
            border: `1px solid ${colors.navy100}`,
            borderRadius: radius.panel,
            padding: "16px 18px",
            marginTop: 16, marginBottom: 20,
            overflow: "hidden",
          }}>
            {/* Sol dikey vurgu şeridi */}
            <div style={{
              position: "absolute", left: 0, top: 0, bottom: 0, width: 3,
              background: `linear-gradient(to bottom, ${colors.navy}, ${colors.turq})`,
            }} />

            {/* Kaynak & tarih */}
            <div style={{
              display: "flex", alignItems: "center", gap: 8,
              fontFamily: fonts.heading, fontWeight: 700, fontSize: 10,
              color: colors.neutral, textTransform: "uppercase", letterSpacing: "0.14em",
              marginBottom: 10,
            }}>
              <span style={{ width: 20, height: 1, background: colors.navy100 }} />
              Bugünün Kelimesi
            </div>

            {/* Kelime + fonetik + POS + ses */}
            <div style={{ display: "flex", alignItems: "flex-end", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
              <div style={{
                fontFamily: fonts.heading, fontWeight: 900, fontSize: 32,
                color: colors.navy, letterSpacing: "-0.03em", lineHeight: 1,
              }}>{wordOfDay.word}</div>
              {wordOfDay.phonetic && (
                <div style={{
                  fontStyle: "italic", fontSize: 13, color: colors.neutral,
                  fontWeight: 500,
                }}>/{wordOfDay.phonetic}/</div>
              )}
              {wordOfDay.part_of_speech && (
                <div style={{
                  fontFamily: fonts.heading, fontWeight: 700, fontSize: 9,
                  color: colors.turqDeep,
                  padding: "2px 6px", borderRadius: 4,
                  border: `1px solid ${colors.turq}55`,
                  background: colors.turq + "10",
                  textTransform: "uppercase", letterSpacing: "0.06em",
                }}>{wordOfDay.part_of_speech}</div>
              )}
              <button
                onClick={() => speakWord(wordOfDay.word)}
                aria-label="Dinle"
                style={{
                  marginLeft: "auto",
                  width: 34, height: 34, borderRadius: 17,
                  background: colors.navy50, border: `1px solid ${colors.navy100}`,
                  color: colors.navy, cursor: "pointer",
                  display: "flex", alignItems: "center", justifyContent: "center",
                }}
              >
                <Volume2 size={14} strokeWidth={2.5} />
              </button>
            </div>

            {/* Ayırıcı */}
            <div style={{
              height: 1, background: colors.navy50,
              margin: "12px 0",
            }} />

            {/* TR anlamı + EN definition */}
            {wordOfDay.tr_meaning && (
              <div style={{ marginBottom: 10 }}>
                <div style={{
                  fontFamily: fonts.heading, fontWeight: 800, fontSize: 9,
                  color: "#047857", textTransform: "uppercase", letterSpacing: "0.14em",
                  marginBottom: 4,
                }}>Türkçe</div>
                <div style={{
                  fontSize: 14, color: colors.navy, fontWeight: 600, lineHeight: 1.4,
                }}>{wordOfDay.tr_meaning}</div>
              </div>
            )}
            {wordOfDay.definition_en && (
              <div style={{ marginBottom: 10 }}>
                <div style={{
                  fontFamily: fonts.heading, fontWeight: 800, fontSize: 9,
                  color: colors.neutral, textTransform: "uppercase", letterSpacing: "0.14em",
                  marginBottom: 4,
                }}>Meaning</div>
                <div style={{
                  fontSize: 13, color: colors.navy400, fontStyle: "italic",
                  lineHeight: 1.5,
                }}>{wordOfDay.definition_en}</div>
              </div>
            )}
            {wordOfDay.tr_note && (
              <div style={{
                paddingLeft: 10,
                borderLeft: `2px solid ${colors.navy100}`,
                marginTop: 8,
              }}>
                <div style={{
                  fontFamily: fonts.heading, fontWeight: 800, fontSize: 9,
                  color: colors.neutral, textTransform: "uppercase", letterSpacing: "0.14em",
                  marginBottom: 2,
                }}>Kullanım</div>
                <div style={{
                  fontSize: 12, color: colors.neutral, lineHeight: 1.5,
                }}>{wordOfDay.tr_note}</div>
              </div>
            )}
          </div>
        )}

        {/* Günün iş kartı */}
        {currentCard && (
          <>
            <div style={{
              display: "flex", justifyContent: "space-between", alignItems: "center",
              padding: "8px 0 16px",
            }}>
              <div style={{
                fontFamily: fonts.heading, fontWeight: 700, fontSize: 18,
                color: colors.navy,
              }}>Günün iş kartı</div>
              <button
                onClick={() => setLocation("/m/kutuphane")}
                style={{
                  fontFamily: fonts.heading, fontWeight: 600, fontSize: 12,
                  color: colors.turqDeep, textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  background: "transparent", border: "none", cursor: "pointer",
                }}
              >
                TÜMÜ →
              </button>
            </div>

            <SwipeableCard
              onSwipeLeft={cardIdx < businessCards.length - 1 ? goNext : undefined}
              onSwipeRight={cardIdx > 0 ? goPrev : undefined}
            >
              <BusinessCard
                card={currentCard}
                cardNumber={String(cardIdx + 1).padStart(2, "0")}
                totalCards={businessCards.length}
                isFavorite={favMap[currentCard.id]}
                onToggleFav={toggleFav}
              />
            </SwipeableCard>

            {/* Prev / Next */}
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <Button
                variant="tertiary"
                fullWidth
                disabled={cardIdx === 0}
                onClick={goPrev}
              >
                ← Önceki
              </Button>
              <Button
                variant="primary"
                fullWidth
                disabled={cardIdx >= businessCards.length - 1}
                onClick={goNext}
              >
                Sonraki →
              </Button>
            </div>
            <div style={{
              textAlign: "center", fontSize: 11, color: colors.neutral,
              marginTop: 10, opacity: 0.7,
            }}>← Kaydırarak geç →</div>
          </>
        )}
      </div>
     </PullToRefresh>

      <TabBar active="home" onChange={handleTab} />
    </div>
  );
}
