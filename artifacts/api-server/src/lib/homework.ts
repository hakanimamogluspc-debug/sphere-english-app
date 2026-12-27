/**
 * Ödevler — eğitmenin yüklediği PDF'i doldurulabilir forma çevirir, doldurulmuş ödevi PDF'e basar.
 *
 * Akış:
 *   1. Eğitmen PDF yükler → yapay zekâ PDF'teki yönerge ve soruları yapılandırılmış veri (HomeworkForm) olarak çıkarır.
 *      Model ham HTML üretmez; formu uygulama çizer (güvenli + mobilde düzgün).
 *   2. Eğitmen formu kontrol edip düzeltir, öğrencilere atar.
 *   3. Öğrenci doldurup gönderir → cevaplarla birlikte PDF üretilir, eğitmene e-posta ekinde gider.
 *
 * Model: HOMEWORK_EXTRACT_MODEL (varsayılan gpt-4o). Ödev başına tek çağrı.
 */

import OpenAI from "openai";
import { createRequire } from "node:module";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { openaiTrackedFetch } from "./ai-usage.js";

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_PDF_PAGES = 20;
const MAX_SECTIONS = 30;
const MAX_QUESTIONS = 150;

export type QuestionType = "short" | "long" | "choice" | "blanks";

export interface HomeworkQuestion {
  /** Form içinde benzersiz, cevaplar bu anahtarla saklanır (q1, q2…) */
  id: string;
  type: QuestionType;
  /** Soru metni. "blanks" türünde boşluklar ___ (en az üç alt çizgi) ile işaretlenir. */
  text: string;
  /** Yalnızca "choice" türünde */
  options: string[];
}
export interface HomeworkSection {
  title: string;
  /** Bölüm yönergesi ve varsa okuma parçası */
  instructions: string;
  questions: HomeworkQuestion[];
}
export interface HomeworkForm { sections: HomeworkSection[] }

/** soru id → cevap (blanks türünde her boşluk için bir metin) */
export type HomeworkAnswers = Record<string, string | string[]>;

const TYPES: QuestionType[] = ["short", "long", "choice", "blanks"];
const clean = (x: unknown, max: number) =>
  (typeof x === "string" ? x : "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);

/** "blanks" sorusundaki boşluk sayısı (en az 1) */
export function blankCount(text: string): number {
  return Math.max(1, (text.match(/_{3,}/g) ?? []).length);
}

/**
 * Modelden ya da eğitmenin düzenleme ekranından gelen formu temizler; soru id'lerini q1, q2… olarak yeniden verir.
 * Metni boş sorular ve sorusuz + yönergesiz bölümler atılır.
 */
export function sanitizeForm(raw: unknown): HomeworkForm {
  const sectionsIn = Array.isArray((raw as any)?.sections) ? ((raw as any).sections as unknown[]) : [];
  const sections: HomeworkSection[] = [];
  let n = 0;
  for (const s of sectionsIn.slice(0, MAX_SECTIONS)) {
    if (!s || typeof s !== "object") continue;
    const qIn = Array.isArray((s as any).questions) ? ((s as any).questions as unknown[]) : [];
    const questions: HomeworkQuestion[] = [];
    for (const q of qIn) {
      if (n >= MAX_QUESTIONS) break;
      if (!q || typeof q !== "object") continue;
      const text = clean((q as any).text, 2000);
      if (!text) continue;
      let type: QuestionType = TYPES.includes((q as any).type) ? (q as any).type : "short";
      const options = type === "choice" && Array.isArray((q as any).options)
        ? ((q as any).options as unknown[]).map((o) => clean(o, 300)).filter(Boolean).slice(0, 8)
        : [];
      // Şıkkı olmayan çoktan seçmeli soru kısa cevaba; boşluğu olmayan boşluk doldurma kısa cevaba düşer
      if (type === "choice" && options.length < 2) type = "short";
      if (type === "blanks" && !/_{3,}/.test(text)) type = "short";
      n += 1;
      questions.push({ id: `q${n}`, type, text, options: type === "choice" ? options : [] });
    }
    const title = clean((s as any).title, 200);
    const instructions = clean((s as any).instructions, 6000);
    if (!questions.length && !instructions) continue;
    sections.push({ title, instructions, questions });
  }
  return { sections };
}

export function questionCount(form: HomeworkForm): number {
  return form.sections.reduce((t, s) => t + s.questions.length, 0);
}

/** Öğrenciden gelen cevapları forma göre temizler: formda olmayan anahtarlar ve şık dışı seçimler atılır. */
export function sanitizeAnswers(form: HomeworkForm, raw: unknown): HomeworkAnswers {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: HomeworkAnswers = {};
  for (const s of form.sections) {
    for (const q of s.questions) {
      const v = src[q.id];
      if (q.type === "blanks") {
        const arr = Array.isArray(v) ? v : [];
        const vals = Array.from({ length: blankCount(q.text) }, (_, i) => clean(arr[i], 200));
        if (vals.some(Boolean)) out[q.id] = vals;
      } else if (q.type === "choice") {
        const c = clean(v, 300);
        if (c && q.options.includes(c)) out[q.id] = c;
      } else {
        const t = clean(v, q.type === "long" ? 5000 : 500);
        if (t) out[q.id] = t;
      }
    }
  }
  return out;
}

/** Cevaplanmamış soruların numaraları (1'den başlar) — gönderim öncesi uyarı için. */
export function unansweredNumbers(form: HomeworkForm, answers: HomeworkAnswers): number[] {
  const missing: number[] = [];
  let i = 0;
  for (const s of form.sections) {
    for (const q of s.questions) {
      i += 1;
      const a = answers[q.id];
      const ok = q.type === "blanks" ? Array.isArray(a) && a.every((x) => x.trim()) : typeof a === "string" && a.trim() !== "";
      if (!ok) missing.push(i);
    }
  }
  return missing;
}

// ─── PDF → form (yapay zekâ) ──────────────────────────────────────────────

const SYSTEM = `Sen bir İngilizce eğitmeninin hazırladığı ödev kâğıdını (PDF) çevrim içi doldurulabilir forma dönüştüren bir asistansın.
PDF'teki bölümleri, yönergeleri, okuma parçalarını ve soruları SIRASIYLA ve EKSİKSİZ çıkar.

Kurallar:
- Metni birebir al. Soru ekleme, çıkarma, yeniden yazma, çevirme ya da düzeltme YAPMA. Dili (İngilizce/Türkçe) olduğu gibi koru.
- Her bölüm (Exercise 1, Part A, Reading… ) ayrı bir "section". Bölüm başlığı "title", yönerge ve varsa okuma parçası / diyalog / kelime kutusu "instructions" alanına gider. Başlık yoksa title boş kalır.
- Öğrencinin cevap vermesi gereken HER madde ayrı bir "question". Numarayı metnin başında bırakma (1., a), vb. yazma).
- Soru türü:
  - "choice": şıkları olan soru (A/B/C, doğru/yanlış, True/False dahil). Şıkları harfleri olmadan "options" listesine yaz.
  - "blanks": cümlenin içinde doldurulacak boşluk olan soru. Her boşluğu metinde tam olarak "___" (üç alt çizgi) ile göster.
  - "long": paragraf, e-posta, kompozisyon gibi uzun yazı isteyen soru.
  - "short": yukarıdakilere uymayan, tek kelime ya da tek cümlelik cevap isteyen soru (çeviri, yeniden yazma, soruya kısa cevap, eşleştirme maddesi).
- "options" yalnızca "choice" türünde doludur; diğerlerinde boş liste.
- Eşleştirme alıştırmasında: sağ sütundaki seçenekleri bölümün "instructions" alanına yaz, sol sütundaki her maddeyi "short" soru yap.
- Cevap anahtarı, sayfa numarası, üst/alt bilgi, logo yazısı soru DEĞİLDİR; atla.
- Görsele bağlı sorularda görseli tarif etme; soru metnini olduğu gibi al (öğrenci orijinal PDF'i de görebilecek).
- PDF'te soru yoksa boş liste dön.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["sections"],
  properties: {
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "instructions", "questions"],
        properties: {
          title: { type: "string" },
          instructions: { type: "string" },
          questions: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["type", "text", "options"],
              properties: {
                type: { type: "string", enum: TYPES },
                text: { type: "string" },
                options: { type: "array", items: { type: "string" } },
              },
            },
          },
        },
      },
    },
  },
} as const;

let _openai: OpenAI | null = null;
function openai(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY tanımlı değil");
  if (!_openai) _openai = new OpenAI({ fetch: openaiTrackedFetch, apiKey, timeout: 180_000, maxRetries: 1 });
  return _openai;
}

export type FormExtractor = (pdf: Buffer, title: string) => Promise<unknown>;

const openaiExtractor: FormExtractor = async (pdf, title) => {
  const r = await openai().chat.completions.create({
    model: process.env.HOMEWORK_EXTRACT_MODEL || "gpt-4o",
    temperature: 0,
    max_tokens: 12000,
    response_format: { type: "json_schema", json_schema: { name: "homework_form", strict: true, schema: SCHEMA as any } },
    messages: [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: [
          { type: "text", text: `Ödev başlığı: "${title}". Ekteki PDF'i forma dönüştür.` },
          { type: "file", file: { filename: "odev.pdf", file_data: `data:application/pdf;base64,${pdf.toString("base64")}` } } as any,
        ],
      },
    ],
  });
  if (r.choices[0]?.finish_reason === "length") throw new Error("Ödev çok uzun; yapay zekâ çıktısı yarıda kesildi. PDF'i iki ödeve bölmeyi deneyin.");
  return JSON.parse(r.choices[0]?.message?.content ?? "{}");
};

let extractor: FormExtractor = openaiExtractor;
/** Testlerde gerçek model yerine sahte çıkarıcı */
export function setHomeworkExtractorForTests(fn: FormExtractor | null) { extractor = fn ?? openaiExtractor; }

/**
 * Yüklenen dosya PDF mi; kaç sayfa? PDF değilse ya da sınırı aşıyorsa Türkçe hata fırlatır.
 * Sayfa sayısı okunamayan PDF'ler (yayınevi PDF'leri: kısıtlama/şifreleme, alışılmadık iç yapı) REDDEDİLMEZ, 0 döner:
 * tarayıcı ve yapay zekâ bu dosyaları çoğunlukla açabilir; yalnızca bizim sayfa sayacımız açamıyordur.
 */
export async function inspectPdf(buf: Buffer): Promise<number> {
  if (buf.length > MAX_PDF_BYTES) throw new Error("PDF en fazla 10 MB olabilir.");
  // Başlık dosyanın ilk baytlarında olmayabilir (bazı üreticiler öne birkaç bayt koyar)
  if (!buf.subarray(0, 1024).toString("latin1").includes("%PDF-")) throw new Error("Dosya PDF değil.");
  let pages = 0;
  try {
    pages = (await PDFDocument.load(buf, { ignoreEncryption: true, throwOnInvalidObject: false })).getPageCount();
  } catch (e: any) {
    console.warn("[homework] PDF sayfa sayısı okunamadı, dosya yine de kabul edildi:", e?.message);
    return 0;
  }
  if (pages > MAX_PDF_PAGES) throw new Error(`PDF en fazla ${MAX_PDF_PAGES} sayfa olabilir (bu dosya ${pages} sayfa).`);
  return pages;
}

export async function extractForm(pdf: Buffer, title: string): Promise<HomeworkForm> {
  const form = sanitizeForm(await extractor(pdf, title));
  if (questionCount(form) === 0) {
    throw new Error("PDF'te soru bulunamadı. Taranmış (fotoğraf) PDF'ler iyi okunmaz; metni seçilebilen bir PDF deneyin ya da soruları elle ekleyin.");
  }
  return form;
}

// ─── Doldurulmuş ödev → PDF ───────────────────────────────────────────────

let _pdfmake: any = null;
function pdfmake(): any {
  if (_pdfmake) return _pdfmake;
  // pdfmake/pdfkit çalışma anında kendi dosyalarını (font) okur; bu yüzden paket olarak yüklenir, bundle'a girmez.
  const req = createRequire(import.meta.url);
  const pm = req("pdfmake");
  const dir = path.join(path.dirname(req.resolve("pdfmake/package.json")), "fonts", "Roboto");
  pm.setFonts({
    Roboto: {
      normal: path.join(dir, "Roboto-Regular.ttf"),
      bold: path.join(dir, "Roboto-Medium.ttf"),
      italics: path.join(dir, "Roboto-Italic.ttf"),
      bolditalics: path.join(dir, "Roboto-MediumItalic.ttf"),
    },
  });
  pm.setUrlAccessPolicy(() => false); // dışarıdan kaynak indirme yok
  _pdfmake = pm;
  return pm;
}

const NAVY = "#1e3a6e";
const DEEP = "#0e7da6";
const MUTED = "#64748b";

/** Doldurulmuş ödevin pdfmake belge tanımı — saf fonksiyon (test edilebilir). */
export function buildFilledDoc(opts: {
  title: string; studentName: string; teacherName: string; submittedAt: Date;
  form: HomeworkForm; answers: HomeworkAnswers;
  feedback?: string | null; score?: number | null;
}): Record<string, unknown> {
  const content: unknown[] = [
    { text: "SPHERE ENGLISH · ÖDEV", fontSize: 8, bold: true, color: DEEP, characterSpacing: 1.5 },
    { text: opts.title, fontSize: 18, bold: true, color: NAVY, margin: [0, 4, 0, 8] },
    {
      columns: [
        { text: [{ text: "Öğrenci: ", color: MUTED }, { text: opts.studentName, bold: true }] },
        { text: [{ text: "Eğitmen: ", color: MUTED }, { text: opts.teacherName, bold: true }] },
        { text: [{ text: "Teslim: ", color: MUTED }, { text: opts.submittedAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "long", timeStyle: "short" }), bold: true }], alignment: "right" },
      ],
      fontSize: 9.5, margin: [0, 0, 0, 6],
    },
    { canvas: [{ type: "line", x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1, lineColor: "#dbe3ef" }], margin: [0, 0, 0, 10] },
  ];

  if (opts.feedback || (opts.score !== null && opts.score !== undefined)) {
    content.push({
      table: { widths: ["*"], body: [[{
        stack: [
          { text: "EĞİTMEN DEĞERLENDİRMESİ", fontSize: 8, bold: true, color: DEEP, characterSpacing: 1 },
          ...(opts.score !== null && opts.score !== undefined ? [{ text: `Puan: ${opts.score} / 100`, bold: true, margin: [0, 3, 0, 0] }] : []),
          ...(opts.feedback ? [{ text: opts.feedback, margin: [0, 3, 0, 0] }] : []),
        ],
        fillColor: "#e8eef8", margin: [8, 6, 8, 6],
      }]] },
      layout: "noBorders", margin: [0, 0, 0, 12],
    });
  }

  let n = 0;
  for (const s of opts.form.sections) {
    if (s.title) content.push({ text: s.title, fontSize: 13, bold: true, color: NAVY, margin: [0, 8, 0, 3] });
    if (s.instructions) content.push({ text: s.instructions, fontSize: 10, color: "#334155", margin: [0, 0, 0, 6] });
    for (const q of s.questions) {
      n += 1;
      const a = opts.answers[q.id];
      const empty = { text: "(cevaplanmadı)", italics: true, color: "#b45309" };
      let answer: unknown;
      if (q.type === "blanks") {
        const arr = Array.isArray(a) ? a : [];
        // Boşluklar cevaplarla doldurulmuş cümle
        const parts = q.text.split(/_{3,}/);
        const runs: unknown[] = [];
        parts.forEach((p, i) => {
          if (p) runs.push({ text: p });
          if (i < parts.length - 1) {
            const v = (arr[i] ?? "").trim();
            runs.push(v ? { text: v, bold: true, color: DEEP, decoration: "underline" } : { text: "(boş)", italics: true, color: "#b45309" });
          }
        });
        answer = { text: runs };
      } else if (q.type === "choice") {
        answer = {
          stack: q.options.map((o) => ({
            text: [{ text: a === o ? "●  " : "○  ", color: a === o ? DEEP : "#94a3b8" }, { text: o, bold: a === o, color: a === o ? DEEP : "#334155" }],
            margin: [0, 1, 0, 0],
          })).concat(typeof a === "string" && a ? [] : [{ ...empty, margin: [0, 2, 0, 0] } as any]),
        };
      } else {
        answer = typeof a === "string" && a.trim() ? { text: a, color: DEEP } : empty;
      }
      content.push({
        unbreakable: q.type !== "long",
        margin: [0, 4, 0, 6],
        columns: [
          { width: 22, text: `${n}.`, bold: true, color: NAVY },
          {
            width: "*",
            stack: [
              ...(q.type === "blanks" ? [] : [{ text: q.text, bold: true, margin: [0, 0, 0, 3] }]),
              answer,
            ],
          },
        ],
      });
    }
  }

  return {
    pageSize: "A4",
    pageMargins: [40, 40, 40, 44],
    defaultStyle: { font: "Roboto", fontSize: 10.5, lineHeight: 1.25, color: "#0f172a" },
    info: { title: `${opts.title} — ${opts.studentName}`, author: "Sphere English" },
    footer: (page: number, pages: number) => ({
      text: `${opts.studentName} · ${opts.title} · ${page} / ${pages}`, alignment: "center", fontSize: 8, color: "#94a3b8", margin: [0, 14, 0, 0],
    }),
    content,
  };
}

export async function renderFilledPdf(opts: Parameters<typeof buildFilledDoc>[0]): Promise<Buffer> {
  const buf = await pdfmake().createPdf(buildFilledDoc(opts)).getBuffer();
  return Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
}

/** E-posta eki ve indirme için güvenli dosya adı */
export function filledPdfName(title: string, studentName: string): string {
  const slug = (s: string) => s.toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşü]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" } as Record<string, string>)[c] ?? c)
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);
  return `odev-${slug(title) || "odev"}-${slug(studentName) || "ogrenci"}.pdf`;
}
