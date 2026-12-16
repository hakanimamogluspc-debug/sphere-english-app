/**
 * Demo randevusu öncesi kısa ihtiyaç formu (www /demo).
 * Ziyaretçi takvimden önce doldurur; yanıtlar randevuyla birlikte demo_bookings.profile (JSONB) içinde saklanır
 * ve Admin → Demo Randevular'da randevunun yanında görünür.
 *
 * Puan yönü: 1 = çok zorlanıyorum, 5 = çok rahatım. Puanlanmayan durum "işinde karşılaşmıyor" demektir.
 */

export const DEMO_SITUATIONS: Array<{ key: string; label: string }> = [
  { key: "email", label: "E-posta yazma" },
  { key: "phone", label: "Telefon görüşmesi" },
  { key: "video", label: "Video toplantı" },
  { key: "problem", label: "Sorun / gecikme açıklama" },
  { key: "complaint", label: "Şikâyet yönetimi" },
  { key: "negotiation", label: "Pazarlık" },
  { key: "documents", label: "Doküman / sözleşme okuma" },
  { key: "presentation", label: "Sunum" },
  { key: "smalltalk", label: "Small talk" },
];

export const DEMO_SECTORS = [
  "Lojistik / Dış ticaret", "Üretim", "Teknoloji", "Finans", "Sağlık", "Turizm", "Satış / Pazarlama", "Diğer",
];
export const DEMO_FREQUENCIES = [
  "Her gün", "Haftada birkaç kez", "Ayda birkaç kez", "Nadiren", "Henüz kullanmıyorum",
];
export const DEMO_LEVELS = [
  "Başlangıç", "Anlıyorum, konuşamıyorum", "İdare ediyorum", "İyi, akıcılaşmak istiyorum",
];

export interface DemoProfile {
  title: string;
  sector: string;
  frequency: string;
  /** durum anahtarı → 1..5 */
  ratings: Record<string, number>;
  level: string;
  goal: string;
}

const text = (x: unknown, max: number) =>
  (typeof x === "string" ? x : "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const pick = (x: unknown, allowed: string[]) => (typeof x === "string" && allowed.includes(x) ? x : "");

/** Gelen gövdeyi temizler. Kullanılabilir hiçbir yanıt yoksa null döner (eski form / panelden eklenen randevu). */
export function sanitizeDemoProfile(raw: unknown): DemoProfile | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const ratings: Record<string, number> = {};
  if (r.ratings && typeof r.ratings === "object" && !Array.isArray(r.ratings)) {
    for (const s of DEMO_SITUATIONS) {
      const n = Number((r.ratings as Record<string, unknown>)[s.key]);
      if (Number.isInteger(n) && n >= 1 && n <= 5) ratings[s.key] = n;
    }
  }
  const p: DemoProfile = {
    title: text(r.title, 80),
    sector: pick(r.sector, DEMO_SECTORS),
    frequency: pick(r.frequency, DEMO_FREQUENCIES),
    ratings,
    level: pick(r.level, DEMO_LEVELS),
    goal: text(r.goal, 160),
  };
  const empty = !p.title && !p.sector && !p.frequency && !p.level && !p.goal && Object.keys(ratings).length === 0;
  return empty ? null : p;
}

/** En düşük puanlı (en çok zorlandığı) durumlar — "Telefon görüşmesi (2/5)" biçiminde. */
export function hardestSituations(p: DemoProfile, limit = 3): string[] {
  return DEMO_SITUATIONS
    .filter((s) => p.ratings[s.key] !== undefined)
    .sort((a, b) => p.ratings[a.key] - p.ratings[b.key])
    .slice(0, limit)
    .map((s) => `${s.label} (${p.ratings[s.key]}/5)`);
}
