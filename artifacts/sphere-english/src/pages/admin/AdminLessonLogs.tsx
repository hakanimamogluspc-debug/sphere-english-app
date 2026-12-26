import { useEffect, useState } from "react";
import { ArrowLeft, CalendarDays, Loader2 } from "lucide-react";
import { API } from "@/lib/api-url";
import LessonLog from "@/components/teacher/LessonLog";

/**
 * Admin → Ders Günlükleri. Eğitmenlerin öğrenci bazında tuttuğu özel ders kayıtları.
 * Kayıtları yalnızca yazan eğitmen ve yönetici görür; bu sayfa yöneticinin giriş noktasıdır.
 */

interface Row { id: number; name: string; email: string; done: number; minutes: number; lastDate: string | null; teachers: string | null }

export default function AdminLessonLogs() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<Row | null>(null);

  useEffect(() => {
    if (open) return;
    fetch(`${API}/admin/lesson-logs/students`, { headers: { Authorization: `Bearer ${localStorage.getItem("sphere_token")}` } })
      .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`); return d; })
      .then((d) => setRows(d.students))
      .catch((e) => setErr(e.message));
  }, [open]);

  if (open) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-6">
        <button onClick={() => setOpen(null)} className="text-sm text-[#0e7da6] inline-flex items-center gap-1 mb-3"><ArrowLeft size={15} /> Ders Günlükleri</button>
        <h1 className="text-2xl font-extrabold text-[#1e3a6e]">{open.name}</h1>
        <p className="text-sm text-slate-500 mb-4">{open.email}{open.teachers ? ` · Eğitmen: ${open.teachers}` : ""}</p>
        <LessonLog studentId={open.id} studentName={open.name} />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      <h1 className="text-2xl font-extrabold text-[#1e3a6e] flex items-center gap-2"><CalendarDays className="text-[#13a9e0]" /> Ders Günlükleri</h1>
      <p className="text-sm text-slate-500 mt-1 mb-5">Eğitmenlerin canlı ders sonrası tuttuğu kayıtlar. Öğrenciler bu kayıtları göremez.</p>
      {err && <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}
      {!rows && !err && <div className="py-16 text-center"><Loader2 className="w-7 h-7 animate-spin text-[#13a9e0] mx-auto" /></div>}
      {rows && rows.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-sm text-slate-500 text-center">Henüz ders kaydı tutulmamış.</div>
      )}
      <div className="space-y-2">
        {rows?.map((r) => (
          <button key={r.id} onClick={() => setOpen(r)} className="w-full text-left rounded-2xl border border-slate-200 bg-white p-4 hover:border-[#13a9e0] transition flex items-center gap-4">
            <div className="flex-1 min-w-0">
              <div className="font-bold text-[#1e3a6e] truncate">{r.name || r.email}</div>
              <div className="text-xs text-slate-500 truncate">{r.teachers ? `Eğitmen: ${r.teachers}` : r.email}</div>
            </div>
            <div className="text-right text-xs text-slate-500 shrink-0">
              <div className="font-bold text-slate-800">{r.done} ders · {Math.floor(r.minutes / 60)} sa {r.minutes % 60} dk</div>
              <div>{r.lastDate ? `Son: ${new Date(`${r.lastDate}T00:00:00`).toLocaleDateString("tr-TR")}` : ""}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
