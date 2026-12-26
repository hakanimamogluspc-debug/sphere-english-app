import { describe, it, expect } from "vitest";
import { parseLessonLog } from "../routes/lesson-logs.js";

describe("ders günlüğü (lesson-logs)", () => {
  it("geçerli ders kaydını kabul eder, metni kırpar, boş notu null yapar", () => {
    const r = parseLessonLog({ date: "2026-12-27", durationMin: 45, topic: "  unit 5  ", status: "done", note: "   " }, false);
    expect("v" in r).toBe(true);
    if ("v" in r) expect(r.v).toEqual({ lesson_date: "2026-12-27", duration_min: 45, status: "done", topic: "unit 5", note: null });
  });

  it("durum verilmezse 'done' sayar; paket boşaltılabilir", () => {
    const r = parseLessonLog({ date: "2026-12-27", durationMin: 60, packageId: null }, false);
    if ("v" in r) { expect(r.v.status).toBe("done"); expect(r.v.package_id).toBeNull(); }
    else throw new Error(r.error);
  });

  it("geçersiz tarih, süre ve durumu reddeder", () => {
    expect(parseLessonLog({ date: "27.12.2026", durationMin: 45 }, false)).toEqual({ error: "Tarih geçersiz" });
    expect(parseLessonLog({ date: "2026-12-27", durationMin: 0 }, false)).toEqual({ error: "Süre 5–480 dakika arasında olmalı" });
    expect(parseLessonLog({ date: "2026-12-27", durationMin: 45, status: "uydurma" }, false)).toEqual({ error: "Katılım durumu geçersiz" });
  });

  it("kısmi güncellemede yalnızca gönderilen alanları döner", () => {
    expect(parseLessonLog({ note: "Past tense tekrar edilecek" }, true)).toEqual({ v: { note: "Past tense tekrar edilecek" } });
    expect(parseLessonLog({}, true)).toEqual({ v: {} });
  });
});
