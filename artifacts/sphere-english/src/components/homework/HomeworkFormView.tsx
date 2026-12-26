import { Fragment } from "react";
import { API } from "@/lib/api-url";

/**
 * Ödev formu — eğitmenin PDF'inden çıkarılan bölüm ve soruları çizer.
 * Öğrenci doldururken (onChange verilir), eğitmen önizlerken ve teslimi okurken (readOnly) aynı bileşen kullanılır.
 * Türler: short (tek satır) · long (paragraf) · choice (şıklar) · blanks (cümle içindeki ___ boşlukları).
 */

export type QuestionType = "short" | "long" | "choice" | "blanks";
export interface HwQuestion { id: string; type: QuestionType; text: string; options: string[] }
export interface HwSection { title: string; instructions: string; questions: HwQuestion[] }
export interface HwForm { sections: HwSection[] }
export type HwAnswers = Record<string, string | string[]>;

const TOKEN_KEY = "sphere_token";

export async function hwFetch(path: string, opts: RequestInit = {}) {
  const isForm = opts.body instanceof FormData;
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: {
      ...(isForm ? {} : { "Content-Type": "application/json" }),
      Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}`,
      ...(opts.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).error || `HTTP ${res.status}`);
  return data as any;
}

/** Yetkili PDF'i indirip yeni sekmede açar (bağlantıya doğrudan tıklamak oturum bilgisini taşımaz). */
export async function openPdf(path: string, filename = "odev.pdf") {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` } });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error((d as any).error || "PDF açılamadı");
  }
  const url = URL.createObjectURL(await res.blob());
  // Önce yeni sekmede aç; tarayıcı engellerse (mobil / açılır pencere engeli) dosya olarak indir
  const win = window.open(url, "_blank");
  if (!win) {
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

export const blankCount = (text: string) => Math.max(1, (text.match(/_{3,}/g) ?? []).length);

export function questionCount(form: HwForm) {
  return form.sections.reduce((t, s) => t + s.questions.length, 0);
}

/** Cevaplanmamış soruların numaraları (1'den başlar) */
export function unanswered(form: HwForm, answers: HwAnswers): number[] {
  const out: number[] = [];
  let i = 0;
  for (const s of form.sections) for (const q of s.questions) {
    i += 1;
    const a = answers[q.id];
    const ok = q.type === "blanks"
      ? Array.isArray(a) && a.length >= blankCount(q.text) && a.slice(0, blankCount(q.text)).every((x) => (x ?? "").trim())
      : typeof a === "string" && a.trim() !== "";
    if (!ok) out.push(i);
  }
  return out;
}

const inp = "w-full rounded-xl border-[1.5px] border-slate-200 bg-white px-3 py-2.5 text-[15px] text-slate-900 outline-none focus:border-[#13a9e0] disabled:bg-slate-50 disabled:text-slate-700";

export default function HomeworkFormView({
  form, answers, onChange, readOnly = false,
}: {
  form: HwForm;
  answers: HwAnswers;
  onChange?: (id: string, value: string | string[]) => void;
  readOnly?: boolean;
}) {
  const ro = readOnly || !onChange;
  let n = 0;
  return (
    <div className="space-y-7">
      {form.sections.map((s, si) => (
        <section key={si}>
          {s.title && <h3 className="text-lg font-bold text-[#1e3a6e] mb-1.5">{s.title}</h3>}
          {s.instructions && (
            <div className="mb-4 rounded-xl bg-[#e8eef8] px-4 py-3 text-[14.5px] leading-relaxed text-slate-700 whitespace-pre-wrap">{s.instructions}</div>
          )}
          <div className="space-y-5">
            {s.questions.map((q) => {
              n += 1;
              const a = answers[q.id];
              const empty = ro && (q.type === "blanks" ? !Array.isArray(a) || !a.some((x) => x?.trim()) : !a);
              return (
                <div key={q.id} className="flex gap-3">
                  <div className="shrink-0 w-7 h-7 rounded-full bg-[#1e3a6e] text-white text-[13px] font-bold flex items-center justify-center mt-0.5">{n}</div>
                  <div className="flex-1 min-w-0">
                    {q.type === "blanks" ? (
                      <p className="text-[15.5px] leading-[2.4] text-slate-900">
                        {q.text.split(/_{3,}/).map((part, i, arr) => (
                          <Fragment key={i}>
                            <span className="whitespace-pre-wrap">{part}</span>
                            {i < arr.length - 1 && (
                              <input
                                type="text" maxLength={200} disabled={ro} aria-label={`${n}. soru, ${i + 1}. boşluk`}
                                value={(Array.isArray(a) ? a[i] : "") ?? ""}
                                onChange={(e) => {
                                  const next = Array.from({ length: blankCount(q.text) }, (_, k) => (Array.isArray(a) ? a[k] ?? "" : ""));
                                  next[i] = e.target.value;
                                  onChange?.(q.id, next);
                                }}
                                className="mx-1 inline-block w-32 max-w-[60%] rounded-lg border-[1.5px] border-slate-300 bg-white px-2 py-1 text-[15px] font-semibold text-[#0e7da6] outline-none focus:border-[#13a9e0] disabled:bg-slate-50 align-baseline"
                              />
                            )}
                          </Fragment>
                        ))}
                      </p>
                    ) : (
                      <p className="text-[15.5px] font-semibold leading-relaxed text-slate-900 whitespace-pre-wrap mb-2">{q.text}</p>
                    )}

                    {q.type === "short" && (
                      <input type="text" maxLength={500} disabled={ro} className={inp} placeholder={ro ? "" : "Cevabın"}
                        value={typeof a === "string" ? a : ""} onChange={(e) => onChange?.(q.id, e.target.value)} />
                    )}
                    {q.type === "long" && (
                      <textarea rows={6} maxLength={5000} disabled={ro} className={`${inp} leading-relaxed`} placeholder={ro ? "" : "Cevabını buraya yaz"}
                        value={typeof a === "string" ? a : ""} onChange={(e) => onChange?.(q.id, e.target.value)} />
                    )}
                    {q.type === "choice" && (
                      <div className="space-y-2" role="radiogroup" aria-label={`${n}. soru`}>
                        {q.options.map((o) => {
                          const on = a === o;
                          return (
                            <button
                              key={o} type="button" role="radio" aria-checked={on} disabled={ro}
                              onClick={() => onChange?.(q.id, on ? "" : o)}
                              className={`w-full text-left rounded-xl border-[1.5px] px-3.5 py-2.5 text-[15px] transition flex items-center gap-2.5 ${
                                on ? "border-[#1e3a6e] bg-[#1e3a6e] text-white font-semibold" : "border-slate-200 bg-white text-slate-800"
                              } ${ro ? "cursor-default" : "hover:border-[#13a9e0]"}`}
                            >
                              <span className={`w-4 h-4 rounded-full border-2 shrink-0 ${on ? "border-white bg-[#4dcfff]" : "border-slate-300"}`} />
                              {o}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {empty && <p className="mt-1.5 text-[12.5px] font-medium text-amber-700">Cevaplanmadı</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
