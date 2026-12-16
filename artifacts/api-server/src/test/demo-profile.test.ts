import { describe, it, expect } from "vitest";
import { sanitizeDemoProfile, hardestSituations } from "../lib/demo-profile.js";

describe("demo ihtiyaç formu (demo-profile)", () => {
  it("geçerli yanıtları korur, listede olmayan seçenekleri ve aralık dışı puanları atar", () => {
    const p = sanitizeDemoProfile({
      title: "  Operasyon uzmanı  ",
      sector: "Lojistik / Dış ticaret",
      frequency: "uydurma",
      ratings: { email: 4, phone: 2, complaint: 1, video: 9, bilinmeyen: 3, sunum: "x" },
      level: "İdare ediyorum",
      goal: "Müşteriyle telefonda rahat konuşmak",
    });
    expect(p).not.toBeNull();
    expect(p!.title).toBe("Operasyon uzmanı");
    expect(p!.sector).toBe("Lojistik / Dış ticaret");
    expect(p!.frequency).toBe("");
    expect(p!.ratings).toEqual({ email: 4, phone: 2, complaint: 1 });
    expect(p!.level).toBe("İdare ediyorum");
  });

  it("boş ya da bozuk gövdede null döner", () => {
    expect(sanitizeDemoProfile(undefined)).toBeNull();
    expect(sanitizeDemoProfile("metin")).toBeNull();
    expect(sanitizeDemoProfile([])).toBeNull();
    expect(sanitizeDemoProfile({ ratings: { email: 0 } })).toBeNull();
  });

  it("uzun metinleri keser", () => {
    const p = sanitizeDemoProfile({ title: "a".repeat(500), goal: "b".repeat(500) });
    expect(p!.title.length).toBe(80);
    expect(p!.goal.length).toBe(160);
  });

  it("en çok zorlandığı durumları düşük puandan yükseğe sıralar", () => {
    const p = sanitizeDemoProfile({ ratings: { email: 4, phone: 2, complaint: 1, presentation: 3 } })!;
    expect(hardestSituations(p)).toEqual(["Şikâyet yönetimi (1/5)", "Telefon görüşmesi (2/5)", "Sunum (3/5)"]);
  });
});
