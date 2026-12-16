import { useEffect, useRef, useState, type ReactNode } from "react";
import { FileText, Plus, Loader2, Pencil, Trash2, X, ExternalLink, Eye, EyeOff, ArrowLeft } from "lucide-react";
import { API } from "@/lib/api-url";

/**
 * Admin → Blog Yazıları.
 * Yazılar burada yazılır, www.sphereenglish.com/blog'da yayımlanır. İçerik Markdown'dır:
 * ## başlık, **kalın**, - liste, [bağlantı](https://…), ![görsel](https://…), > alıntı.
 * "Taslak" yazılar sitede görünmez; "Yayında" seçilip kaydedilince bir iki dakika içinde görünür.
 */

const TOKEN_KEY = "sphere_token";
const SITE = "https://www.sphereenglish.com";
async function apiFetch(path: string, opts: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}`, ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

interface Post {
  id: number; slug: string; title: string; summary: string; category: string; status: "draft" | "published";
  author: string; coverUrl: string | null; publishedAt: string; updatedAt: string; content?: string;
  seoTitle?: string | null; seoDescription?: string | null;
}
type Draft = Partial<Post> & { content: string };
const EMPTY: Draft = { title: "", slug: "", summary: "", category: "İngilizce", status: "draft", author: "Sphere English", coverUrl: "", content: "", seoTitle: "", seoDescription: "" };
const toLocal = (iso?: string) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

function lastSegment(v: string): string {
  const s = v.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  return s.includes("/") ? s.slice(s.lastIndexOf("/") + 1) : s;
}
function slugify(input: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
  return input.toLocaleLowerCase("tr-TR").replace(/[çğıöşüâîû]/g, (c) => map[c] ?? c)
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);
}

// ─── Önizleme: sitedeki görünüme yakın, basit Markdown çevirici ─────────────
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\((?:https?:\/\/|\/)[^)\s]+\))/g;
  let last = 0; let m: RegExpExecArray | null; let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={`${key}-${i++}`}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("*")) out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>);
    else {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t)!;
      out.push(<a key={`${key}-${i++}`} href={mm[2]} target="_blank" rel="noreferrer" className="text-[#0e7da6] underline">{mm[1]}</a>);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function Preview({ md }: { md: string }) {
  const nodes: ReactNode[] = [];
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = []; let list: { ordered: boolean; items: string[] } | null = null; let k = 0;
  const flushP = () => { if (para.length) nodes.push(<p key={k++} className="text-slate-700 leading-relaxed mb-4">{inline(para.join(" "), `p${k}`)}</p>); para = []; };
  const flushL = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i} className="mb-1">{inline(it, `l${k}-${i}`)}</li>);
    nodes.push(list.ordered ? <ol key={k++} className="list-decimal pl-6 mb-4 text-slate-700">{items}</ol> : <ul key={k++} className="list-disc pl-6 mb-4 text-slate-700">{items}</ul>);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushP(); flushL(); continue; }
    let m: RegExpExecArray | null;
    if ((m = /^(#{2,3})\s+(.*)$/.exec(line))) {
      flushP(); flushL();
      nodes.push(m[1].length === 2
        ? <h2 key={k++} className="text-2xl font-bold text-slate-900 mt-8 mb-3">{inline(m[2], `h${k}`)}</h2>
        : <h3 key={k++} className="text-xl font-semibold text-slate-800 mt-6 mb-2">{inline(m[2], `h${k}`)}</h3>);
    } else if ((m = /^!\[([^\]]*)\]\(((?:https:\/\/|\/)[^)\s]+)\)$/.exec(line))) {
      flushP(); flushL();
      nodes.push(<img key={k++} src={m[2].startsWith("/") ? `${SITE}${m[2]}` : m[2]} alt={m[1]} className="w-full rounded-xl my-6" />);
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      flushP(); flushL();
      nodes.push(<blockquote key={k++} className="border-l-4 border-[#13a9e0] pl-4 py-1 my-5 bg-[#e8eef8] rounded-r-lg italic text-slate-700">{inline(m[1], `q${k}`)}</blockquote>);
    } else if (/^---+$/.test(line)) {
      flushP(); flushL(); nodes.push(<hr key={k++} className="my-8 border-slate-200" />);
    } else if ((m = /^(\d{1,2})[.)]\s+(.*)$/.exec(line))) {
      flushP(); if (!list || !list.ordered) { flushL(); list = { ordered: true, items: [] }; } list.items.push(m[2]);
    } else if ((m = /^[-*•]\s+(.*)$/.exec(line))) {
      flushP(); if (!list || list.ordered) { flushL(); list = { ordered: false, items: [] }; } list.items.push(m[1]);
    } else { flushL(); para.push(line); }
  }
  flushP(); flushL();
  return <div>{nodes.length ? nodes : <p className="text-slate-400 text-sm">Önizleme için içerik yazın.</p>}</div>;
}

// ─── Sayfa ─────────────────────────────────────────────────────────────────
export default function AdminBlog() {
  const [list, setList] = useState<Post[] | null>(null);
  const [categories, setCategories] = useState<string[]>(["İngilizce", "Eğitim", "Kariyer", "Haberler"]);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => apiFetch("/admin/blog-posts")
    .then((d) => { setList(d.posts); if (Array.isArray(d.categories)) setCategories(d.categories); })
    .catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  async function open(p: Post) {
    try { const d = await apiFetch(`/admin/blog-posts/${p.id}`); setEditing({ ...d.post, content: d.post.content ?? "" }); }
    catch (e: any) { setErr(e.message); }
  }
  async function remove(p: Post) {
    if (!confirm(`"${p.title}" silinsin mi? Bu işlem geri alınamaz.`)) return;
    try { await apiFetch(`/admin/blog-posts/${p.id}`, { method: "DELETE" }); load(); } catch (e: any) { setErr(e.message); }
  }

  if (editing) return <Editor initial={editing} categories={categories} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />;

  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div>
          <h1 className="text-2xl font-extrabold text-[#1e3a6e] flex items-center gap-2"><FileText className="text-[#13a9e0]" /> Blog Yazıları</h1>
          <p className="text-sm text-slate-500 mt-1 max-w-2xl">
            Buradan eklenen yazılar sphereenglish.com/blog sayfasında yayımlanır. Taslaklar sitede görünmez.
            Eski panelden ve Notion'dan gelen yazılar bu listede yer almaz; sitede görünmeye devam eder.
          </p>
        </div>
        <div className="flex gap-2">
          <a href={`${SITE}/blog`} target="_blank" rel="noreferrer" className="px-3 py-2 rounded-lg border border-slate-200 text-sm inline-flex items-center gap-1.5 text-slate-600"><ExternalLink size={15} /> Blogu aç</a>
          <button onClick={() => setEditing({ ...EMPTY })} className="px-4 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2"><Plus size={16} /> Yeni yazı</button>
        </div>
      </div>
      {err && <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{err}</div>}
      {!list && <div className="py-16 text-center"><Loader2 className="w-7 h-7 animate-spin text-[#13a9e0] mx-auto" /></div>}
      {list && list.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-sm text-slate-500 text-center">Henüz yazı yok. "Yeni yazı" ile ilk yazını ekle.</div>
      )}
      <div className="space-y-3">
        {list?.map((p) => (
          <div key={p.id} className="rounded-2xl border border-slate-200 bg-white p-4 flex gap-4 items-center">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase">
                <span className={p.status === "published" ? "text-emerald-700" : "text-amber-700"}>{p.status === "published" ? "Yayında" : "Taslak"}</span>
                <span className="text-slate-400">· {p.category} · {new Date(p.publishedAt).toLocaleDateString("tr-TR")}</span>
              </div>
              <div className="font-bold text-[#1e3a6e] truncate">{p.title}</div>
              <div className="text-xs text-slate-500 truncate">/blog/{p.slug}</div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {p.status === "published" && (
                <a href={`${SITE}/blog/${p.slug}`} target="_blank" rel="noreferrer" className="p-1.5 rounded hover:bg-slate-100 text-slate-500" aria-label="Sitede gör"><ExternalLink size={15} /></a>
              )}
              <button onClick={() => open(p)} className="p-1.5 rounded hover:bg-slate-100 text-slate-500" aria-label="Düzenle"><Pencil size={15} /></button>
              <button onClick={() => remove(p)} className="p-1.5 rounded hover:bg-slate-100 text-red-600" aria-label="Sil"><Trash2 size={15} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Editor({ initial, categories, onClose, onSaved }: { initial: Draft; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const set = (p: Partial<Draft>) => setF((x) => ({ ...x, ...p }));
  const inp = "w-full px-3 py-2 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#13a9e0]";
  // Sitede kullanılacak adres: tam bağlantı yapıştırıldıysa son parça; boşsa başlıktan üretilir (sunucu ile aynı kural)
  const slugPreview = slugify(lastSegment(f.slug ?? "") || f.title || "");
  const metaTitle = (f.seoTitle ?? "").trim() || (f.title ?? "");
  const metaDesc = (f.seoDescription ?? "").trim() || (f.summary ?? "");

  /** Seçili metni sarar ya da imlecin olduğu yere örnek ekler */
  function wrap(before: string, after: string, sample: string) {
    const el = ta.current; if (!el) return;
    const { selectionStart: s, selectionEnd: e, value } = el;
    const sel = value.slice(s, e) || sample;
    const next = value.slice(0, s) + before + sel + after + value.slice(e);
    set({ content: next });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + before.length, s + before.length + sel.length); });
  }
  /** Satır başına işaret koyar (başlık, liste, alıntı) */
  function prefix(mark: string) {
    const el = ta.current; if (!el) return;
    const { selectionStart: s, value } = el;
    const lineStart = value.lastIndexOf("\n", s - 1) + 1;
    set({ content: value.slice(0, lineStart) + mark + value.slice(lineStart) });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + mark.length, s + mark.length); });
  }

  async function save(status?: "draft" | "published") {
    setSaving(true); setError(null);
    try {
      const body = {
        title: f.title, slug: f.slug, summary: f.summary, category: f.category, author: f.author,
        coverUrl: f.coverUrl ?? "", content: f.content, status: status ?? f.status ?? "draft",
        seoTitle: f.seoTitle ?? "", seoDescription: f.seoDescription ?? "",
        ...(f.publishedAt ? { publishedAt: f.publishedAt } : {}),
      };
      await apiFetch(f.id ? `/admin/blog-posts/${f.id}` : "/admin/blog-posts", { method: f.id ? "PATCH" : "POST", body: JSON.stringify(body) });
      onSaved();
    } catch (e: any) { setError(e.message); setSaving(false); }
  }

  const tools: Array<[string, () => void, string]> = [
    ["Başlık", () => prefix("## "), "Bölüm başlığı"],
    ["Alt başlık", () => prefix("### "), "Alt başlık"],
    ["Kalın", () => wrap("**", "**", "kalın metin"), "Kalın"],
    ["İtalik", () => wrap("*", "*", "italik metin"), "İtalik"],
    ["Liste", () => prefix("- "), "Madde işaretli liste"],
    ["Numaralı", () => prefix("1. "), "Numaralı liste"],
    ["Alıntı", () => prefix("> "), "Alıntı"],
    ["Bağlantı", () => wrap("[", "](https://)", "bağlantı metni"), "Bağlantı"],
    ["Görsel", () => wrap("\n![", "](https://)\n", "görsel açıklaması"), "Görsel (Medya Kütüphanesi bağlantısı)"],
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      <button onClick={onClose} className="text-sm text-[#0e7da6] inline-flex items-center gap-1 mb-3"><ArrowLeft size={15} /> Blog Yazıları</button>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <h1 className="text-xl font-extrabold text-[#1e3a6e]">{f.id ? "Yazıyı düzenle" : "Yeni yazı"}</h1>
        <button onClick={onClose} className="p-1 text-slate-400" aria-label="Kapat"><X size={20} /></button>
      </div>
      {error && <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div>
          <label className="text-xs font-bold text-slate-500">Başlık *</label>
          <input className={inp} maxLength={200} value={f.title ?? ""} onChange={(e) => set({ title: e.target.value })} placeholder="İngilizce toplantıda söz almanın 5 yolu" />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold text-slate-500">Adres (boş bırakılırsa başlıktan üretilir)</label>
            <input className={inp} maxLength={300} value={f.slug ?? ""} onChange={(e) => set({ slug: e.target.value })} placeholder="ingilizce-toplantida-soz-almak" />
            <p className="text-[11px] text-slate-400 mt-0.5 truncate">Sitede: sphereenglish.com/blog/{slugPreview || "…"}</p>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500">Kategori</label>
            <select className={inp} value={f.category} onChange={(e) => set({ category: e.target.value })}>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className="text-xs font-bold text-slate-500">Özet * (blog kartında ve Google sonucunda görünür)</label>
          <textarea rows={2} maxLength={400} className={inp} value={f.summary ?? ""} onChange={(e) => set({ summary: e.target.value })} />
          <p className="text-[11px] text-slate-400 mt-0.5">{(f.summary ?? "").length} / 400 · Google için 150–160 karakter idealdir.</p>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="text-xs font-bold text-slate-500">Yazar</label>
            <input className={inp} maxLength={120} value={f.author ?? ""} onChange={(e) => set({ author: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500">Yayın tarihi</label>
            <input type="datetime-local" className={inp} value={toLocal(f.publishedAt)} onChange={(e) => set({ publishedAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })} />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500">Kapak görseli bağlantısı</label>
            <input className={inp} maxLength={500} value={f.coverUrl ?? ""} onChange={(e) => set({ coverUrl: e.target.value })} placeholder="Medya Kütüphanesi'nden https://…" />
          </div>
        </div>

        {/* SEO */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div>
            <div className="text-sm font-bold text-[#1e3a6e]">SEO (Google'da görünüm)</div>
            <p className="text-[11px] text-slate-500">Boş bırakırsan başlık ve özet kullanılır. Sitede başlığın sonuna "| Sphere English" eklenebilir.</p>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500">Meta başlık</label>
            <input className={inp} maxLength={120} value={f.seoTitle ?? ""} onChange={(e) => set({ seoTitle: e.target.value })} placeholder={f.title || "Arama sonucunda görünecek başlık"} />
            <p className={`text-[11px] mt-0.5 ${metaTitle.length > 60 ? "text-amber-600" : "text-slate-400"}`}>{metaTitle.length} karakter · 50–60 idealdir, uzunu Google'da kesilir.</p>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500">Meta açıklama</label>
            <textarea rows={2} maxLength={300} className={inp} value={f.seoDescription ?? ""} onChange={(e) => set({ seoDescription: e.target.value })} placeholder={f.summary || "Arama sonucunda başlığın altında görünecek açıklama"} />
            <p className={`text-[11px] mt-0.5 ${metaDesc.length > 160 ? "text-amber-600" : "text-slate-400"}`}>{metaDesc.length} karakter · 150–160 idealdir.</p>
          </div>
          <div className="rounded-lg bg-white border border-slate-200 p-3">
            <div className="text-[11px] text-slate-400 mb-1">Önizleme</div>
            <div className="text-[12px] text-slate-600 truncate">www.sphereenglish.com › blog › {slugPreview || "…"}</div>
            <div className="text-[17px] leading-snug text-[#1a0dab] truncate">{metaTitle || "Başlık"}</div>
            <div className="text-[13px] text-slate-600 line-clamp-2">{metaDesc || "Açıklama"}</div>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5">
            <label className="text-xs font-bold text-slate-500">Yazı içeriği *</label>
            <button type="button" onClick={() => setPreview((v) => !v)} className="text-xs font-semibold text-[#0e7da6] inline-flex items-center gap-1">
              {preview ? <><EyeOff size={14} /> Düzenlemeye dön</> : <><Eye size={14} /> Önizle</>}
            </button>
          </div>
          {!preview && (
            <>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {tools.map(([label, fn, title]) => (
                  <button key={label} type="button" title={title} onClick={fn} className="px-2.5 py-1 rounded-md border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50">{label}</button>
                ))}
              </div>
              <textarea ref={ta} rows={22} className={`${inp} font-mono leading-relaxed`} value={f.content} onChange={(e) => set({ content: e.target.value })}
                placeholder={"Giriş paragrafı…\n\n## Bölüm başlığı\n\nParagraf. **Kalın** ve *italik* yazı.\n\n- Madde 1\n- Madde 2\n\n> Alıntı ya da örnek cümle\n\n[Bağlantı metni](https://www.sphereenglish.com/e-kitaplar)"} />
              <p className="text-[11px] text-slate-400 mt-1">
                Paragrafları boş satırla ayır. Görseli önce Medya Kütüphanesi'ne yükle, bağlantısını "Görsel" düğmesiyle ekle.
                İleri bir tarih seçip yayımlarsan yazı o tarihte kendiliğinden görünür.
              </p>
            </>
          )}
          {preview && (
            <div className="rounded-xl border border-slate-200 p-6 max-w-2xl">
              <h1 className="text-3xl font-bold text-slate-900 leading-tight mb-3">{f.title || "Başlık"}</h1>
              {f.summary && <p className="text-lg text-slate-500 leading-relaxed mb-6">{f.summary}</p>}
              <Preview md={f.content} />
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 mt-4 flex-wrap">
        <span className="text-xs text-slate-500 mr-auto">Durum: <b>{f.status === "published" ? "Yayında" : "Taslak"}</b></span>
        <button onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-200 text-sm">İptal</button>
        <button onClick={() => save("draft")} disabled={saving} className="px-4 py-2 rounded-lg border border-[#1e3a6e] text-[#1e3a6e] text-sm font-bold disabled:opacity-50">
          {f.status === "published" ? "Yayından kaldır (taslak yap)" : "Taslak olarak kaydet"}
        </button>
        <button onClick={() => save("published")} disabled={saving} className="px-5 py-2 rounded-lg bg-[#1e3a6e] text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50">
          {saving && <Loader2 size={15} className="animate-spin" />}
          {f.status === "published" ? "Kaydet" : "Yayımla"}
        </button>
      </div>
    </div>
  );
}
