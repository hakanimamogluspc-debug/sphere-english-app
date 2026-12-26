import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Clock, Loader2, Lock, Pencil, Plus, StickyNote, Trash2, X } from "lucide-react";
import { API } from "@/lib/api-url";

/**
 * Ders Günlüğü — eğitmenin canlı ders sonrası tuttuğu özel kayıt.
 * Eğitmenin alıştığı tablo düzenini korur: her ders bir SÜTUN (sıra no, tarih, süre, konu), paketler mavi şeritle ayrılır.
 * Tabloya göre ekler: katılım durumu, ders notu, paket başına ilerleme ve toplam süre, konu önerileri.
 * Yalnızca kaydı yazan eğitmen ve yönetici görür; öğrenci göremez.
 */

type Status = "done" | "no_show" | "cancelled" | "postponed";
interface Lesson { id: number; packageId: number | null; teacherId: number; teacherName?: string; date: string; durationMin: number; topic: string; status: Status; note: string }
interface Pkg { id: number; name: string; plannedLessons: number | null; teacherName?: string }
interface Data { packages: Pkg[]; lessons: Lesson[]; summary: { done: number; totalMinutes: number; noShow: number; lastDate: string | null }; canSeeAllTeachers: boolean }

const STATUS: Record<Status, { label: string; short: string; cls: string }> = {
  done: { label: "Yapıldı", short: "Yapıldı", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  no_show: { label: "Öğrenci gelmedi", short: "Gelmedi", cls: "bg-red-50 text-red-700 border-red-200" },
  cancelled: { label: "İptal", short: "İptal", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  postponed: { label: "Ertelendi", short: "Ertelendi", cls: "bg-amber-50 text-amber-800 border-amber-200" },
};
const DURATIONS = [30, 40, 45, 60, 90];

async function api(path: string, opts: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("sphere_token")}`, ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).error || `HTTP ${res.status}`);
  return data as any;
}

const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fmtDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
const fmtYear = (iso: string) => iso.slice(0, 4);
const fmtDuration = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return h ? `${h} sa${m ? ` ${m} dk` : ""}` : `${m} dk`; };
const inp = "w-full px-3 py-2 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#13a9e0] bg-white";

export default function LessonLog({ studentId, studentName }: { studentId: number; studentName?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<Partial<Lesson> | null>(null);
  const [pkgEdit, setPkgEdit] = useState<Partial<Pkg> | null>(null);

  const load = useCallback(() => api(`/teacher/students/${studentId}/lesson-logs`).then(setData).catch((e) => setErr(e.message)), [studentId]);
  useEffect(() => { load(); }, [load]);

  // Paketler en yenisi üstte; paketsiz dersler en altta ayrı grup
  const groups = useMemo(() => {
    if (!data) return [];
    const g: Array<{ pkg: Pkg | null; lessons: Lesson[] }> = [...data.packages].reverse().map((p) => ({ pkg: p, lessons: data.lessons.filter((l) => l.packageId === p.id) }));
    const loose = data.lessons.filter((l) => l.packageId === null || !data.packages.some((p) => p.id === l.packageId));
    if (loose.length || g.length === 0) g.push({ pkg: null, lessons: loose });
    return g;
  }, [data]);

  const topics = useMemo(() => [...new Set((data?.lessons ?? []).map((l) => l.topic).filter(Boolean))].slice(-40), [data]);
  const lastDuration = data?.lessons.length ? data.lessons[data.lessons.length - 1].durationMin : 45;
  const currentPkgId = data?.packages.length ? data.packages[data.packages.length - 1].id : null;

  function newLesson(packageId: number | null) {
    setEdit({ date: todayIso(), durationMin: lastDuration, topic: "", status: "done", note: "", packageId });
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2 text-[#1e3a6e]"><CalendarDays className="h-5 w-5 text-[#13a9e0]" /> Ders Günlüğü</h2>
          <p className="text-xs text-slate-500 mt-0.5 inline-flex items-center gap-1"><Lock size={12} /> Yalnızca siz ve yönetici görür; öğrenci göremez.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setPkgEdit({ name: `Paket ${(data?.packages.length ?? 0) + 1}`, plannedLessons: null })}
            className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-700">Yeni paket</button>
          <button onClick={() => newLesson(currentPkgId)} className="px-4 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-1.5"><Plus size={16} /> Ders ekle</button>
        </div>
      </div>

      {err && <div className="mt-3 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}
      {!data && !err && <div className="py-10 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#13a9e0] mx-auto" /></div>}

      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
            {[
              ["Yapılan ders", String(data.summary.done)],
              ["Toplam süre", fmtDuration(data.summary.totalMinutes)],
              ["Gelmediği ders", String(data.summary.noShow)],
              ["Son ders", data.summary.lastDate ? `${fmtDate(data.summary.lastDate)} ${fmtYear(data.summary.lastDate)}` : "—"],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-[#e8eef8] px-3 py-2.5">
                <div className="text-[11px] text-slate-500">{k}</div>
                <div className="text-base font-bold text-[#1e3a6e]">{v}</div>
              </div>
            ))}
          </div>

          {data.lessons.length === 0 && data.packages.length === 0 && (
            <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 text-center">
              Henüz ders kaydı yok. Dersten sonra "Ders ekle" ile tarih, süre ve konuyu yazın{studentName ? ` (${studentName})` : ""}.
            </div>
          )}

          <div className="mt-4 space-y-4">
            {groups.map(({ pkg, lessons }) => (
              (pkg || lessons.length > 0) && (
                <PackageGrid key={pkg?.id ?? "loose"} pkg={pkg} lessons={lessons} showTeacher={data.canSeeAllTeachers}
                  onAdd={() => newLesson(pkg?.id ?? null)} onOpen={setEdit} onEditPkg={() => pkg && setPkgEdit(pkg)} />
              )
            ))}
          </div>
        </>
      )}

      {edit && data && (
        <LessonModal studentId={studentId} initial={edit} packages={data.packages} topics={topics}
          onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />
      )}
      {pkgEdit && (
        <PackageModal studentId={studentId} initial={pkgEdit} onClose={() => setPkgEdit(null)} onSaved={() => { setPkgEdit(null); load(); }} />
      )}
    </div>
  );
}

// ─── Bir paketin tablosu: her ders bir sütun ───────────────────────────────
function PackageGrid({ pkg, lessons, showTeacher, onAdd, onOpen, onEditPkg }: {
  pkg: Pkg | null; lessons: Lesson[]; showTeacher: boolean;
  onAdd: () => void; onOpen: (l: Lesson) => void; onEditPkg: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  // Son eklenen ders görünsün diye tablo sona kaydırılır
  useEffect(() => { const el = scroller.current; if (el) el.scrollLeft = el.scrollWidth; }, [lessons.length]);

  const done = lessons.filter((l) => l.status === "done");
  const minutes = done.reduce((t, l) => t + l.durationMin, 0);
  let no = 0;
  const cell = "h-10 px-2 flex items-center border-b border-slate-200 text-[13px]";
  const head = `${cell} text-[11px] font-semibold text-slate-500 bg-slate-50`;

  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden">
      <div className="bg-[#1e3a6e] text-white px-3.5 py-2.5 flex items-center gap-3 flex-wrap">
        <span className="font-bold text-sm">{pkg ? pkg.name : "Paketsiz dersler"}</span>
        <span className="text-xs text-[#4dcfff] font-semibold">
          {pkg?.plannedLessons ? `${done.length} / ${pkg.plannedLessons} ders` : `${done.length} ders`} · {fmtDuration(minutes)}
          {pkg?.plannedLessons && done.length >= pkg.plannedLessons ? " · paket tamamlandı" : ""}
        </span>
        {showTeacher && pkg?.teacherName && <span className="text-xs text-white/70">{pkg.teacherName}</span>}
        <span className="flex-1" />
        {pkg && <button onClick={onEditPkg} className="p-1 rounded hover:bg-white/10" aria-label="Paketi düzenle"><Pencil size={14} /></button>}
      </div>
      {pkg?.plannedLessons ? (
        <div className="h-1 bg-slate-200"><div className="h-full bg-[#13a9e0]" style={{ width: `${Math.min(100, (done.length / pkg.plannedLessons) * 100)}%` }} /></div>
      ) : null}

      <div className="flex">
        {/* Satır başlıkları (sabit) */}
        <div className="shrink-0 w-[68px] border-r border-slate-200">
          <div className={`${head} bg-amber-50`}>No</div>
          <div className={head}>Tarih</div>
          <div className={head}>Süre</div>
          <div className={head}>Konu</div>
          <div className={head}>Durum</div>
          <div className={`${head} border-b-0`}>Not</div>
        </div>
        <div ref={scroller} className="flex-1 overflow-x-auto">
          <div className="flex min-w-max">
            {lessons.map((l) => {
              const isDone = l.status === "done";
              if (isDone) no += 1;
              return (
                <button key={l.id} onClick={() => onOpen(l)} title="Düzenlemek için tıklayın"
                  className="w-[124px] shrink-0 text-left border-r border-slate-200 hover:bg-sky-50 transition focus:outline-none focus:bg-sky-50">
                  <div className={`${cell} bg-amber-50 font-bold text-[#1e3a6e] justify-end`}>{isDone ? no : "—"}</div>
                  <div className={`${cell} justify-end text-slate-800`}>{fmtDate(l.date)}</div>
                  <div className={`${cell} justify-end text-slate-800`}>{l.durationMin}</div>
                  <div className={`${cell} font-medium text-slate-900`}><span className="truncate">{l.topic || "—"}</span></div>
                  <div className={cell}><span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full border ${STATUS[l.status].cls}`}>{STATUS[l.status].short}</span></div>
                  <div className={`${cell} border-b-0 text-slate-500`}>
                    {l.note ? <span className="inline-flex items-center gap-1 min-w-0"><StickyNote size={12} className="shrink-0 text-[#0e7da6]" /><span className="truncate">{l.note}</span></span> : <span className="text-slate-300">—</span>}
                  </div>
                </button>
              );
            })}
            <button onClick={onAdd} className="w-[92px] shrink-0 flex flex-col items-center justify-center gap-1 text-[#0e7da6] hover:bg-sky-50 text-xs font-bold min-h-[240px]">
              <Plus size={18} /> Ders ekle
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Ders ekle / düzenle ───────────────────────────────────────────────────
function LessonModal({ studentId, initial, packages, topics, onClose, onSaved }: {
  studentId: number; initial: Partial<Lesson>; packages: Pkg[]; topics: string[]; onClose: () => void; onSaved: () => void;
}) {
  const [f, setF] = useState({
    date: initial.date ?? todayIso(), durationMin: String(initial.durationMin ?? 45), topic: initial.topic ?? "",
    status: (initial.status ?? "done") as Status, note: initial.note ?? "", packageId: initial.packageId ?? null,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  async function save() {
    setBusy(true); setErr("");
    try {
      const body = JSON.stringify({ date: f.date, durationMin: Number(f.durationMin), topic: f.topic, status: f.status, note: f.note, packageId: f.packageId });
      if (initial.id) await api(`/teacher/lesson-logs/${initial.id}`, { method: "PATCH", body });
      else await api(`/teacher/students/${studentId}/lesson-logs`, { method: "POST", body });
      onSaved();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  async function remove() {
    if (!initial.id || !window.confirm("Bu ders kaydı silinsin mi?")) return;
    setBusy(true);
    try { await api(`/teacher/lesson-logs/${initial.id}`, { method: "DELETE" }); onSaved(); } catch (e: any) { setErr(e.message); setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-3" onClick={() => !busy && onClose()}>
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-extrabold text-[#1e3a6e]">{initial.id ? "Dersi düzenle" : "Ders ekle"}</h3>
          <button onClick={onClose} className="p-1 text-slate-400" aria-label="Kapat"><X size={20} /></button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold text-slate-500">Tarih</label>
            <input type="date" className={inp} value={f.date} onChange={(e) => set({ date: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 inline-flex items-center gap-1"><Clock size={12} /> Süre (dk)</label>
            <input type="number" min={5} max={480} className={inp} value={f.durationMin} onChange={(e) => set({ durationMin: e.target.value })} />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2">
          {DURATIONS.map((d) => (
            <button key={d} type="button" onClick={() => set({ durationMin: String(d) })}
              className={`px-2.5 py-1 rounded-full border text-xs font-semibold ${Number(f.durationMin) === d ? "bg-[#1e3a6e] border-[#1e3a6e] text-white" : "border-slate-200 text-slate-600"}`}>{d} dk</button>
          ))}
        </div>

        <label className="text-xs font-bold text-slate-500 block mt-3">Konu</label>
        <input className={inp} maxLength={200} list="lesson-topics" value={f.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="Örn. unit 5 · words grammar · story" />
        <datalist id="lesson-topics">{topics.map((t) => <option key={t} value={t} />)}</datalist>

        <label className="text-xs font-bold text-slate-500 block mt-3">Katılım</label>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(STATUS) as Status[]).map((s) => (
            <button key={s} type="button" aria-pressed={f.status === s} onClick={() => set({ status: s })}
              className={`px-3 py-1.5 rounded-full border text-sm font-semibold ${f.status === s ? "bg-[#1e3a6e] border-[#1e3a6e] text-white" : "border-slate-200 text-slate-700"}`}>{STATUS[s].label}</button>
          ))}
        </div>
        {f.status !== "done" && <p className="text-[11px] text-slate-400 mt-1">Yapılmayan dersler sıra numarası almaz ve toplam süreye eklenmez.</p>}

        <label className="text-xs font-bold text-slate-500 block mt-3">Ders notu ve değerlendirme</label>
        <textarea rows={5} maxLength={5000} className={`${inp} leading-relaxed`} value={f.note} onChange={(e) => set({ note: e.target.value })}
          placeholder="Derste ne yapıldı, öğrenci nerede zorlandı, bir sonraki derste neye bakılacak…" />

        {packages.length > 0 && (
          <>
            <label className="text-xs font-bold text-slate-500 block mt-3">Paket</label>
            <select className={inp} value={f.packageId ?? ""} onChange={(e) => set({ packageId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Paketsiz</option>
              {packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </>
        )}

        {err && <div className="mt-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}
        <div className="flex items-center gap-2 mt-4">
          {initial.id && <button onClick={remove} disabled={busy} className="px-3 py-2 rounded-lg text-sm font-semibold text-red-600 inline-flex items-center gap-1.5"><Trash2 size={15} /> Sil</button>}
          <span className="flex-1" />
          <button onClick={onClose} disabled={busy} className="px-4 py-2 rounded-lg border border-slate-200 text-sm">Vazgeç</button>
          <button onClick={save} disabled={busy} className="px-5 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50">
            {busy && <Loader2 size={15} className="animate-spin" />} Kaydet
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Paket ekle / düzenle ──────────────────────────────────────────────────
function PackageModal({ studentId, initial, onClose, onSaved }: { studentId: number; initial: Partial<Pkg>; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(initial.name ?? "");
  const [planned, setPlanned] = useState(initial.plannedLessons ? String(initial.plannedLessons) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    setBusy(true); setErr("");
    try {
      const body = JSON.stringify({ name, plannedLessons: planned === "" ? null : Number(planned) });
      if (initial.id) await api(`/teacher/lesson-packages/${initial.id}`, { method: "PATCH", body });
      else await api(`/teacher/students/${studentId}/lesson-packages`, { method: "POST", body });
      onSaved();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  }
  async function remove() {
    if (!initial.id || !window.confirm("Paket silinsin mi? (Yalnızca içinde ders olmayan paket silinebilir.)")) return;
    setBusy(true);
    try { await api(`/teacher/lesson-packages/${initial.id}`, { method: "DELETE" }); onSaved(); } catch (e: any) { setErr(e.message); setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-3" onClick={() => !busy && onClose()}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-extrabold text-[#1e3a6e]">{initial.id ? "Paketi düzenle" : "Yeni paket başlat"}</h3>
        <p className="text-xs text-slate-500 mt-0.5">Tablodaki mavi şeridin karşılığı: yeni ders paketi ya da dönem başladığında açın. Sonraki dersler bu pakete eklenir.</p>
        <label className="text-xs font-bold text-slate-500 block mt-3">Paket adı</label>
        <input className={inp} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Örn. Paket 2 · Eylül–Ekim" />
        <label className="text-xs font-bold text-slate-500 block mt-3">Paketteki ders sayısı (isteğe bağlı)</label>
        <input type="number" min={1} max={500} className={inp} value={planned} onChange={(e) => setPlanned(e.target.value)} placeholder="Örn. 24" />
        <p className="text-[11px] text-slate-400 mt-1">Yazarsanız "9 / 24 ders" gibi ilerleme görünür.</p>
        {err && <div className="mt-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}
        <div className="flex items-center gap-2 mt-4">
          {initial.id && <button onClick={remove} disabled={busy} className="px-3 py-2 rounded-lg text-sm font-semibold text-red-600 inline-flex items-center gap-1.5"><Trash2 size={15} /> Sil</button>}
          <span className="flex-1" />
          <button onClick={onClose} disabled={busy} className="px-4 py-2 rounded-lg border border-slate-200 text-sm">Vazgeç</button>
          <button onClick={save} disabled={busy} className="px-5 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50">
            {busy && <Loader2 size={15} className="animate-spin" />} Kaydet
          </button>
        </div>
      </div>
    </div>
  );
}
