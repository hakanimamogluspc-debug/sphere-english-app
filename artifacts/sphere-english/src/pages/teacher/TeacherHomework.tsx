import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ClipboardList, Download, FileText, Loader2, Plus, RefreshCw, Search, Trash2, Upload, UserPlus, X, AlertTriangle, Eye, Pencil,
} from "lucide-react";
import HomeworkFormView, {
  hwFetch, openPdf, questionCount, type HwAnswers, type HwForm, type HwQuestion, type HwSection, type QuestionType,
} from "@/components/homework/HomeworkFormView";

/**
 * Eğitmen → Ödevler.
 *   1. PDF yükle → yapay zekâ doldurulabilir forma çevirir (bir iki dakika sürebilir).
 *      İstenirse çevrilmeden "yalnızca PDF" olarak da gönderilir (okuma metni vb.): öğrenci okur, "tamamladım" der.
 *   2. Formu kontrol et / düzelt (öğrenciye atanana kadar düzenlenebilir).
 *   3. Öğrencileri seç ve gönder.
 *   4. Öğrenci gönderince e-posta gelir (doldurulmuş ödev PDF ekte); buradan yorum + puan verilir.
 */

interface HwListItem {
  id: number; title: string; status: "processing" | "ready" | "failed"; error: string | null;
  pdfFilename: string | null; createdAt: string; assigned: number; waiting: number; graded: number; mode: "form" | "pdf";
}
interface Assignment {
  id: number; studentId: number; studentName: string; studentEmail?: string;
  status: "assigned" | "submitted" | "graded"; assignedAt: string; submittedAt: string | null; gradedAt: string | null;
  score: number | null; feedback: string | null;
}
interface HwDetail { mode: "form" | "pdf"; id: number; title: string; status: HwListItem["status"]; error: string | null; pdfFilename: string | null; form: HwForm; formLocked: boolean }
interface Student { id: number; firstName: string; lastName: string; email: string }

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
const TYPE_LABEL: Record<QuestionType, string> = { short: "Kısa cevap", long: "Uzun cevap", choice: "Çoktan seçmeli", blanks: "Boşluk doldurma" };
const A_STATUS: Record<Assignment["status"], { label: string; cls: string }> = {
  assigned: { label: "Bekleniyor", cls: "bg-slate-100 text-slate-600" },
  submitted: { label: "Gönderdi · değerlendir", cls: "bg-amber-100 text-amber-800" },
  graded: { label: "Değerlendirildi", cls: "bg-emerald-100 text-emerald-800" },
};
const inp = "w-full px-3 py-2 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#13a9e0] bg-white";

export default function TeacherHomework() {
  const qs = useMemo(() => new URLSearchParams(window.location.search), []);
  const [openId, setOpenId] = useState<number | null>(Number(qs.get("odev")) || null);
  return openId
    ? <Detail id={openId} initialSubmission={Number(qs.get("teslim")) || null} onBack={() => { setOpenId(null); window.history.replaceState(null, "", window.location.pathname); }} />
    : <List onOpen={setOpenId} />;
}

// ─── Liste + yeni ödev ─────────────────────────────────────────────────────
function List({ onOpen }: { onOpen: (id: number) => void }) {
  const [items, setItems] = useState<HwListItem[] | null>(null);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pdfOnly, setPdfOnly] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => hwFetch("/teacher/homework").then((d) => setItems(d.homework)).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  // Forma çevrilen ödev varken listeyi tazele
  useEffect(() => {
    if (!items?.some((h) => h.status === "processing")) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [items, load]);

  async function create() {
    if (!title.trim()) return setErr("Ödev başlığını yazın.");
    if (!file) return setErr("PDF dosyasını seçin.");
    setBusy(true); setErr("");
    try {
      const fd = new FormData();
      fd.append("title", title.trim());
      fd.append("file", file);
      fd.append("mode", pdfOnly ? "pdf" : "form");
      const d = await hwFetch("/teacher/homework", { method: "POST", body: fd });
      setCreating(false); setTitle(""); setFile(null); setPdfOnly(false);
      onOpen(d.id);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-6">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-[#1e3a6e] flex items-center gap-2"><ClipboardList className="text-[#13a9e0]" /> Ödevler</h1>
          <p className="text-sm text-slate-500 mt-1 max-w-2xl">
            Ödevi PDF olarak yükleyin; sorular doldurulabilir forma çevrilir. Formu kontrol edip öğrencilerinize gönderin.
            Öğrenci ödevi gönderince doldurulmuş hali e-postanıza PDF olarak gelir.
          </p>
        </div>
        <button onClick={() => { setCreating(true); setErr(""); }} className="px-4 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2"><Plus size={16} /> Yeni ödev</button>
      </div>

      {err && <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}

      {creating && (
        <div className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-[#1e3a6e]">Yeni ödev</h2>
            <button onClick={() => setCreating(false)} className="p-1 text-slate-400" aria-label="Kapat"><X size={18} /></button>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500">Başlık *</label>
            <input className={inp} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Örn. Ünite 3 — Şikâyet e-postaları" />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500">Ödev PDF'i * (en fazla 10 MB, 20 sayfa)</label>
            <label className="mt-1 flex items-center gap-3 rounded-lg border-2 border-dashed border-slate-300 px-4 py-4 cursor-pointer hover:border-[#13a9e0]">
              <Upload size={18} className="text-[#0e7da6]" />
              <span className="text-sm text-slate-600 truncate">{file ? file.name : "PDF seçmek için tıklayın"}</span>
              <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <p className="text-[11px] text-slate-400 mt-1">Metni seçilebilen PDF'ler en iyi sonucu verir; taranmış (fotoğraf) sayfalar eksik okunabilir.</p>
          </div>
          <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 cursor-pointer">
            <input type="checkbox" checked={pdfOnly} onChange={(e) => setPdfOnly(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#1e3a6e]" />
            <span className="text-sm text-slate-700">
              <span className="font-semibold">Forma çevirme, yalnızca PDF olarak gönder</span>
              <span className="block text-xs text-slate-500 mt-0.5">Okuma metni gibi soru içermeyen ödevler için. Öğrenci PDF'i okur, "Tamamladım" der; isterse size not yazar.</span>
            </span>
          </label>
          <div className="flex justify-end">
            <button onClick={create} disabled={busy} className="px-5 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50">
              {busy && <Loader2 size={15} className="animate-spin" />} {pdfOnly ? "Yükle" : "Yükle ve forma çevir"}
            </button>
          </div>
        </div>
      )}

      {!items && !err && <div className="py-16 text-center"><Loader2 className="w-7 h-7 animate-spin text-[#13a9e0] mx-auto" /></div>}
      {items && items.length === 0 && !creating && (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-sm text-slate-500 text-center">Henüz ödev yok. "Yeni ödev" ile ilk ödevinizi yükleyin.</div>
      )}
      <div className="space-y-3">
        {items?.map((h) => (
          <button key={h.id} onClick={() => onOpen(h.id)} className="w-full text-left rounded-2xl border border-slate-200 bg-white p-4 hover:border-[#13a9e0] transition flex items-center gap-4">
            <div className="flex-1 min-w-0">
              <div className="font-bold text-[#1e3a6e] truncate">{h.title}</div>
              <div className="text-xs text-slate-500 mt-0.5">
                {h.status === "processing" && <span className="inline-flex items-center gap-1 text-[#0e7da6] font-semibold"><Loader2 size={12} className="animate-spin" /> Forma çevriliyor…</span>}
                {h.status === "failed" && <span className="text-red-600 font-semibold">Çevrilemedi · açıp yeniden deneyin</span>}
                {h.status === "ready" && <>{h.mode === "pdf" ? "Yalnızca PDF · " : ""}{h.assigned === 0 ? "Hazır · henüz kimseye atanmadı" : `${h.assigned} öğrenciye atandı · ${h.graded} değerlendirildi`}</>}
              </div>
            </div>
            {h.waiting > 0 && <span className="shrink-0 rounded-full bg-amber-100 text-amber-800 text-xs font-bold px-2.5 py-1">{h.waiting} teslim bekliyor</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── Ödev detayı ───────────────────────────────────────────────────────────
function Detail({ id, initialSubmission, onBack }: { id: number; initialSubmission: number | null; onBack: () => void }) {
  const [hw, setHw] = useState<HwDetail | null>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"form" | "students">(initialSubmission ? "students" : "form");
  const [editing, setEditing] = useState(false);
  const [picker, setPicker] = useState(false);
  const [submission, setSubmission] = useState<number | null>(initialSubmission);

  const load = useCallback(() =>
    hwFetch(`/teacher/homework/${id}`)
      .then((d) => { setHw(d.homework); setAssignments(d.assignments); })
      .catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (hw?.status !== "processing") return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [hw?.status, load]);

  async function act(fn: () => Promise<unknown>) {
    setErr("");
    try { await fn(); await load(); } catch (e: any) { setErr(e.message); }
  }

  if (!hw) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-6">
        <button onClick={onBack} className="text-sm text-[#0e7da6] inline-flex items-center gap-1 mb-3"><ArrowLeft size={15} /> Ödevler</button>
        {err ? <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>
          : <div className="py-16 text-center"><Loader2 className="w-7 h-7 animate-spin text-[#13a9e0] mx-auto" /></div>}
      </div>
    );
  }

  const total = questionCount(hw.form);
  const waiting = assignments.filter((a) => a.status === "submitted").length;

  return (
    <div className="max-w-4xl mx-auto px-4 py-6">
      <button onClick={onBack} className="text-sm text-[#0e7da6] inline-flex items-center gap-1 mb-3"><ArrowLeft size={15} /> Ödevler</button>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold text-[#1e3a6e]">{hw.title}</h1>
          <p className="text-sm text-slate-500 mt-0.5">{hw.mode === "pdf" ? "Yalnızca PDF" : `${total} soru`} · {assignments.length} öğrenci</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => openPdf(`/teacher/homework/${id}/pdf`, hw.pdfFilename ?? "odev.pdf").catch((e) => setErr(e.message))}
            className="px-3 py-2 rounded-lg border border-slate-200 text-sm inline-flex items-center gap-1.5 text-slate-600"><FileText size={15} /> Orijinal PDF</button>
          <button onClick={() => { if (window.confirm("Ödev ve tüm teslimleri silinsin mi? Bu işlem geri alınamaz.")) hwFetch(`/teacher/homework/${id}`, { method: "DELETE" }).then(onBack).catch((e) => setErr(e.message)); }}
            className="px-3 py-2 rounded-lg border border-slate-200 text-sm inline-flex items-center gap-1.5 text-red-600"><Trash2 size={15} /> Sil</button>
        </div>
      </div>

      {err && <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}

      <div className="flex gap-1 mt-5 mb-4 border-b border-slate-200">
        {([["form", "Form"], ["students", `Öğrenciler${waiting ? ` (${waiting} teslim)` : ""}`]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm font-bold border-b-2 -mb-px ${tab === k ? "border-[#1e3a6e] text-[#1e3a6e]" : "border-transparent text-slate-500"}`}>{label}</button>
        ))}
      </div>

      {tab === "form" && (
        <>
          {hw.status === "processing" && (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <Loader2 className="w-8 h-8 animate-spin text-[#13a9e0] mx-auto" />
              <p className="font-bold text-[#1e3a6e] mt-3">PDF forma çevriliyor…</p>
              <p className="text-sm text-slate-500 mt-1">Bir iki dakika sürebilir. Bu sayfada bekleyebilir ya da sonra dönebilirsiniz.</p>
            </div>
          )}
          {hw.status === "failed" && !editing && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-5">
              <div className="flex gap-2.5 text-red-800"><AlertTriangle size={18} className="shrink-0 mt-0.5" /><div>
                <div className="font-bold">PDF forma çevrilemedi</div>
                <p className="text-sm mt-0.5">{hw.error || "Bilinmeyen hata."}</p>
              </div></div>
              <div className="flex gap-2 mt-4 flex-wrap">
                <button onClick={() => act(() => hwFetch(`/teacher/homework/${id}/retry`, { method: "POST" }))} className="px-4 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2"><RefreshCw size={15} /> Yeniden dene</button>
                <button onClick={() => setEditing(true)} className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold">Soruları elle ekle</button>
              </div>
            </div>
          )}
          {hw.status === "ready" && hw.mode === "pdf" && !editing && (
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="font-bold text-[#1e3a6e]">Bu ödev yalnızca PDF olarak gönderilir</div>
              <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                Forma çevrilmedi. Öğrenci PDF'i uygulamada açıp okur, "Tamamladım" diyerek size bildirir ve isterse not yazar.
                Tamamladığında e-posta alırsınız; yorum ve puan verebilirsiniz.
              </p>
              <div className="flex gap-2 mt-4 flex-wrap">
                <button onClick={() => { setTab("students"); setPicker(true); }} className="px-5 py-2.5 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2"><UserPlus size={16} /> Öğrencilere gönder</button>
                {!hw.formLocked && (
                  <button onClick={() => { if (window.confirm("PDF doldurulabilir forma çevrilsin mi? Bir iki dakika sürebilir.")) act(() => hwFetch(`/teacher/homework/${id}/retry`, { method: "POST" })); }}
                    className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold inline-flex items-center gap-2"><RefreshCw size={15} /> Forma çevir</button>
                )}
              </div>
            </div>
          )}
          {hw.status === "ready" && hw.mode !== "pdf" && !editing && (
            <>
              <div className="mb-3 rounded-xl bg-[#e8eef8] px-4 py-3 text-sm text-slate-700 flex items-center justify-between gap-3 flex-wrap">
                <span>
                  {hw.formLocked
                    ? "Bu ödev öğrencilere atandı; sorular artık değiştirilemez. Aşağıda öğrencinin göreceği hali var."
                    : "Aşağıda öğrencinin göreceği hali var. Yapay zekâ hata yapmış olabilir; göndermeden önce orijinal PDF ile karşılaştırın."}
                </span>
                {!hw.formLocked && (
                  <span className="flex gap-2">
                    <button onClick={() => { if (window.confirm("PDF yeniden forma çevrilsin mi? Yaptığınız düzeltmeler silinir.")) act(() => hwFetch(`/teacher/homework/${id}/retry`, { method: "POST" })); }}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold inline-flex items-center gap-1.5"><RefreshCw size={13} /> Yeniden çevir</button>
                    <button onClick={() => setEditing(true)} className="px-3 py-1.5 rounded-lg bg-[#1e3a6e] text-white text-xs font-bold inline-flex items-center gap-1.5"><Pencil size={13} /> Düzenle</button>
                  </span>
                )}
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6"><HomeworkFormView form={hw.form} answers={{}} readOnly /></div>
              {!hw.formLocked && (
                <div className="flex justify-end mt-4">
                  <button onClick={() => { setTab("students"); setPicker(true); }} className="px-5 py-2.5 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2"><UserPlus size={16} /> Öğrencilere gönder</button>
                </div>
              )}
            </>
          )}
          {editing && (
            <FormEditor initial={hw.form} onCancel={() => setEditing(false)}
              onSave={async (form) => { await hwFetch(`/teacher/homework/${id}`, { method: "PATCH", body: JSON.stringify({ form }) }); setEditing(false); await load(); }} />
          )}
        </>
      )}

      {tab === "students" && (
        <>
          <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
            <p className="text-sm text-slate-500">Öğrenci ödevi gönderince e-postanıza doldurulmuş PDF gelir.</p>
            <button onClick={() => setPicker(true)} disabled={hw.status !== "ready"} className="px-4 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-40"><UserPlus size={16} /> Öğrenci ekle</button>
          </div>
          {hw.status !== "ready" && <div className="mb-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-800">Form hazır olmadan ödev atanamaz. "Form" sekmesine bakın.</div>}
          {assignments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-sm text-slate-500 text-center">Bu ödev henüz kimseye atanmadı.</div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
              {assignments.map((a) => (
                <div key={a.id} className="p-3.5 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{a.studentName}</div>
                    <div className="text-xs text-slate-500">
                      {a.status === "assigned" ? `${fmt(a.assignedAt)} · atandı` : `${fmt(a.submittedAt)} · gönderdi`}
                      {a.status === "graded" && a.score !== null && <> · Puan: <b>{a.score}</b></>}
                    </div>
                  </div>
                  <span className={`shrink-0 text-[11px] font-bold px-2 py-1 rounded-full ${A_STATUS[a.status].cls}`}>{A_STATUS[a.status].label}</span>
                  {a.status === "assigned" ? (
                    <button onClick={() => { if (window.confirm(`${a.studentName} için atama geri alınsın mı?`)) act(() => hwFetch(`/teacher/homework/assignments/${a.id}`, { method: "DELETE" })); }}
                      className="p-1.5 rounded hover:bg-slate-100 text-red-600" aria-label="Atamayı geri al"><Trash2 size={15} /></button>
                  ) : (
                    <button onClick={() => setSubmission(a.id)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-[#1e3a6e] inline-flex items-center gap-1.5"><Eye size={13} /> Aç</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {picker && (
        <StudentPicker assignedIds={assignments.map((a) => a.studentId)} onClose={() => setPicker(false)}
          onAssign={async (ids) => { await hwFetch(`/teacher/homework/${id}/assign`, { method: "POST", body: JSON.stringify({ studentIds: ids }) }); setPicker(false); await load(); }} />
      )}
      {submission && <SubmissionModal aid={submission} onClose={() => setSubmission(null)} onSaved={load} />}
    </div>
  );
}

// ─── Form düzenleyici ──────────────────────────────────────────────────────
function FormEditor({ initial, onSave, onCancel }: { initial: HwForm; onSave: (f: HwForm) => Promise<void>; onCancel: () => void }) {
  const [sections, setSections] = useState<HwSection[]>(() =>
    initial.sections.length ? JSON.parse(JSON.stringify(initial.sections)) : [{ title: "", instructions: "", questions: [] }]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const seq = useRef(0);
  const newQ = (): HwQuestion => ({ id: `yeni-${++seq.current}`, type: "short", text: "", options: [] });

  const setSec = (i: number, patch: Partial<HwSection>) => setSections((p) => p.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const setQ = (i: number, j: number, patch: Partial<HwQuestion>) =>
    setSec(i, { questions: sections[i].questions.map((q, k) => (k === j ? { ...q, ...patch } : q)) });
  const moveQ = (i: number, j: number, d: -1 | 1) => {
    const qs = [...sections[i].questions]; const t = j + d;
    if (t < 0 || t >= qs.length) return;
    [qs[j], qs[t]] = [qs[t], qs[j]]; setSec(i, { questions: qs });
  };

  async function save() {
    setErr("");
    for (const s of sections) for (const q of s.questions) {
      if (!q.text.trim()) return setErr("Metni boş olan soru var; doldurun ya da silin.");
      if (q.type === "choice" && q.options.filter((o) => o.trim()).length < 2) return setErr("Çoktan seçmeli sorularda en az iki şık olmalı.");
      if (q.type === "blanks" && !/_{3,}/.test(q.text)) return setErr("Boşluk doldurma sorularında boşluğu ___ (üç alt çizgi) ile gösterin.");
    }
    if (!sections.some((s) => s.questions.length)) return setErr("En az bir soru ekleyin.");
    setSaving(true);
    try { await onSave({ sections }); } catch (e: any) { setErr(e.message); setSaving(false); }
  }

  let n = 0;
  return (
    <div className="space-y-4">
      {sections.map((s, i) => (
        <div key={i} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center gap-2">
            <input className={`${inp} font-bold`} maxLength={200} value={s.title} onChange={(e) => setSec(i, { title: e.target.value })} placeholder="Bölüm başlığı (örn. Exercise 1)" />
            <button onClick={() => { if (window.confirm("Bölüm ve içindeki sorular silinsin mi?")) setSections((p) => p.filter((_, k) => k !== i)); }}
              className="p-2 rounded hover:bg-slate-100 text-red-600 shrink-0" aria-label="Bölümü sil"><Trash2 size={16} /></button>
          </div>
          <textarea rows={2} maxLength={6000} className={inp} value={s.instructions} onChange={(e) => setSec(i, { instructions: e.target.value })} placeholder="Yönerge / okuma parçası (isteğe bağlı)" />

          {s.questions.map((q, j) => {
            n += 1;
            return (
              <div key={q.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-full bg-[#1e3a6e] text-white text-xs font-bold flex items-center justify-center shrink-0">{n}</span>
                  <select className={`${inp} max-w-[190px]`} value={q.type} onChange={(e) => setQ(i, j, { type: e.target.value as QuestionType })}>
                    {(Object.keys(TYPE_LABEL) as QuestionType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                  </select>
                  <span className="flex-1" />
                  <button onClick={() => moveQ(i, j, -1)} disabled={j === 0} className="px-2 py-1 rounded hover:bg-slate-200 text-slate-500 disabled:opacity-30" aria-label="Yukarı taşı">↑</button>
                  <button onClick={() => moveQ(i, j, 1)} disabled={j === s.questions.length - 1} className="px-2 py-1 rounded hover:bg-slate-200 text-slate-500 disabled:opacity-30" aria-label="Aşağı taşı">↓</button>
                  <button onClick={() => setSec(i, { questions: s.questions.filter((_, k) => k !== j) })} className="p-1.5 rounded hover:bg-slate-200 text-red-600" aria-label="Soruyu sil"><Trash2 size={15} /></button>
                </div>
                <textarea rows={2} maxLength={2000} className={inp} value={q.text} onChange={(e) => setQ(i, j, { text: e.target.value })}
                  placeholder={q.type === "blanks" ? "Cümle; boşlukları ___ ile gösterin. Örn. She ___ the report yesterday." : "Soru metni"} />
                {q.type === "choice" && (
                  <div>
                    <label className="text-[11px] font-bold text-slate-500">Şıklar (her satıra bir şık)</label>
                    <textarea rows={Math.max(3, q.options.length)} className={inp} value={q.options.join("\n")}
                      onChange={(e) => setQ(i, j, { options: e.target.value.split("\n").slice(0, 8) })} placeholder={"went\ngo\ngone"} />
                  </div>
                )}
              </div>
            );
          })}
          <button onClick={() => setSec(i, { questions: [...s.questions, newQ()] })} className="text-sm font-bold text-[#0e7da6] inline-flex items-center gap-1"><Plus size={15} /> Soru ekle</button>
        </div>
      ))}
      <button onClick={() => setSections((p) => [...p, { title: "", instructions: "", questions: [] }])} className="text-sm font-bold text-[#0e7da6] inline-flex items-center gap-1"><Plus size={15} /> Bölüm ekle</button>

      {err && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}
      <div className="flex justify-end gap-2 sticky bottom-0 bg-white/95 backdrop-blur py-3 border-t border-slate-200">
        <button onClick={onCancel} disabled={saving} className="px-4 py-2 rounded-lg border border-slate-200 text-sm">Vazgeç</button>
        <button onClick={save} disabled={saving} className="px-5 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50">
          {saving && <Loader2 size={15} className="animate-spin" />} Formu kaydet
        </button>
      </div>
    </div>
  );
}

// ─── Öğrenci seçici ────────────────────────────────────────────────────────
function StudentPicker({ assignedIds, onAssign, onClose }: { assignedIds: number[]; onAssign: (ids: number[]) => Promise<void>; onClose: () => void }) {
  const [students, setStudents] = useState<Student[] | null>(null);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    hwFetch("/teacher/students").then((d) => setStudents(Array.isArray(d) ? d : [])).catch((e) => setErr(e.message));
  }, []);

  const available = useMemo(() => (students ?? []).filter((s) => !assignedIds.includes(s.id)), [students, assignedIds]);
  const shown = useMemo(() => {
    const t = q.trim().toLocaleLowerCase("tr-TR");
    return t ? available.filter((s) => `${s.firstName} ${s.lastName} ${s.email}`.toLocaleLowerCase("tr-TR").includes(t)) : available;
  }, [available, q]);
  const toggle = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allShown = shown.length > 0 && shown.every((s) => picked.has(s.id));

  async function go() {
    setBusy(true); setErr("");
    try { await onAssign([...picked]); } catch (e: any) { setErr(e.message); setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => !busy && onClose()}>
      <div className="w-full max-w-lg max-h-[85vh] flex flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-extrabold text-[#1e3a6e]">Öğrenci seç</h2>
          <button onClick={onClose} className="p-1 text-slate-400" aria-label="Kapat"><X size={18} /></button>
        </div>
        <div className="p-4 pb-2">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className={`${inp} pl-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ad ya da e-posta ara" />
          </div>
          {shown.length > 0 && (
            <button onClick={() => setPicked((p) => { const n = new Set(p); shown.forEach((s) => (allShown ? n.delete(s.id) : n.add(s.id))); return n; })}
              className="mt-2 text-xs font-bold text-[#0e7da6]">{allShown ? "Seçimi kaldır" : `Listedeki ${shown.length} öğrencinin tümünü seç`}</button>
          )}
        </div>
        <div className="flex-1 overflow-y-auto px-4">
          {!students && !err && <div className="py-10 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#13a9e0] mx-auto" /></div>}
          {students && available.length === 0 && (
            <p className="py-8 text-sm text-slate-500 text-center">
              {students.length === 0 ? "Size bağlı öğrenci bulunamadı. Öğrencilerin gruplarınıza eklenmiş olması gerekir." : "Tüm öğrencilerinize bu ödev zaten atandı."}
            </p>
          )}
          {shown.map((s) => (
            <label key={s.id} className="flex items-center gap-3 py-2.5 border-b border-slate-100 cursor-pointer">
              <input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} className="h-4 w-4 accent-[#1e3a6e]" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900 truncate">{s.firstName} {s.lastName}</span>
                <span className="block text-xs text-slate-500 truncate">{s.email}</span>
              </span>
            </label>
          ))}
        </div>
        {err && <div className="mx-4 mt-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}
        <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-3">
          <span className="text-sm text-slate-500">{picked.size} öğrenci seçildi</span>
          <button onClick={go} disabled={busy || picked.size === 0} className="px-5 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-40">
            {busy && <Loader2 size={15} className="animate-spin" />} Ödevi gönder
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Teslim: cevaplar + değerlendirme ──────────────────────────────────────
function SubmissionModal({ aid, onClose, onSaved }: { aid: number; onClose: () => void; onSaved: () => void }) {
  const [a, setA] = useState<(Assignment & { title: string; mode?: "form" | "pdf" }) | null>(null);
  const [form, setForm] = useState<HwForm>({ sections: [] });
  const [answers, setAnswers] = useState<HwAnswers>({});
  const [feedback, setFeedback] = useState("");
  const [score, setScore] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    hwFetch(`/teacher/homework/assignments/${aid}`)
      .then((d) => {
        setA(d.assignment); setForm(d.form); setAnswers(d.answers ?? {});
        setFeedback(d.assignment.feedback ?? ""); setScore(d.assignment.score === null || d.assignment.score === undefined ? "" : String(d.assignment.score));
      })
      .catch((e) => setErr(e.message));
  }, [aid]);

  async function grade() {
    setBusy(true); setErr(""); setSaved(false);
    try {
      await hwFetch(`/teacher/homework/assignments/${aid}/grade`, { method: "POST", body: JSON.stringify({ feedback, score: score === "" ? null : Number(score) }) });
      setSaved(true); onSaved();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3 sm:p-6" onClick={onClose}>
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-extrabold text-[#1e3a6e] truncate">{a ? a.studentName : "Teslim"}</h2>
            {a && <p className="text-xs text-slate-500 truncate">{a.title} · {fmt(a.submittedAt)}</p>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {a && a.status !== "assigned" && a.mode !== "pdf" && (
              <button onClick={() => openPdf(`/teacher/homework/assignments/${aid}/pdf`, "odev-teslim.pdf").catch((e) => setErr(e.message))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-[#1e3a6e] inline-flex items-center gap-1.5"><Download size={13} /> PDF</button>
            )}
            <button onClick={onClose} className="p-1 text-slate-400" aria-label="Kapat"><X size={20} /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {!a && !err && <div className="py-12 text-center"><Loader2 className="w-7 h-7 animate-spin text-[#13a9e0] mx-auto" /></div>}
          {a && a.status === "assigned" && <p className="text-sm text-slate-500">Öğrenci ödevi henüz göndermedi.</p>}
          {a && a.status !== "assigned" && a.mode !== "pdf" && <HomeworkFormView form={form} answers={answers} readOnly />}
          {a && a.status !== "assigned" && a.mode === "pdf" && (
            <div>
              <p className="text-sm font-semibold text-emerald-700">Öğrenci ödevi tamamladığını bildirdi.</p>
              <div className="mt-3 rounded-xl bg-[#e8eef8] px-4 py-3">
                <div className="text-[11px] font-bold tracking-wider uppercase text-[#0e7da6]">Öğrencinin notu</div>
                <p className="text-[15px] text-slate-800 leading-relaxed whitespace-pre-wrap mt-1">{typeof answers._note === "string" && answers._note ? answers._note : "Not yazmadı."}</p>
              </div>
            </div>
          )}
        </div>
        {a && a.status !== "assigned" && (
          <div className="border-t border-slate-200 p-4 space-y-2.5 bg-slate-50 rounded-b-2xl">
            <div className="flex gap-3 items-start flex-wrap sm:flex-nowrap">
              <div className="flex-1 min-w-[220px]">
                <label className="text-xs font-bold text-slate-500">Geri bildirim</label>
                <textarea rows={3} maxLength={4000} className={inp} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Öğrenciye yorumunuz" />
              </div>
              <div className="w-28">
                <label className="text-xs font-bold text-slate-500">Puan (0–100)</label>
                <input type="number" min={0} max={100} step={1} className={inp} value={score} onChange={(e) => setScore(e.target.value)} placeholder="İsteğe bağlı" />
              </div>
            </div>
            {err && <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}
            <div className="flex items-center justify-end gap-3">
              {saved && <span className="text-sm font-semibold text-emerald-700">Kaydedildi; öğrenciye bildirim gitti.</span>}
              <button onClick={grade} disabled={busy} className="px-5 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50">
                {busy && <Loader2 size={15} className="animate-spin" />} {a.status === "graded" ? "Değerlendirmeyi güncelle" : "Değerlendirmeyi kaydet"}
              </button>
            </div>
          </div>
        )}
        {err && !a && <div className="m-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}
      </div>
    </div>
  );
}
