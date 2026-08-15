"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

interface CaseSummary {
  id: string;
  name: string;
  status: "active" | "closed";
  share_code: string;
  created_at: string;
}

/** تنسيق تاريخ الإنشاء — ملاحظة مستخدم: يريد رؤية تاريخ كل رحلة في القائمة */
function formatCaseDate(iso: string) {
  return new Date(iso).toLocaleDateString("ar-JO", { year: "numeric", month: "short", day: "numeric" });
}

/**
 * الشاشة الرئيسية — القسم ٥٢ من الوثيقة الأصلية.
 * تعرض: إنشاء حالة جديدة / الانضمام برمز / حالاتي (نشطة/سابقة).
 * FR-01: إن لم يكن للمستخدم user_id محفوظ محليًا بعد، يُوجَّه لشاشة onboarding أولًا.
 */
export default function HomePage() {
  const router = useRouter();
  const supabase = createClient();

  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.replace("/onboarding");
        return;
      }
      const res = await fetch("/api/cases");
      if (res.ok) {
        const data = await res.json();
        setCases(data.cases ?? []);
      }
      setLoading(false);
    })();
  }, [router, supabase]);

  async function handleCreateCase() {
    const name = prompt("اسم الحالة الجديدة؟");
    if (!name) return;
    const res = await fetch("/api/cases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (res.ok) {
      const data = await res.json();
      router.push(`/case/${data.shareCode}`);
    } else {
      setError("تعذّر إنشاء الحالة");
    }
  }

  async function handleJoin() {
    setError(null);
    const res = await fetch("/api/cases/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shareCode: joinCode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "الرمز غير صحيح");
      return;
    }
    router.push(`/case/${joinCode.toUpperCase()}`);
  }

  const activeCases = cases.filter((c) => c.status === "active");
  const closedCases = cases.filter((c) => c.status === "closed");

  return (
    <main className="max-w-md mx-auto px-5 pt-10 pb-16">
      <h1 className="font-display text-3xl font-extrabold text-brand text-center mb-8">ريّح راسك</h1>

      <div className="space-y-3 mb-8">
        <button onClick={handleCreateCase} className="w-full rounded-xl py-3.5 bg-brand text-white font-bold">
          إنشاء حالة جديدة
        </button>
        <div className="flex gap-2">
          <input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="رمز المشاركة"
            className="flex-1 rounded-xl border border-gray-300 px-3 py-3 text-sm"
          />
          <button onClick={handleJoin} className="rounded-xl px-4 border border-brand text-brand font-bold">
            انضمام
          </button>
        </div>
        {error && <p className="text-debit text-sm">{error}</p>}
      </div>

      <h2 className="font-semibold text-sm text-gray-500 mb-2">الحالات النشطة</h2>
      {loading ? (
        <p className="text-sm text-gray-400">جارٍ التحميل...</p>
      ) : activeCases.length === 0 ? (
        <p className="text-sm text-gray-400 mb-6">لا توجد حالات نشطة بعد</p>
      ) : (
        <ul className="space-y-2 mb-6">
          {activeCases.map((c) => (
            <li key={c.id}>
              <a href={`/case/${c.share_code}`} className="block rounded-xl bg-white border border-gray-200 px-4 py-3">
                <span className="text-sm font-semibold block">{c.name}</span>
                <span className="text-xs text-gray-400">أُنشئت في {formatCaseDate(c.created_at)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}

      {closedCases.length > 0 && (
        <>
          <h2 className="font-semibold text-sm text-gray-500 mb-2">الحالات السابقة</h2>
          <ul className="space-y-2">
            {closedCases.map((c) => (
              <li key={c.id}>
                <a href={`/case/${c.share_code}`} className="block rounded-xl bg-white border border-gray-200 px-4 py-3 text-gray-500">
                  <span className="text-sm block">{c.name} (مغلقة)</span>
                  <span className="text-xs text-gray-400">أُنشئت في {formatCaseDate(c.created_at)}</span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
