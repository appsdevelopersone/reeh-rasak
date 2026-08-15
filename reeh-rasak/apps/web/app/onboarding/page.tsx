"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** FR-01: شاشة إدخال الاسم الأساسي عند أول استخدام */
export default function OnboardingPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    setError(null);
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 50) {
      setError("الاسم يجب أن يكون بين 2 و50 حرفًا");
      return;
    }
    setSubmitting(true);
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: trimmed }),
    });
    setSubmitting(false);
    if (!res.ok) {
      setError("تعذّر إنشاء الحساب، حاول مرة أخرى");
      return;
    }
    router.replace("/");
  }

  return (
    <main className="max-w-sm mx-auto px-6 pt-20">
      <h1 className="font-display text-2xl font-extrabold text-brand mb-2 text-center">أهلًا بك في ريّح راسك</h1>
      <p className="text-sm text-gray-500 text-center mb-8">ما اسمك؟ سيظهر هذا الاسم في كل الحالات التي تنضم إليها.</p>

      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="اسمك"
        className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm mb-3"
      />
      {error && <p className="text-debit text-sm mb-3">{error}</p>}

      <button
        onClick={handleSubmit}
        disabled={submitting}
        className="w-full rounded-xl py-3.5 bg-brand text-white font-bold disabled:opacity-60"
      >
        {submitting ? "جارٍ الحفظ..." : "ابدأ"}
      </button>
    </main>
  );
}
