import { useEffect, useState } from "react";
import { ClipboardList, ArrowRight } from "lucide-react";
import { API } from "@/lib/api-url";
import { colors, fonts } from "./tokens";

/**
 * Mobil ana sayfada "Ödevlerim" girişi. Yalnızca eğitmeni ödev vermiş öğrencide görünür;
 * yapılacak ödev varsa sayısını, yoksa değerlendirme durumunu gösterir.
 */
export default function MyHomeworkCard() {
  const [total, setTotal] = useState(0);
  const [todo, setTodo] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API}/student/homework`, { headers: { Authorization: `Bearer ${localStorage.getItem("sphere_token")}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !Array.isArray(d?.homework)) return;
        setTotal(d.homework.length);
        setTodo(d.homework.filter((h: { status: string }) => h.status === "assigned").length);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  if (total === 0) return null;

  return (
    <a
      href="/student/homework"
      style={{
        display: "flex", alignItems: "center", gap: 14,
        padding: "16px 18px", margin: "0 0 14px",
        background: colors.brand, color: "#ffffff",
        borderRadius: 18, textDecoration: "none",
      }}
    >
      <span style={{
        width: 44, height: 44, borderRadius: 12, flexShrink: 0,
        background: "rgba(255,255,255,0.12)",
        display: "flex", alignItems: "center", justifyContent: "center",
      }}>
        <ClipboardList size={22} strokeWidth={2} color="#4dcfff" />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontFamily: fonts.heading, fontWeight: 800, fontSize: 16, lineHeight: 1.2 }}>
          Ödevlerim
        </span>
        <span style={{ display: "block", fontFamily: fonts.body, fontWeight: 500, fontSize: 13, color: "#4dcfff", marginTop: 2 }}>
          {todo > 0 ? `${todo} ödev seni bekliyor` : "Bekleyen ödevin yok · gönderdiklerine bak"}
        </span>
      </span>
      <ArrowRight size={20} strokeWidth={2.5} color="#ffffff" />
    </a>
  );
}
