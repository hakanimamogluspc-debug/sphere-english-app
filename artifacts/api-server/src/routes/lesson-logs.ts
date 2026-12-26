/**
 * Ders günlüğü — eğitmenin canlı ders sonrası tuttuğu özel kayıt (eski Google tablosunun yerine).
 * Her ders: tarih, süre, konu, katılım durumu, not. Dersler "paket" (satın alınan ders paketi / dönem) altında gruplanır.
 *
 * GİZLİLİK: kayıtları yalnızca yazan eğitmen ve yönetici görür. Öğrenci, kurum yetkilisi ve diğer eğitmenler göremez;
 * bu veriler başka hiçbir uçtan (ilerleme, rapor, öğrenci profili) dönmez.
 *
 *   GET    /teacher/students/:studentId/lesson-logs      → paketler + dersler + özet
 *   POST   /teacher/students/:studentId/lesson-logs      → ders ekle
 *   PATCH  /teacher/lesson-logs/:id
 *   DELETE /teacher/lesson-logs/:id
 *   POST   /teacher/students/:studentId/lesson-packages  → yeni paket başlat
 *   PATCH  /teacher/lesson-packages/:id
 *   DELETE /teacher/lesson-packages/:id                  → yalnızca boş paket
 *   GET    /admin/lesson-logs/students                   → (yönetici) günlüğü olan öğrenciler
 */

import { Router } from "express";
import { pool } from "@workspace/db";
import { authMiddleware, requireRole, type AuthRequest } from "../middlewares/auth.js";

const router = Router();
const teacherOnly = requireRole("teacher", "admin");

export const LESSON_STATUSES = ["done", "no_show", "cancelled", "postponed"] as const;
type LessonStatus = (typeof LESSON_STATUSES)[number];

const text = (x: unknown, max: number) => (typeof x === "string" ? x : "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());

/** Ders kaydı gövdesini doğrular. partial=true ise yalnızca gönderilen alanlar işlenir. Saf fonksiyon. */
export function parseLessonLog(b: any, partial: boolean): { v: Record<string, unknown> } | { error: string } {
  const v: Record<string, unknown> = {};
  if (!partial || b?.date !== undefined) {
    if (!isDate(b?.date)) return { error: "Tarih geçersiz" };
    v.lesson_date = b.date;
  }
  if (!partial || b?.durationMin !== undefined) {
    const n = Number(b?.durationMin);
    if (!Number.isInteger(n) || n < 5 || n > 480) return { error: "Süre 5–480 dakika arasında olmalı" };
    v.duration_min = n;
  }
  if (!partial || b?.status !== undefined) {
    const s = b?.status ?? "done";
    if (!(LESSON_STATUSES as readonly string[]).includes(s)) return { error: "Katılım durumu geçersiz" };
    v.status = s as LessonStatus;
  }
  if (!partial || b?.topic !== undefined) v.topic = text(b?.topic, 200);
  if (!partial || b?.note !== undefined) v.note = text(b?.note, 5000) || null;
  if (b?.packageId !== undefined) {
    const p = b.packageId === null ? null : Number(b.packageId);
    if (p !== null && (!Number.isInteger(p) || p <= 0)) return { error: "Paket geçersiz" };
    v.package_id = p;
  }
  return { v };
}

/** Eğitmen bu öğrencinin günlüğünü tutabilir mi: öğrenci kendi grubunda ya da daha önce kayıt tutmuş. Yönetici: her öğrenci. */
async function canAccessStudent(req: AuthRequest, studentId: number): Promise<boolean> {
  if (!Number.isInteger(studentId) || studentId <= 0) return false;
  if (req.userRole === "admin") {
    const r = await pool.query(`SELECT 1 FROM users WHERE id = $1`, [studentId]);
    return r.rows.length > 0;
  }
  const r = await pool.query(
    `SELECT 1 FROM group_members gm JOIN groups g ON g.id = gm.group_id
      WHERE g.teacher_id = $1 AND gm.student_id = $2
     UNION ALL
     SELECT 1 FROM lesson_logs WHERE teacher_id = $1 AND student_id = $2
     LIMIT 1`, [req.userId, studentId],
  );
  return r.rows.length > 0;
}

const mapLog = (l: any) => ({
  id: l.id, packageId: l.package_id, teacherId: l.teacher_id, teacherName: l.teacher_name ?? undefined,
  // DATE sütunu saat dilimi kaymasın diye metin olarak okunur (YYYY-MM-DD)
  date: l.lesson_date, durationMin: l.duration_min, topic: l.topic ?? "", status: l.status, note: l.note ?? "",
});

router.get("/teacher/students/:studentId/lesson-logs", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const studentId = Number(req.params.studentId);
  if (!(await canAccessStudent(req, studentId))) return res.status(404).json({ error: "Öğrenci bulunamadı" });
  const admin = req.userRole === "admin";
  // Eğitmen yalnızca KENDİ kayıtlarını görür; yönetici tüm eğitmenlerin kayıtlarını
  const [pk, lg] = await Promise.all([
    pool.query(
      `SELECT p.*, TRIM(COALESCE(t.first_name,'') || ' ' || COALESCE(t.last_name,'')) AS teacher_name
         FROM lesson_packages p LEFT JOIN users t ON t.id = p.teacher_id
        WHERE p.student_id = $1 AND ($2::boolean OR p.teacher_id = $3)
        ORDER BY p.created_at, p.id`, [studentId, admin, req.userId]),
    pool.query(
      `SELECT l.id, l.package_id, l.teacher_id, l.lesson_date::text AS lesson_date, l.duration_min, l.topic, l.status, l.note,
              TRIM(COALESCE(t.first_name,'') || ' ' || COALESCE(t.last_name,'')) AS teacher_name
         FROM lesson_logs l LEFT JOIN users t ON t.id = l.teacher_id
        WHERE l.student_id = $1 AND ($2::boolean OR l.teacher_id = $3)
        ORDER BY l.lesson_date, l.id`, [studentId, admin, req.userId]),
  ]);
  const logs = lg.rows.map(mapLog);
  const done = logs.filter((l) => l.status === "done");
  return res.json({
    packages: pk.rows.map((p: any) => ({
      id: p.id, name: p.name, plannedLessons: p.planned_lessons, teacherId: p.teacher_id, teacherName: p.teacher_name || undefined, createdAt: p.created_at,
    })),
    lessons: logs,
    summary: {
      done: done.length,
      totalMinutes: done.reduce((t, l) => t + l.durationMin, 0),
      noShow: logs.filter((l) => l.status === "no_show").length,
      lastDate: done.length ? done[done.length - 1].date : null,
    },
    canSeeAllTeachers: admin,
  });
});

/** Paket bu eğitmenin ve bu öğrencinin mi */
async function ownPackage(req: AuthRequest, packageId: number, studentId?: number) {
  const r = await pool.query(`SELECT * FROM lesson_packages WHERE id = $1`, [packageId]);
  const p = r.rows[0];
  if (!p) return null;
  if (req.userRole !== "admin" && p.teacher_id !== req.userId) return null;
  if (studentId !== undefined && p.student_id !== studentId) return null;
  return p;
}

router.post("/teacher/students/:studentId/lesson-logs", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const studentId = Number(req.params.studentId);
  if (!(await canAccessStudent(req, studentId))) return res.status(404).json({ error: "Öğrenci bulunamadı" });
  const p = parseLessonLog(req.body ?? {}, false);
  if ("error" in p) return res.status(400).json({ error: p.error });
  if (p.v.package_id && !(await ownPackage(req, Number(p.v.package_id), studentId))) return res.status(400).json({ error: "Paket bulunamadı" });
  const r = await pool.query(
    `INSERT INTO lesson_logs (teacher_id, student_id, package_id, lesson_date, duration_min, topic, status, note)
     VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8)
     RETURNING id, package_id, teacher_id, lesson_date::text AS lesson_date, duration_min, topic, status, note`,
    [req.userId, studentId, p.v.package_id ?? null, p.v.lesson_date, p.v.duration_min, p.v.topic, p.v.status, p.v.note],
  );
  return res.status(201).json({ lesson: mapLog(r.rows[0]) });
});

async function ownLog(req: AuthRequest, id: number) {
  const r = await pool.query(`SELECT * FROM lesson_logs WHERE id = $1`, [id]);
  const l = r.rows[0];
  if (!l) return null;
  if (req.userRole !== "admin" && l.teacher_id !== req.userId) return null;
  return l;
}

router.patch("/teacher/lesson-logs/:id", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const l = await ownLog(req, Number(req.params.id));
  if (!l) return res.status(404).json({ error: "Ders kaydı bulunamadı" });
  const p = parseLessonLog(req.body ?? {}, true);
  if ("error" in p) return res.status(400).json({ error: p.error });
  if (p.v.package_id && !(await ownPackage(req, Number(p.v.package_id), l.student_id))) return res.status(400).json({ error: "Paket bulunamadı" });
  const keys = Object.keys(p.v);
  if (!keys.length) return res.status(400).json({ error: "Değişiklik yok" });
  const r = await pool.query(
    `UPDATE lesson_logs SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(", ")}, updated_at = NOW() WHERE id = $${keys.length + 1}
     RETURNING id, package_id, teacher_id, lesson_date::text AS lesson_date, duration_min, topic, status, note`,
    [...keys.map((k) => p.v[k]), l.id],
  );
  return res.json({ lesson: mapLog(r.rows[0]) });
});

router.delete("/teacher/lesson-logs/:id", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const l = await ownLog(req, Number(req.params.id));
  if (!l) return res.status(404).json({ error: "Ders kaydı bulunamadı" });
  await pool.query(`DELETE FROM lesson_logs WHERE id = $1`, [l.id]);
  return res.json({ ok: true });
});

function parsePackage(b: any): { name: string; planned: number | null } | { error: string } {
  const name = text(b?.name, 120);
  if (!name) return { error: "Paket adı gerekli" };
  let planned: number | null = null;
  if (b?.plannedLessons !== undefined && b?.plannedLessons !== null && b?.plannedLessons !== "") {
    planned = Number(b.plannedLessons);
    if (!Number.isInteger(planned) || planned < 1 || planned > 500) return { error: "Ders sayısı 1–500 arasında olmalı" };
  }
  return { name, planned };
}

router.post("/teacher/students/:studentId/lesson-packages", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const studentId = Number(req.params.studentId);
  if (!(await canAccessStudent(req, studentId))) return res.status(404).json({ error: "Öğrenci bulunamadı" });
  const p = parsePackage(req.body ?? {});
  if ("error" in p) return res.status(400).json({ error: p.error });
  const r = await pool.query(
    `INSERT INTO lesson_packages (teacher_id, student_id, name, planned_lessons) VALUES ($1, $2, $3, $4) RETURNING id`,
    [req.userId, studentId, p.name, p.planned],
  );
  return res.status(201).json({ id: r.rows[0].id });
});

router.patch("/teacher/lesson-packages/:id", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const pk = await ownPackage(req, Number(req.params.id));
  if (!pk) return res.status(404).json({ error: "Paket bulunamadı" });
  const p = parsePackage(req.body ?? {});
  if ("error" in p) return res.status(400).json({ error: p.error });
  await pool.query(`UPDATE lesson_packages SET name = $2, planned_lessons = $3 WHERE id = $1`, [pk.id, p.name, p.planned]);
  return res.json({ ok: true });
});

router.delete("/teacher/lesson-packages/:id", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const pk = await ownPackage(req, Number(req.params.id));
  if (!pk) return res.status(404).json({ error: "Paket bulunamadı" });
  const c = await pool.query(`SELECT 1 FROM lesson_logs WHERE package_id = $1 LIMIT 1`, [pk.id]);
  if (c.rows.length) return res.status(409).json({ error: "Pakette ders kaydı var; önce dersleri silin ya da başka pakete taşıyın." });
  await pool.query(`DELETE FROM lesson_packages WHERE id = $1`, [pk.id]);
  return res.json({ ok: true });
});

// ─── Yönetici: günlüğü olan öğrenciler ────────────────────────────────────
router.get("/admin/lesson-logs/students", authMiddleware, requireRole("admin"), async (_req: AuthRequest, res) => {
  const r = await pool.query(
    `SELECT u.id, u.first_name, u.last_name, u.email,
            COUNT(*) FILTER (WHERE l.status = 'done')::int AS done,
            COALESCE(SUM(l.duration_min) FILTER (WHERE l.status = 'done'), 0)::int AS minutes,
            MAX(l.lesson_date)::text AS last_date,
            STRING_AGG(DISTINCT TRIM(COALESCE(t.first_name,'') || ' ' || COALESCE(t.last_name,'')), ', ') AS teachers
       FROM lesson_logs l
       JOIN users u ON u.id = l.student_id
       LEFT JOIN users t ON t.id = l.teacher_id
      GROUP BY u.id ORDER BY MAX(l.lesson_date) DESC LIMIT 500`,
  );
  res.json({
    students: r.rows.map((s: any) => ({
      id: s.id, name: `${s.first_name ?? ""} ${s.last_name ?? ""}`.trim(), email: s.email,
      done: s.done, minutes: s.minutes, lastDate: s.last_date, teachers: s.teachers,
    })),
  });
});

export default router;
