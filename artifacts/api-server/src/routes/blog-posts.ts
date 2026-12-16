/**
 * Blog yazıları — uygulama yönetici panelinden yönetilir, www.sphereenglish.com/blog'da yayımlanır.
 * (www'deki eski kaynaklar — Payload ve Notion — okunmaya devam eder; bu tablo üçüncü ve öncelikli kaynaktır.)
 *
 *   GET    /blog-posts                 → yayındaki yazılar (liste; içerik gövdesi yok)
 *   GET    /blog-posts/:slug           → yayındaki tek yazı (içerik dahil)
 *   GET    /admin/blog-posts           → tüm yazılar (taslaklar dahil)
 *   GET    /admin/blog-posts/:id
 *   POST   /admin/blog-posts
 *   PATCH  /admin/blog-posts/:id
 *   DELETE /admin/blog-posts/:id
 *
 * İçerik Markdown olarak saklanır (## başlık, **kalın**, - liste, [bağlantı](https://…), ![görsel](https://…), > alıntı).
 */

import { Router, type Request, type Response } from "express";
import { pool } from "@workspace/db";
import { authMiddleware, requireRole, type AuthRequest } from "../middlewares/auth.js";

const router = Router();
const adminOnly = requireRole("admin");
export const BLOG_CATEGORIES = ["İngilizce", "Eğitim", "Kariyer", "Haberler"] as const;
const STATUSES = ["draft", "published"] as const;

/** Başlıktan adres parçası üretir: Türkçe harfleri sadeleştirir, boşlukları tireye çevirir. */
export function slugify(input: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
  return input
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşüâîû]/g, (c) => map[c] ?? c)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

function mapRow(r: any, withContent: boolean) {
  return {
    id: r.id, slug: r.slug, title: r.title, summary: r.summary, category: r.category, status: r.status,
    author: r.author, coverUrl: r.cover_url, publishedAt: r.published_at, updatedAt: r.updated_at,
    seoTitle: r.seo_title ?? null, seoDescription: r.seo_description ?? null,
    ...(withContent ? { content: r.content_md } : {}),
  };
}

// ─── Herkese açık ────────────────────────────────────────────────────────
router.get("/blog-posts", async (_req: Request, res: Response) => {
  const r = await pool.query(
    `SELECT id, slug, title, summary, category, status, author, cover_url, published_at, updated_at, seo_title, seo_description
       FROM blog_posts
      WHERE status = 'published' AND published_at <= NOW()
      ORDER BY published_at DESC, id DESC`,
  );
  res.setHeader("Cache-Control", "public, max-age=60");
  res.json({ posts: r.rows.map((x: any) => mapRow(x, false)) });
});

router.get("/blog-posts/:slug", async (req: Request, res: Response) => {
  const r = await pool.query(
    `SELECT * FROM blog_posts WHERE slug = $1 AND status = 'published' AND published_at <= NOW() LIMIT 1`,
    [String(req.params.slug).slice(0, 200)],
  );
  if (!r.rows[0]) return res.status(404).json({ error: "Yazı bulunamadı" });
  res.setHeader("Cache-Control", "public, max-age=60");
  return res.json({ post: mapRow(r.rows[0], true) });
});

// ─── Admin ───────────────────────────────────────────────────────────────
function parse(b: any, partial: boolean): { v: Record<string, unknown> } | { error: string } {
  const v: Record<string, unknown> = {};
  const str = (x: unknown, max: number) => (x === null || x === undefined ? "" : String(x).trim().slice(0, max));

  if (!partial || b.title !== undefined) {
    const t = str(b.title, 200);
    if (!t) return { error: "Başlık gerekli" };
    v.title = t;
  }
  if (!partial || b.slug !== undefined) {
    // Adres alanına tam bağlantı yapıştırılırsa (https://…/blog/yazi-adresi) yalnızca son parça alınır
    const rawSlug = str(b.slug, 300).replace(/[?#].*$/, "").replace(/\/+$/, "");
    const lastPart = rawSlug.includes("/") ? rawSlug.slice(rawSlug.lastIndexOf("/") + 1) : rawSlug;
    const s = slugify(lastPart || str(b.title, 200));
    if (!s) return { error: "Adres (slug) üretilemedi; başlık ya da slug girin" };
    v.slug = s;
  }
  if (!partial || b.summary !== undefined) {
    const s = str(b.summary, 400);
    if (!s) return { error: "Özet gerekli" };
    v.summary = s;
  }
  if (!partial || b.content !== undefined) {
    const c = b.content === null || b.content === undefined ? "" : String(b.content).slice(0, 200_000);
    if (!c.trim()) return { error: "Yazı içeriği boş olamaz" };
    v.content_md = c;
  }
  if (b.category !== undefined || !partial) {
    const c = str(b.category, 40) || "İngilizce";
    if (!(BLOG_CATEGORIES as readonly string[]).includes(c)) return { error: "Kategori geçersiz" };
    v.category = c;
  }
  if (b.status !== undefined) {
    if (!(STATUSES as readonly string[]).includes(b.status)) return { error: "Durum geçersiz" };
    v.status = b.status;
  }
  // SEO: boş bırakılırsa sitede başlık ve özet kullanılır
  if (b.seoTitle !== undefined) v.seo_title = str(b.seoTitle, 120) || null;
  if (b.seoDescription !== undefined) v.seo_description = str(b.seoDescription, 300) || null;
  if (b.author !== undefined) v.author = str(b.author, 120) || "Sphere English";
  if (b.coverUrl !== undefined) {
    const u = str(b.coverUrl, 500);
    if (u && !/^(\/|https:\/\/)/.test(u)) return { error: "Kapak bağlantısı / ile ya da https:// ile başlamalı" };
    v.cover_url = u || null;
  }
  if (b.publishedAt !== undefined) {
    const d = b.publishedAt ? new Date(b.publishedAt) : new Date();
    if (Number.isNaN(d.getTime())) return { error: "Yayın tarihi geçersiz" };
    v.published_at = d;
  }
  return { v };
}

router.get("/admin/blog-posts", authMiddleware, adminOnly, async (_req: AuthRequest, res: Response) => {
  const r = await pool.query(
    `SELECT id, slug, title, summary, category, status, author, cover_url, published_at, updated_at, seo_title, seo_description
       FROM blog_posts ORDER BY published_at DESC, id DESC`,
  );
  res.json({ posts: r.rows.map((x: any) => mapRow(x, false)), categories: BLOG_CATEGORIES });
});

router.get("/admin/blog-posts/:id", authMiddleware, adminOnly, async (req: AuthRequest, res: Response) => {
  const r = await pool.query(`SELECT * FROM blog_posts WHERE id = $1`, [Number(req.params.id)]);
  if (!r.rows[0]) return res.status(404).json({ error: "Yazı bulunamadı" });
  return res.json({ post: mapRow(r.rows[0], true) });
});

router.post("/admin/blog-posts", authMiddleware, adminOnly, async (req: AuthRequest, res: Response) => {
  const p = parse(req.body ?? {}, false);
  if ("error" in p) return res.status(400).json({ error: p.error });
  const dup = await pool.query(`SELECT 1 FROM blog_posts WHERE slug = $1`, [p.v.slug]);
  if (dup.rows.length) return res.status(409).json({ error: "Bu adres (slug) başka bir yazıda kullanılıyor" });
  const keys = [...Object.keys(p.v), "created_by"];
  const vals = [...Object.values(p.v), req.userId];
  const r = await pool.query(
    `INSERT INTO blog_posts (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    vals,
  );
  return res.status(201).json({ post: mapRow(r.rows[0], true) });
});

router.patch("/admin/blog-posts/:id", authMiddleware, adminOnly, async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const p = parse(req.body ?? {}, true);
  if ("error" in p) return res.status(400).json({ error: p.error });
  const keys = Object.keys(p.v);
  if (keys.length === 0) return res.status(400).json({ error: "Değişiklik yok" });
  if (p.v.slug) {
    const dup = await pool.query(`SELECT 1 FROM blog_posts WHERE slug = $1 AND id <> $2`, [p.v.slug, id]);
    if (dup.rows.length) return res.status(409).json({ error: "Bu adres (slug) başka bir yazıda kullanılıyor" });
  }
  const r = await pool.query(
    `UPDATE blog_posts SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")}, updated_at = NOW()
      WHERE id = $${keys.length + 1} RETURNING *`,
    [...keys.map((k) => p.v[k]), id],
  );
  if (!r.rows[0]) return res.status(404).json({ error: "Yazı bulunamadı" });
  return res.json({ post: mapRow(r.rows[0], true) });
});

router.delete("/admin/blog-posts/:id", authMiddleware, adminOnly, async (req: AuthRequest, res: Response) => {
  const r = await pool.query(`DELETE FROM blog_posts WHERE id = $1`, [Number(req.params.id)]);
  if (!r.rowCount) return res.status(404).json({ error: "Yazı bulunamadı" });
  return res.json({ ok: true });
});

export default router;
