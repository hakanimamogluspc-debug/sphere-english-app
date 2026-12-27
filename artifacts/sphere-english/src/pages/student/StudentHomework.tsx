import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useRoute } from "wouter";
import { ArrowLeft, CheckCircle2, ClipboardList, FileText, Loader2, Send } from "lucide-react";
import HomeworkFormView, { hwFetch, openPdf, questionCount, unanswered, type HwAnswers, type HwForm } from "@/components/homework/HomeworkFormView";

/**
 * Öğrenci → Ödevlerim.
 *   /student/homework        → bana verilen ödevler
 *   /student/homework/:aid   → ödevi doldur (taslak kendiliğinden kaydedilir) ve gönder; gönderilen ödev değiştirilemez.
 * Eğitmen değerlendirince yorum ve puan burada görünür.
 */

interface Item {
  id: number; title: string; status: "assigned" | "submitted" | "graded"; mode?: "form" | "pdf";
  assignedAt: string; submittedAt: string | null; gradedAt: string | null; score: number | null; teacherName: string;
}
interface Detail extends Item { feedback: string | null }

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long" }) : "");
const STATUS: Record<Item["status"], { label: string; cls: string }> = {
  assigned: { label: "Yapılacak", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  submitted: { label: "Gönderildi · değerlendirme bekliyor", cls: "bg-sky-50 text-sky-800 border-sky-200" },
  graded: { label: "Değerlendirildi", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
};

export default function StudentHomework() {
  const [isDetail, params] = useRoute("/student/homework/:aid");
  return isDetail && params?.aid ? <HomeworkDetail aid={Number(params.aid)} /> : <HomeworkList />;
}

function HomeworkList() {
  const [, navigate] = useLocation();
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    hwFetch("/student/homework").then((d) => setItems(d.homework)).catch((e) => setErr(e.message));
  }, []);

  return (
    <div className="max-w-3xl mx-auto px-4 py-6">
      <h1 className="text-2xl font-extrabold text-[#1e3a6e] flex items-center gap-2"><ClipboardList className="text-[#13a9e0]" /> Ödevlerim</h1>
      <p className="text-sm text-slate-500 mt-1 mb-5">Eğitmeninin verdiği ödevleri buradan yapıp gönderirsin.</p>
      {err && <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}
      {!items && !err && <div className="py-16 text-center"><Loader2 className="w-7 h-7 animate-spin text-[#13a9e0] mx-auto" /></div>}
      {items && items.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-sm text-slate-500 text-center">Şu an bekleyen ödevin yok.</div>
      )}
      <div className="space-y-3">
        {items?.map((h) => (
          <button key={h.id} onClick={() => navigate(`/student/homework/${h.id}`)}
            className="w-full text-left rounded-2xl border border-slate-200 bg-white p-4 hover:border-[#13a9e0] transition">
            <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full border ${STATUS[h.status].cls}`}>{STATUS[h.status].label}</span>
            <div className="font-bold text-[#1e3a6e] mt-1.5">{h.title}</div>
            <div className="text-xs text-slate-500 mt-0.5">
              {h.teacherName} · {fmt(h.assignedAt)} tarihinde verildi
              {h.status === "graded" && h.score !== null && <> · Puan: <b>{h.score}/100</b></>}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function HomeworkDetail({ aid }: { aid: number }) {
  const [, navigate] = useLocation();
  const [a, setA] = useState<Detail | null>(null);
  const [form, setForm] = useState<HwForm>({ sections: [] });
  const [answers, setAnswers] = useState<HwAnswers>({});
  const [err, setErr] = useState("");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [sending, setSending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState("");
  const latest = useRef<HwAnswers>({});
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(() => {
    hwFetch(`/student/homework/${aid}`)
      .then((d) => {
        setA(d.assignment); setForm(d.form); setAnswers(d.answers ?? {}); latest.current = d.answers ?? {};
        setNote(typeof d.answers?._note === "string" ? d.answers._note : "");
      })
      .catch((e) => setErr(e.message));
  }, [aid]);
  useEffect(() => { load(); }, [load]);

  const saveDraft = useCallback(async () => {
    if (!dirty.current) return;
    dirty.current = false;
    setSaveState("saving");
    try {
      await hwFetch(`/student/homework/${aid}/draft`, { method: "PUT", body: JSON.stringify({ answers: latest.current }) });
      setSaveState("saved");
    } catch {
      dirty.current = true;
      setSaveState("error");
    }
  }, [aid]);

  // Sayfadan çıkarken bekleyen taslağı kaydet
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); void saveDraft(); }, [saveDraft]);

  function change(id: string, value: string | string[]) {
    setAnswers((prev) => {
      const next = { ...prev, [id]: value };
      latest.current = next;
      return next;
    });
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveDraft(), 1500);
  }

  async function submit() {
    setSending(true); setErr("");
    if (timer.current) clearTimeout(timer.current);
    dirty.current = false;
    try {
      await hwFetch(`/student/homework/${aid}/submit`, { method: "POST", body: JSON.stringify({ answers: latest.current, note }) });
      setConfirm(false);
      load();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e: any) {
      setErr(e.message); setConfirm(false);
    } finally { setSending(false); }
  }

  if (err && !a) {
    return <div className="max-w-3xl mx-auto px-4 py-6"><div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div></div>;
  }
  if (!a) return <div className="py-16 text-center"><Loader2 className="w-7 h-7 animate-spin text-[#13a9e0] mx-auto" /></div>;

  const editable = a.status === "assigned";
  const pdfOnly = a.mode === "pdf"; // forma çevrilmemiş ödev: PDF okunur, "tamamladım" denir
  const total = questionCount(form);
  const missing = unanswered(form, answers);

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 pb-28">
      <button onClick={() => navigate("/student/homework")} className="text-sm text-[#0e7da6] inline-flex items-center gap-1 mb-3"><ArrowLeft size={15} /> Ödevlerim</button>
      <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full border ${STATUS[a.status].cls}`}>{STATUS[a.status].label}</span>
      <h1 className="text-2xl font-extrabold text-[#1e3a6e] mt-1.5">{a.title}</h1>
      <div className="flex items-center gap-3 flex-wrap text-sm text-slate-500 mt-1 mb-5">
        <span>{a.teacherName}</span>
        <button onClick={() => openPdf(`/student/homework/${aid}/pdf`).catch((e) => setErr(e.message))}
          className="inline-flex items-center gap-1 font-semibold text-[#0e7da6] hover:underline">
          <FileText size={15} /> Orijinal PDF'i aç
        </button>
      </div>

      {err && <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}

      {a.status === "submitted" && (
        <div className="mb-5 rounded-xl bg-sky-50 border border-sky-200 p-4 text-sm text-sky-900 flex gap-2.5">
          <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
          <span>Ödevin {fmt(a.submittedAt)} tarihinde eğitmenine gönderildi. Değerlendirince burada göreceksin.</span>
        </div>
      )}
      {a.status === "graded" && (
        <div className="mb-5 rounded-xl bg-[#e8eef8] border border-[#c9d6ec] p-4">
          <div className="text-[11px] font-bold tracking-wider uppercase text-[#0e7da6]">Eğitmenin değerlendirmesi</div>
          {a.score !== null && <div className="text-2xl font-extrabold text-[#1e3a6e] mt-1">{a.score} <span className="text-base font-semibold text-slate-500">/ 100</span></div>}
          {a.feedback && <p className="text-[15px] text-slate-800 leading-relaxed whitespace-pre-wrap mt-1.5">{a.feedback}</p>}
        </div>
      )}

      {!pdfOnly && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
          <HomeworkFormView form={form} answers={answers} onChange={editable ? change : undefined} readOnly={!editable} />
        </div>
      )}

      {pdfOnly && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <p className="text-[15px] text-slate-700 leading-relaxed">Bu ödev bir PDF. Açıp oku{editable ? "; bitirince aşağıdan eğitmenine bildir." : "."}</p>
          <button onClick={() => openPdf(`/student/homework/${aid}/pdf`).catch((e) => setErr(e.message))}
            className="mt-3 w-full sm:w-auto rounded-xl bg-[#1e3a6e] text-white font-bold text-sm px-5 py-3 inline-flex items-center justify-center gap-2">
            <FileText size={16} /> Ödev PDF'ini aç
          </button>
          <label className="block text-[13.5px] font-semibold text-slate-700 mt-5 mb-1.5" htmlFor="hw-note">
            Eğitmenine notun <span className="font-medium text-slate-500">(isteğe bağlı)</span>
          </label>
          <textarea id="hw-note" rows={4} maxLength={3000} disabled={!editable} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder={editable ? "Anlamadığın yer, sormak istediğin bir şey…" : ""}
            className="w-full rounded-xl border-[1.5px] border-slate-200 bg-white px-3 py-2.5 text-[15px] text-slate-900 outline-none focus:border-[#13a9e0] disabled:bg-slate-50 disabled:text-slate-700" />
          {!editable && !note && <p className="text-[12.5px] text-slate-500 mt-1">Not yazmadın.</p>}
        </div>
      )}

      {editable && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3" style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}>
          <div className="max-w-3xl mx-auto flex items-center gap-3">
            <div className="flex-1 min-w-0 text-xs text-slate-500">
              <div className="font-semibold text-slate-700">{pdfOnly ? "PDF'i okuduktan sonra gönder" : `${total - missing.length} / ${total} soru cevaplandı`}</div>
              <div className={pdfOnly ? "hidden" : ""}>
                {saveState === "saving" && "Taslak kaydediliyor…"}
                {saveState === "saved" && "Taslak kaydedildi"}
                {saveState === "error" && <span className="text-red-600">Taslak kaydedilemedi; bağlantını kontrol et</span>}
                {saveState === "idle" && "Yazdıkların kendiliğinden kaydedilir"}
              </div>
            </div>
            <button onClick={() => setConfirm(true)} disabled={!pdfOnly && total - missing.length === 0}
              className="rounded-xl bg-[#1e3a6e] text-white font-bold text-sm px-5 py-3 inline-flex items-center gap-2 disabled:opacity-40">
              <Send size={16} /> {pdfOnly ? "Tamamladım" : "Gönder"}
            </button>
          </div>
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 z-40 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => !sending && setConfirm(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-extrabold text-[#1e3a6e]">{pdfOnly ? "Ödevi tamamladın mı?" : "Ödevi gönder"}</h2>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              {pdfOnly ? "Eğitmenine ödevi tamamladığın bildirilecek. Sonradan geri alamazsın." : "Gönderdikten sonra cevaplarını değiştiremezsin."}
              {!pdfOnly && missing.length > 0 && (
                <span className="block mt-2 font-semibold text-amber-700">
                  {missing.length} soru boş: {missing.slice(0, 12).join(", ")}{missing.length > 12 ? "…" : ""}
                </span>
              )}
            </p>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setConfirm(false)} disabled={sending} className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold">Geri dön</button>
              <button onClick={submit} disabled={sending} className="flex-1 rounded-xl bg-[#1e3a6e] text-white py-2.5 text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60">
                {sending && <Loader2 size={15} className="animate-spin" />} Gönder
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
