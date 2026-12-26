import { describe, it, expect } from "vitest";
import {
  sanitizeForm, sanitizeAnswers, unansweredNumbers, blankCount, questionCount, filledPdfName,
  inspectPdf, extractForm, setHomeworkExtractorForTests, buildFilledDoc,
} from "../lib/homework.js";

const RAW = { sections: [
  { title: "Exercise 1", instructions: "Choose the correct option.", questions: [
    { type: "choice", text: "I ___ to the meeting yesterday.", options: ["go", "went", "gone"] },
    { type: "choice", text: "Şıksız soru", options: ["tek"] },
    { type: "blanks", text: "She ___ the report and ___ it to the client.", options: ["x"] },
    { type: "blanks", text: "Boşluksuz", options: [] },
    { type: "uydurma", text: "Translate: Toplantıyı erteleyebilir miyiz?" },
    { type: "long", text: "Write an email to a customer about a delayed shipment." },
    { type: "short", text: "   " },
  ] },
  { title: "", instructions: "", questions: [] },
  "bozuk",
] };

describe("ödev formu (homework)", () => {
  it("formu temizler: id verir, geçersiz türü kısa cevaba çevirir, boş soru ve bölümleri atar", () => {
    const form = sanitizeForm(RAW);
    expect(form.sections.length).toBe(1);
    expect(form.sections[0].questions.map((q) => [q.id, q.type])).toEqual([
      ["q1", "choice"], ["q2", "short"], ["q3", "blanks"], ["q4", "short"], ["q5", "short"], ["q6", "long"],
    ]);
    expect(form.sections[0].questions[2].options).toEqual([]);
    expect(questionCount(form)).toBe(6);
    expect(blankCount("a ___ b _____ c")).toBe(2);
    expect(sanitizeForm(null).sections).toEqual([]);
  });

  it("cevapları forma göre temizler: bilinmeyen anahtar, şık dışı seçim ve fazla boşluk atılır", () => {
    const form = sanitizeForm(RAW);
    const ans = sanitizeAnswers(form, { q1: "went", q2: "cevap", q3: ["wrote", " sent ", "fazla"], q99: "yok", q6: "x".repeat(9000) });
    expect(ans.q3).toEqual(["wrote", "sent"]);
    expect((ans.q6 as string).length).toBe(5000);
    expect(ans.q99).toBeUndefined();
    expect(sanitizeAnswers(form, { q1: "şık değil" }).q1).toBeUndefined();
    expect(unansweredNumbers(form, ans)).toEqual([4, 5]);
    expect(unansweredNumbers(form, sanitizeAnswers(form, { q3: ["a", ""] }))).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("PDF olmayan dosyayı reddeder; soru çıkmayan PDF'te anlaşılır hata verir", async () => {
    await expect(inspectPdf(Buffer.from("merhaba"))).rejects.toThrow(/PDF değil/);
    setHomeworkExtractorForTests(async () => ({ sections: [] }));
    await expect(extractForm(Buffer.from("%PDF-"), "x")).rejects.toThrow(/soru bulunamadı/);
    setHomeworkExtractorForTests(async () => ({ sections: [{ title: "A", instructions: "", questions: [{ type: "short", text: "Q?", options: [] }] }] }));
    expect(questionCount(await extractForm(Buffer.from("%PDF-"), "x"))).toBe(1);
    setHomeworkExtractorForTests(null);
  });

  it("doldurulmuş ödev belgesi öğrenci adını, cevapları ve değerlendirmeyi içerir", () => {
    const form = sanitizeForm(RAW);
    const doc = JSON.stringify(buildFilledDoc({
      title: "Ünite 3", studentName: "Ayşe Yılmaz", teacherName: "Merve Eş", submittedAt: new Date("2026-12-27T10:00:00Z"),
      form, answers: sanitizeAnswers(form, { q1: "went", q3: ["wrote", "sent"] }), feedback: "Güzel iş", score: 85,
    }));
    for (const s of ["Ayşe Yılmaz", "Merve Eş", "wrote", "sent", "(cevaplanmadı)", "Puan: 85 / 100", "Güzel iş"]) expect(doc).toContain(s);
    expect(filledPdfName("Şikâyet E-postası: Ünite 3", "Ayşe Yılmaz")).toBe("odev-sik-yet-e-postasi-unite-3-ayse-yilmaz.pdf");
  });
});
