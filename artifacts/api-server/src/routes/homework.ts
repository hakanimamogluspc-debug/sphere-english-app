/**
 * Ödevler — eğitmen PDF yükler, yapay zekâ doldurulabilir forma çevirir, eğitmen kontrol edip öğrencilere atar;
 * öğrenci uygulamada doldurup gönderir, doldurulmuş ödev PDF olarak eğitmene e-postayla gider; eğitmen yorum + puan verir.
 *
 * Eğitmen (teacher | admin) — eğitmen yalnızca kendi ödevlerini ve kendi gruplarındaki öğrencileri görür:
 *   GET    /teacher/homework                         → ödevlerim + sayılar
 *   POST   /teacher/homework                         → (multipart: title, file, mode) oluştur; mode=form ise forma çevirmeyi başlat,
 *                                                       mode=pdf ise çevirmeden hazır (okuma metni vb.: öğrenci okur, "tamamladım" der)
 *   GET    /teacher/homework/:id                     → form + atamalar
 *   PATCH  /teacher/homework/:id                     → başlık / form (form yalnızca kimseye atanmadıysa)
 *   POST   /teacher/homework/:id/retry               → PDF'i yeniden forma çevir
 *   DELETE /teacher/homework/:id
 *   GET    /teacher/homework/:id/pdf                 → eğitmenin yüklediği PDF
 *   POST   /teacher/homework/:id/assign              → { studentIds }
 *   DELETE /teacher/homework/assignments/:aid        → atamayı geri al (gönderilmediyse)
 *   GET    /teacher/homework/assignments/:aid        → öğrencinin cevapları
 *   GET    /teacher/homework/assignments/:aid/pdf    → doldurulmuş ödev (PDF)
 *   POST   /teacher/homework/assignments/:aid/grade  → { feedback, score? }
 *
 * Öğrenci:
 *   GET    /student/homework                         → ödevlerim
 *   GET    /student/homework/:aid                    → form + cevaplarım + değerlendirme
 *   PUT    /student/homework/:aid/draft              → { answers } taslak kaydet
 *   POST   /student/homework/:aid/submit             → { answers } gönder (tekrar gönderilemez)
 *   GET    /student/homework/:aid/pdf                → eğitmenin yüklediği PDF
 */

import { Router, type Response } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { authMiddleware, requireRole, type AuthRequest } from "../middlewares/auth.js";
import { storageEnabled, putObject, getObjectBuffer, deleteObject, safeFilename } from "../lib/object-storage.js";
import { sendEmail } from "../lib/email.js";
import { createNotification } from "../lib/notifications.js";
import {
  MAX_PDF_BYTES, inspectPdf, extractForm, sanitizeForm, sanitizeAnswers, questionCount, unansweredNumbers,
  renderFilledPdf, filledPdfName, type HomeworkForm, type HomeworkAnswers,
} from "../lib/homework.js";

const router = Router();
const teacherOnly = requireRole("teacher", "admin");
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PDF_BYTES } });
const appUrl = () => process.env.APP_URL ?? "https://app.sphereenglish.com";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fullName = (r: { first_name?: string | null; last_name?: string | null }) => `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() || "Öğrenci";

// ─── Yardımcılar ──────────────────────────────────────────────────────────

/** Ödev eğitmenin kendisine mi ait (admin hepsine erişir) */
async function ownedHomework(req: AuthRequest, id: number) {
  const r = await pool.query(`SELECT * FROM homework WHERE id = $1`, [id]);
  const h = r.rows[0];
  if (!h) return null;
  if (req.userRole !== "admin" && h.teacher_id !== req.userId) return null;
  return h;
}

/** Atama + ödevi; eğitmen kendi ödevinin atamasını görür */
async function ownedAssignment(req: AuthRequest, aid: number) {
  const r = await pool.query(
    `SELECT a.*, h.title, h.form, h.mode, h.teacher_id, u.first_name, u.last_name, u.email AS student_email
       FROM homework_assignments a
       JOIN homework h ON h.id = a.homework_id
       JOIN users u ON u.id = a.student_id
      WHERE a.id = $1`, [aid],
  );
  const a = r.rows[0];
  if (!a) return null;
  if (req.userRole !== "admin" && a.teacher_id !== req.userId) return null;
  return a;
}

async function readPdf(h: { pdf_storage_key: string | null; pdf_base64: string | null }): Promise<Buffer> {
  if (h.pdf_storage_key) return getObjectBuffer(h.pdf_storage_key);
  if (h.pdf_base64) return Buffer.from(h.pdf_base64, "base64");
  throw new Error("Ödev PDF'i bulunamadı");
}

function sendPdf(res: Response, buf: Buffer, filename: string) {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${safeFilename(filename)}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(buf);
}

/** PDF'i arka planda forma çevirir; sonuç homework.status alanına yazılır (ready | failed). */
function startExtraction(id: number, pdf: Buffer, title: string) {
  void (async () => {
    try {
      const form = await extractForm(pdf, title);
      await pool.query(`UPDATE homework SET form = $2::jsonb, status = 'ready', error = NULL, updated_at = NOW() WHERE id = $1`, [id, JSON.stringify(form)]);
    } catch (e: any) {
      console.error(`[homework] forma çevirme başarısız id=${id}:`, e?.message);
      await pool.query(`UPDATE homework SET status = 'failed', error = $2, updated_at = NOW() WHERE id = $1`, [id, String(e?.message ?? e).slice(0, 500)])
        .catch(() => undefined);
    }
  })();
}

/** Eğitmenin atayabileceği öğrenciler: kendi gruplarındakiler (admin: tüm öğrenciler) */
async function allowedStudentIds(req: AuthRequest, ids: number[]): Promise<number[]> {
  if (!ids.length) return [];
  const r = req.userRole === "admin"
    ? await pool.query(`SELECT id FROM users WHERE role = 'student' AND id = ANY($1::int[])`, [ids])
    : await pool.query(
        `SELECT DISTINCT gm.student_id AS id FROM group_members gm
           JOIN groups g ON g.id = gm.group_id
          WHERE g.teacher_id = $1 AND gm.student_id = ANY($2::int[])`, [req.userId, ids]);
  return r.rows.map((x: any) => Number(x.id));
}

function mapAssignment(a: any) {
  return {
    id: a.id, studentId: a.student_id, studentName: fullName(a), studentEmail: a.student_email ?? undefined,
    status: a.status, assignedAt: a.created_at, submittedAt: a.submitted_at, gradedAt: a.graded_at,
    score: a.score, feedback: a.feedback,
  };
}

// ─── Eğitmen ──────────────────────────────────────────────────────────────

router.get("/teacher/homework", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const all = req.userRole === "admin";
  const r = await pool.query(
    `SELECT h.id, h.title, h.status, h.error, h.pdf_filename, h.created_at, h.mode,
            COALESCE(jsonb_array_length(h.form->'sections'), 0) AS section_count,
            (SELECT COUNT(*) FROM homework_assignments a WHERE a.homework_id = h.id)::int AS assigned,
            (SELECT COUNT(*) FROM homework_assignments a WHERE a.homework_id = h.id AND a.status = 'submitted')::int AS waiting,
            (SELECT COUNT(*) FROM homework_assignments a WHERE a.homework_id = h.id AND a.status = 'graded')::int AS graded
       FROM homework h
      WHERE ($1::boolean OR h.teacher_id = $2)
      ORDER BY h.created_at DESC LIMIT 300`, [all, req.userId],
  );
  res.json({
    homework: r.rows.map((h: any) => ({
      id: h.id, title: h.title, status: h.status, error: h.error, pdfFilename: h.pdf_filename, createdAt: h.created_at, mode: h.mode,
      assigned: h.assigned, waiting: h.waiting, graded: h.graded,
    })),
  });
});

router.post("/teacher/homework", authMiddleware, teacherOnly, (req: AuthRequest, res, next) => {
  upload.single("file")(req, res, (err: any) => {
    if (err) return res.status(400).json({ error: err?.code === "LIMIT_FILE_SIZE" ? "PDF en fazla 10 MB olabilir." : "Dosya yüklenemedi." });
    return next();
  });
}, async (req: AuthRequest, res) => {
  const title = String(req.body?.title ?? "").trim().slice(0, 200);
  const file = (req as any).file as { buffer: Buffer; originalname: string } | undefined;
  if (!title) return res.status(400).json({ error: "Ödev başlığı gerekli" });
  if (!file?.buffer?.length) return res.status(400).json({ error: "PDF dosyası gerekli" });
  try {
    await inspectPdf(file.buffer);
  } catch (e: any) {
    return res.status(400).json({ error: e?.message ?? "PDF okunamadı" });
  }
  const filename = safeFilename(file.originalname || "odev.pdf");
  let key: string | null = null;
  let b64: string | null = null;
  if (storageEnabled()) {
    key = `homework/${req.userId}/${randomUUID()}-${filename}`;
    await putObject(key, file.buffer, "application/pdf");
  } else {
    b64 = file.buffer.toString("base64");
  }
  // mode=pdf: forma çevrilmez (yapay zekâ çağrısı yok), ödev hemen atanabilir
  const pdfOnly = req.body?.mode === "pdf";
  const r = await pool.query(
    `INSERT INTO homework (teacher_id, title, pdf_filename, pdf_storage_key, pdf_base64, status, mode, form)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb) RETURNING id`,
    [req.userId, title, filename, key, b64, pdfOnly ? "ready" : "processing", pdfOnly ? "pdf" : "form", pdfOnly ? JSON.stringify({ sections: [] }) : null],
  );
  const id = Number(r.rows[0].id);
  if (!pdfOnly) startExtraction(id, file.buffer, title);
  return res.status(201).json({ id, status: pdfOnly ? "ready" : "processing", mode: pdfOnly ? "pdf" : "form" });
});

router.get("/teacher/homework/:id", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const h = await ownedHomework(req, Number(req.params.id));
  if (!h) return res.status(404).json({ error: "Ödev bulunamadı" });
  const a = await pool.query(
    `SELECT a.*, u.first_name, u.last_name, u.email AS student_email
       FROM homework_assignments a JOIN users u ON u.id = a.student_id
      WHERE a.homework_id = $1 ORDER BY (a.status = 'submitted') DESC, u.first_name, u.last_name`, [h.id],
  );
  return res.json({
    homework: {
      id: h.id, title: h.title, status: h.status, error: h.error, pdfFilename: h.pdf_filename, createdAt: h.created_at, mode: h.mode,
      form: h.form ?? { sections: [] },
      // Öğrenciye atandıktan sonra sorular değiştirilemez (verilmiş cevaplar anlamını yitirir)
      formLocked: a.rows.length > 0,
    },
    assignments: a.rows.map(mapAssignment),
  });
});

router.patch("/teacher/homework/:id", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const h = await ownedHomework(req, Number(req.params.id));
  if (!h) return res.status(404).json({ error: "Ödev bulunamadı" });
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (req.body?.title !== undefined) {
    const t = String(req.body.title).trim().slice(0, 200);
    if (!t) return res.status(400).json({ error: "Ödev başlığı gerekli" });
    vals.push(t); sets.push(`title = $${vals.length}`);
  }
  if (req.body?.form !== undefined) {
    const c = await pool.query(`SELECT 1 FROM homework_assignments WHERE homework_id = $1 LIMIT 1`, [h.id]);
    if (c.rows.length) return res.status(409).json({ error: "Bu ödev öğrencilere atandı; sorular artık değiştirilemez." });
    const form = sanitizeForm(req.body.form);
    if (questionCount(form) === 0) return res.status(400).json({ error: "Formda en az bir soru olmalı" });
    vals.push(JSON.stringify(form)); sets.push(`form = $${vals.length}::jsonb`);
    sets.push(`status = 'ready'`, `error = NULL`, `mode = 'form'`);
  }
  if (!sets.length) return res.status(400).json({ error: "Değişiklik yok" });
  vals.push(h.id);
  await pool.query(`UPDATE homework SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $${vals.length}`, vals);
  return res.json({ ok: true });
});

router.post("/teacher/homework/:id/retry", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const h = await ownedHomework(req, Number(req.params.id));
  if (!h) return res.status(404).json({ error: "Ödev bulunamadı" });
  if (h.status === "processing") return res.status(409).json({ error: "Ödev şu anda forma çevriliyor" });
  const c = await pool.query(`SELECT 1 FROM homework_assignments WHERE homework_id = $1 LIMIT 1`, [h.id]);
  if (c.rows.length) return res.status(409).json({ error: "Bu ödev öğrencilere atandı; yeniden çevrilemez." });
  const pdf = await readPdf(h);
  // PDF olarak yüklenmiş ödev de sonradan forma çevrilebilir
  await pool.query(`UPDATE homework SET status = 'processing', mode = 'form', error = NULL, updated_at = NOW() WHERE id = $1`, [h.id]);
  startExtraction(h.id, pdf, h.title);
  return res.json({ ok: true, status: "processing" });
});

router.delete("/teacher/homework/:id", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const h = await ownedHomework(req, Number(req.params.id));
  if (!h) return res.status(404).json({ error: "Ödev bulunamadı" });
  await pool.query(`DELETE FROM homework WHERE id = $1`, [h.id]);
  if (h.pdf_storage_key) await deleteObject(h.pdf_storage_key).catch((e) => console.warn("[homework] depodan silinemedi:", e?.message));
  return res.json({ ok: true });
});

router.get("/teacher/homework/:id/pdf", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const h = await ownedHomework(req, Number(req.params.id));
  if (!h) return res.status(404).json({ error: "Ödev bulunamadı" });
  return sendPdf(res, await readPdf(h), h.pdf_filename || "odev.pdf");
});

router.post("/teacher/homework/:id/assign", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const h = await ownedHomework(req, Number(req.params.id));
  if (!h) return res.status(404).json({ error: "Ödev bulunamadı" });
  if (h.status !== "ready" || (h.mode !== "pdf" && questionCount(sanitizeForm(h.form)) === 0)) {
    return res.status(409).json({ error: "Ödev formu henüz hazır değil" });
  }
  const ids = [...new Set((Array.isArray(req.body?.studentIds) ? req.body.studentIds : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0))] as number[];
  if (!ids.length) return res.status(400).json({ error: "En az bir öğrenci seçin" });
  const allowed = await allowedStudentIds(req, ids);
  if (!allowed.length) return res.status(403).json({ error: "Seçilen öğrenciler sizin öğrenciniz değil" });

  const ins = await pool.query(
    `INSERT INTO homework_assignments (homework_id, student_id)
     SELECT $1, x FROM unnest($2::int[]) AS x
     ON CONFLICT (homework_id, student_id) DO NOTHING
     RETURNING id, student_id`, [h.id, allowed],
  );
  // Öğrenciye uygulama içi bildirim (e-posta gönderilmez)
  for (const row of ins.rows) {
    void createNotification({
      userId: Number(row.student_id), kind: "new_homework" as any, title: "Yeni ödevin var",
      body: `Eğitmenin "${h.title}" ödevini verdi.`, actionUrl: `/student/homework/${row.id}`,
      iconKind: "book", sendEmail: false, dedupeKey: `homework-assigned-${row.id}`,
    }).catch(() => undefined);
  }
  return res.json({ ok: true, assigned: ins.rows.length, skipped: ids.length - ins.rows.length });
});

router.delete("/teacher/homework/assignments/:aid", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const a = await ownedAssignment(req, Number(req.params.aid));
  if (!a) return res.status(404).json({ error: "Atama bulunamadı" });
  if (a.status !== "assigned") return res.status(409).json({ error: "Öğrenci ödevi gönderdi; atama geri alınamaz." });
  await pool.query(`DELETE FROM homework_assignments WHERE id = $1`, [a.id]);
  return res.json({ ok: true });
});

router.get("/teacher/homework/assignments/:aid", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const a = await ownedAssignment(req, Number(req.params.aid));
  if (!a) return res.status(404).json({ error: "Atama bulunamadı" });
  return res.json({
    assignment: { ...mapAssignment(a), homeworkId: a.homework_id, title: a.title, mode: a.mode },
    form: a.form ?? { sections: [] },
    // Taslak cevaplar eğitmene gösterilmez; yalnızca gönderilmiş ödevin cevapları
    answers: a.status === "assigned" ? {} : (a.answers ?? {}),
  });
});

async function filledPdfFor(a: any): Promise<{ buf: Buffer; name: string }> {
  const t = await pool.query(`SELECT first_name, last_name FROM users WHERE id = $1`, [a.teacher_id]);
  const form = sanitizeForm(a.form) as HomeworkForm;
  const buf = await renderFilledPdf({
    title: a.title, studentName: fullName(a), teacherName: t.rows[0] ? fullName(t.rows[0]) : "Eğitmen",
    submittedAt: new Date(a.submitted_at ?? Date.now()), form, answers: (a.answers ?? {}) as HomeworkAnswers,
    feedback: a.status === "graded" ? a.feedback : null, score: a.status === "graded" ? a.score : null,
  });
  return { buf, name: filledPdfName(a.title, fullName(a)) };
}

router.get("/teacher/homework/assignments/:aid/pdf", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const a = await ownedAssignment(req, Number(req.params.aid));
  if (!a) return res.status(404).json({ error: "Atama bulunamadı" });
  if (a.status === "assigned") return res.status(409).json({ error: "Öğrenci ödevi henüz göndermedi" });
  if (a.mode === "pdf") return res.status(409).json({ error: "Bu ödev form değil; doldurulmuş PDF yok." });
  const { buf, name } = await filledPdfFor(a);
  return sendPdf(res, buf, name);
});

router.post("/teacher/homework/assignments/:aid/grade", authMiddleware, teacherOnly, async (req: AuthRequest, res) => {
  const a = await ownedAssignment(req, Number(req.params.aid));
  if (!a) return res.status(404).json({ error: "Atama bulunamadı" });
  if (a.status === "assigned") return res.status(409).json({ error: "Öğrenci ödevi henüz göndermedi" });
  const feedback = String(req.body?.feedback ?? "").trim().slice(0, 4000);
  const rawScore = req.body?.score;
  let score: number | null = null;
  if (rawScore !== undefined && rawScore !== null && rawScore !== "") {
    score = Number(rawScore);
    if (!Number.isInteger(score) || score < 0 || score > 100) return res.status(400).json({ error: "Puan 0–100 arasında tam sayı olmalı" });
  }
  if (!feedback && score === null) return res.status(400).json({ error: "Yorum ya da puan girin" });
  const first = a.status !== "graded";
  await pool.query(
    `UPDATE homework_assignments SET status = 'graded', feedback = $2, score = $3, graded_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [a.id, feedback || null, score],
  );
  void createNotification({
    userId: Number(a.student_id), kind: "homework_graded" as any,
    title: first ? "Ödevin değerlendirildi" : "Ödev değerlendirmen güncellendi",
    body: `"${a.title}" ödevine eğitmenin geri bildirim verdi${score !== null ? ` (puan: ${score}/100)` : ""}.`,
    actionUrl: `/student/homework/${a.id}`, iconKind: "check", sendEmail: false,
  }).catch(() => undefined);
  return res.json({ ok: true });
});

// ─── Öğrenci ──────────────────────────────────────────────────────────────

/** PDF ödevinde (form yok) öğrencinin eğitmene notu answers içinde bu anahtarla saklanır */
const NOTE_KEY = "_note";
function pdfModeAnswers(body: any): HomeworkAnswers {
  const note = (typeof body?.note === "string" ? body.note : "").trim().slice(0, 3000);
  return note ? { [NOTE_KEY]: note } : {};
}

function submissionMailHtml(o: { heading: string; lines: string[]; link: string }): string {
  return `<!DOCTYPE html><html lang="tr"><body style="margin:0;padding:24px 12px;background:#eef2f7;font-family:Arial,sans-serif;color:#1e293b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="600" style="max-width:600px;width:100%;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:#1e3a6e;padding:26px 28px"><div style="font-size:11px;letter-spacing:2px;color:#4dcfff;font-weight:700">ÖDEV TESLİMİ</div>
<div style="font-size:21px;font-weight:700;color:#fff;margin-top:6px">${o.heading}</div></td></tr>
<tr><td style="padding:24px 28px;font-size:15px;line-height:1.6">
${o.lines.map((l) => `<p style="margin:0 0 10px">${l}</p>`).join("")}
<a href="${o.link}" style="display:inline-block;margin-top:8px;background:#1e3a6e;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px">Ödevi değerlendir</a>
</td></tr></table></td></tr></table></body></html>`;
}

async function myAssignment(req: AuthRequest, aid: number) {
  const r = await pool.query(
    `SELECT a.*, h.title, h.form, h.mode, h.teacher_id, h.pdf_storage_key, h.pdf_base64, h.pdf_filename,
            u.first_name, u.last_name,
            t.first_name AS t_first, t.last_name AS t_last, t.email AS t_email
       FROM homework_assignments a
       JOIN homework h ON h.id = a.homework_id
       JOIN users u ON u.id = a.student_id
       LEFT JOIN users t ON t.id = h.teacher_id
      WHERE a.id = $1 AND a.student_id = $2`, [aid, req.userId],
  );
  return r.rows[0] ?? null;
}

router.get("/student/homework", authMiddleware, async (req: AuthRequest, res) => {
  const r = await pool.query(
    `SELECT a.id, a.status, a.created_at, a.submitted_at, a.graded_at, a.score, h.title, h.mode,
            t.first_name AS t_first, t.last_name AS t_last
       FROM homework_assignments a
       JOIN homework h ON h.id = a.homework_id
       LEFT JOIN users t ON t.id = h.teacher_id
      WHERE a.student_id = $1
      ORDER BY (a.status = 'assigned') DESC, a.created_at DESC LIMIT 200`, [req.userId],
  );
  res.json({
    homework: r.rows.map((a: any) => ({
      id: a.id, title: a.title, mode: a.mode, status: a.status, assignedAt: a.created_at, submittedAt: a.submitted_at,
      gradedAt: a.graded_at, score: a.score, teacherName: fullName({ first_name: a.t_first, last_name: a.t_last }),
    })),
  });
});

router.get("/student/homework/:aid", authMiddleware, async (req: AuthRequest, res) => {
  const a = await myAssignment(req, Number(req.params.aid));
  if (!a) return res.status(404).json({ error: "Ödev bulunamadı" });
  return res.json({
    assignment: {
      id: a.id, title: a.title, mode: a.mode, status: a.status, assignedAt: a.created_at, submittedAt: a.submitted_at, gradedAt: a.graded_at,
      score: a.status === "graded" ? a.score : null, feedback: a.status === "graded" ? a.feedback : null,
      teacherName: fullName({ first_name: a.t_first, last_name: a.t_last }),
    },
    form: a.form ?? { sections: [] },
    answers: a.answers ?? {},
  });
});

router.put("/student/homework/:aid/draft", authMiddleware, async (req: AuthRequest, res) => {
  const a = await myAssignment(req, Number(req.params.aid));
  if (!a) return res.status(404).json({ error: "Ödev bulunamadı" });
  if (a.status !== "assigned") return res.status(409).json({ error: "Bu ödev gönderildi; artık değiştirilemez." });
  const answers = a.mode === "pdf" ? pdfModeAnswers(req.body) : sanitizeAnswers(sanitizeForm(a.form), req.body?.answers);
  await pool.query(`UPDATE homework_assignments SET answers = $2::jsonb, updated_at = NOW() WHERE id = $1`, [a.id, JSON.stringify(answers)]);
  return res.json({ ok: true });
});

router.post("/student/homework/:aid/submit", authMiddleware, async (req: AuthRequest, res) => {
  const a = await myAssignment(req, Number(req.params.aid));
  if (!a) return res.status(404).json({ error: "Ödev bulunamadı" });
  const pdfOnly = a.mode === "pdf";
  const form = sanitizeForm(a.form);
  // PDF ödevinde soru yok: öğrenci "tamamladım" der, isterse eğitmene not yazar
  const answers = pdfOnly ? pdfModeAnswers(req.body) : sanitizeAnswers(form, req.body?.answers);
  if (!pdfOnly && Object.keys(answers).length === 0) return res.status(400).json({ error: "En az bir soruyu cevaplayın" });

  // Tek seferlik: yalnızca 'assigned' durumundaki ödev gönderilebilir (çift tıklama / tekrar gönderim engeli)
  const up = await pool.query(
    `UPDATE homework_assignments SET answers = $2::jsonb, status = 'submitted', submitted_at = NOW(), updated_at = NOW()
      WHERE id = $1 AND status = 'assigned' RETURNING submitted_at`, [a.id, JSON.stringify(answers)],
  );
  if (!up.rows.length) return res.status(409).json({ error: "Bu ödev zaten gönderildi." });

  // Eğitmene e-posta — doldurulmuş ödev PDF ekte. Mail başarısız olsa da gönderim geçerlidir (PDF panelde durur).
  void (async () => {
    try {
      if (!a.t_email) return;
      const studentName = fullName(a);
      const link = `${appUrl()}/teacher/homework?odev=${a.homework_id}&teslim=${a.id}`;
      if (pdfOnly) {
        const note = typeof answers[NOTE_KEY] === "string" ? (answers[NOTE_KEY] as string) : "";
        const r = await sendEmail(a.t_email, `Ödev tamamlandı: ${studentName} — ${a.title}`, submissionMailHtml({
          heading: `${esc(studentName)} ödevini tamamladı`,
          lines: [`<strong>Ödev:</strong> ${esc(a.title)}`, note ? `<strong>Öğrencinin notu:</strong><br>${esc(note).replace(/\n/g, "<br>")}` : "Öğrenci not yazmadı."],
          link,
        }));
        if (!r.ok) console.error(`[homework] eğitmen maili gönderilemedi (atama ${a.id}):`, r.error);
        return;
      }
      const pdf = await renderFilledPdf({
        title: a.title, studentName, teacherName: fullName({ first_name: a.t_first, last_name: a.t_last }),
        submittedAt: new Date(up.rows[0].submitted_at), form, answers,
      });
      const missing = unansweredNumbers(form, answers);
      const html = `<!DOCTYPE html><html lang="tr"><body style="margin:0;padding:24px 12px;background:#eef2f7;font-family:Arial,sans-serif;color:#1e293b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="600" style="max-width:600px;width:100%;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:#1e3a6e;padding:26px 28px"><div style="font-size:11px;letter-spacing:2px;color:#4dcfff;font-weight:700">ÖDEV TESLİMİ</div>
<div style="font-size:21px;font-weight:700;color:#fff;margin-top:6px">${esc(studentName)} ödevini gönderdi</div></td></tr>
<tr><td style="padding:24px 28px;font-size:15px;line-height:1.6">
<p style="margin:0 0 10px"><strong>Ödev:</strong> ${esc(a.title)}</p>
<p style="margin:0 0 10px"><strong>Cevaplanan soru:</strong> ${questionCount(form) - missing.length} / ${questionCount(form)}</p>
<p style="margin:0 0 18px">Doldurulmuş ödev bu e-postanın ekinde PDF olarak yer alıyor. Yorum ve puan vermek için paneli açabilirsiniz.</p>
<a href="${link}" style="display:inline-block;background:#1e3a6e;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px">Ödevi değerlendir</a>
</td></tr></table></td></tr></table></body></html>`;
      const r = await sendEmail(a.t_email, `Ödev teslimi: ${studentName} — ${a.title}`, html, [
        { filename: filledPdfName(a.title, studentName), content: pdf },
      ]);
      if (!r.ok) console.error(`[homework] eğitmen maili gönderilemedi (atama ${a.id}):`, r.error);
    } catch (e: any) {
      console.error(`[homework] teslim maili hatası (atama ${a.id}):`, e?.message);
    }
  })();

  return res.json({ ok: true, status: "submitted" });
});

router.get("/student/homework/:aid/pdf", authMiddleware, async (req: AuthRequest, res) => {
  const a = await myAssignment(req, Number(req.params.aid));
  if (!a) return res.status(404).json({ error: "Ödev bulunamadı" });
  return sendPdf(res, await readPdf(a), a.pdf_filename || "odev.pdf");
});

export default router;
