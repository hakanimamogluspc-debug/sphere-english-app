import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { pool } from "@workspace/db";
import { api, resetDb, closeDb, createAdmin, registerUser } from "./helpers.js";
import { slugify } from "../routes/blog-posts.js";

let admin: Record<string, string> = {};
const tag = Date.now();
const base = { title: `Toplantıda Söz Almak ${tag}`, summary: "Kısa özet.", content: "## Başlık\n\nİlk paragraf." };

beforeAll(async () => {
  await resetDb();
  admin = { Authorization: `Bearer ${(await createAdmin()).token}` };
});
afterAll(async () => {
  await pool.query(`DELETE FROM blog_posts WHERE title LIKE $1`, [`%${tag}%`]).catch(() => {});
  await closeDb();
});

describe("blog yazıları", () => {
  it("slug Türkçe harfleri sadeleştirir", () => {
    expect(slugify("İş İngilizcesi: Toplantıda Söz Almak & Güçlü Çıkış")).toBe("is-ingilizcesi-toplantida-soz-almak-guclu-cikis");
  });

  it("yetki: giriş yapmayan ve öğrenci yazı ekleyemez; eksik alan reddedilir", async () => {
    expect((await api().post("/api/admin/blog-posts").send(base)).status).toBe(401);
    const s = await registerUser();
    expect((await api().post("/api/admin/blog-posts").set({ Authorization: `Bearer ${s.token}` }).send(base)).status).toBe(403);
    expect((await api().post("/api/admin/blog-posts").set(admin).send({ ...base, title: "" })).status).toBe(400);
    expect((await api().post("/api/admin/blog-posts").set(admin).send({ ...base, content: " " })).status).toBe(400);
    expect((await api().post("/api/admin/blog-posts").set(admin).send({ ...base, coverUrl: "javascript:alert(1)" })).status).toBe(400);
    expect((await api().post("/api/admin/blog-posts").set(admin).send({ ...base, category: "Uydurma" })).status).toBe(400);
  });

  it("taslak sitede görünmez; yayımlanınca listede ve adresinde görünür", async () => {
    const c = await api().post("/api/admin/blog-posts").set(admin).send(base);
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    const { id, slug } = c.body.post;
    expect(slug).toBe(slugify(base.title));
    expect(c.body.post.status).toBe("draft");

    const pubSlugs = async () => (await api().get("/api/blog-posts")).body.posts.map((p: any) => p.slug);
    expect(await pubSlugs()).not.toContain(slug);
    expect((await api().get(`/api/blog-posts/${slug}`)).status).toBe(404);

    expect((await api().patch(`/api/admin/blog-posts/${id}`).set(admin).send({ status: "published" })).status).toBe(200);
    expect(await pubSlugs()).toContain(slug);
    const one = await api().get(`/api/blog-posts/${slug}`);
    expect(one.status).toBe(200);
    expect(one.body.post.content).toContain("İlk paragraf");
    // Liste, gövdeyi taşımaz
    expect((await api().get("/api/blog-posts")).body.posts[0].content).toBeUndefined();
  });

  it("ileri tarihli yazı tarihi gelene kadar yayımlanmaz; aynı adres iki yazıda kullanılamaz; silinir", async () => {
    const future = new Date(Date.now() + 7 * 86400000).toISOString();
    const c = await api().post("/api/admin/blog-posts").set(admin).send({ ...base, title: `Gelecek ${tag}`, status: "published", publishedAt: future });
    expect(c.status).toBe(201);
    expect((await api().get(`/api/blog-posts/${c.body.post.slug}`)).status).toBe(404);

    expect((await api().post("/api/admin/blog-posts").set(admin).send(base)).status).toBe(409);
    expect((await api().delete(`/api/admin/blog-posts/${c.body.post.id}`).set(admin)).status).toBe(200);
    expect((await api().get(`/api/admin/blog-posts/${c.body.post.id}`).set(admin)).status).toBe(404);
  });
});
