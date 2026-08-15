"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { formatMinorUnits } from "@/lib/money";

interface MemberBalance {
  memberId: string;
  name: string;
  totalPaid: number;
  currentShare: number;
  balance: number;
}
interface Settlement {
  totalExpenses: number;
  memberBalances: MemberBalance[];
  transactions: { from: string; to: string; amount: number }[];
  isSettled: boolean;
}
interface ExpenseRow {
  id: string;
  title: string;
  amount_minor: number;
  created_at: string;
}

/**
 * لوحة الحالة — القسم ٥٣: اسم الحالة، عدد المشاركين، إجمالي المصروفات،
 * رصيد المستخدم، زر إضافة مصروف، المصروفات الأخيرة، ملخص الحساب.
 * T-24, T-30..T-34, T-40..T-42.
 */
export default function CaseDashboardPage() {
  const { code } = useParams<{ code: string }>();
  const [caseId, setCaseId] = useState<string | null>(null);
  const [caseName, setCaseName] = useState("");
  const [currency, setCurrency] = useState("JOD");
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [showAddExpense, setShowAddExpense] = useState(false);

  const refresh = useCallback(async (id: string) => {
    const [settlementRes, expensesRes] = await Promise.all([
      fetch(`/api/cases/${id}/settlement`),
      fetch(`/api/cases/${id}/expenses`),
    ]);
    if (settlementRes.ok) setSettlement(await settlementRes.json());
    if (expensesRes.ok) {
      const data = await expensesRes.json();
      setExpenses(data.expenses ?? []);
    }
    // ملاحظة: الاستدعاء هنا Polling بسيط عند كل تغيير محلي. الربط بقناة
    // Realtime الفعلية عبر supabase.channel(`case:${id}`) — راجع SPECKIT
    // قسم 5.6 — يبقى TODO صريحًا حتى ربط مشروع Supabase حقيقي (T-34 تكملة).
  }, []);

  useEffect(() => {
    (async () => {
      // البحث عن الحالة عبر share_code — يتطلب Route إضافي GET /api/cases?code=
      // أو تمرير caseId مباشرة إن كان متاحًا من صفحة سابقة. هنا نفترض أن
      // `code` هو share_code، ونجلب الحالة عبر endpoint مساعد بسيط.
      const res = await fetch(`/api/cases/by-code/${code}`);
      if (!res.ok) return;
      const data = await res.json();
      setCaseId(data.id);
      setCaseName(data.name);
      setCurrency(data.currency);
      await refresh(data.id);
    })();
  }, [code, refresh]);

  if (!caseId || !settlement) {
    return <main className="max-w-md mx-auto px-5 pt-10 text-center text-gray-400">جارٍ التحميل...</main>;
  }

  const nameOf = (id: string) => settlement.memberBalances.find((m) => m.memberId === id)?.name ?? "؟";

  return (
    <main className="max-w-md mx-auto px-4 pb-16">
      <header className="bg-brand text-white rounded-b-3xl px-5 pt-6 pb-6 -mx-4 mb-5">
        <h1 className="font-display text-xl font-extrabold">{caseName}</h1>
        <div className="flex gap-3 mt-3 text-sm">
          <span className="bg-white/15 rounded-lg px-2.5 py-1">{settlement.memberBalances.length} مشاركين</span>
          <span className="bg-white/15 rounded-lg px-2.5 py-1 tabular-nums">
            {formatMinorUnits(settlement.totalExpenses, currency)} {currency}
          </span>
        </div>
      </header>

      {/* ملخص الحساب — الأرصدة مع نص صريح دائمًا (C6) */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4 mb-4">
        <h2 className="text-sm font-semibold text-gray-500 mb-3">ملخص الحساب</h2>
        <div className="space-y-2">
          {settlement.memberBalances.map((m) => {
            const isZero = Math.abs(m.balance) < 1;
            const isCredit = m.balance > 0;
            const colorClass = isZero ? "text-gray-500" : isCredit ? "text-credit-strong" : "text-debit-strong";
            return (
              <div key={m.memberId} className="flex items-center justify-between text-sm">
                <span className="font-semibold">{m.name}</span>
                <span className={`tabular-nums font-bold ${colorClass}`}>
                  {isZero
                    ? "متوازن"
                    : `${isCredit ? "له" : "عليه"} ${formatMinorUnits(Math.abs(m.balance), currency)} ${currency}`}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* خطة الدفع */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4 mb-4">
        <h2 className="text-sm font-semibold text-gray-500 mb-3">خطة الدفع</h2>
        {settlement.isSettled ? (
          <p className="text-credit-strong font-bold text-sm text-center py-2">التسوية مكتملة</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {settlement.transactions.map((t, i) => (
              <li key={i}>
                <b>{nameOf(t.from)}</b> يدفع{" "}
                <b className="tabular-nums">
                  {formatMinorUnits(t.amount, currency)} {currency}
                </b>{" "}
                إلى <b>{nameOf(t.to)}</b>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* المصروفات الأخيرة */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-gray-500">المصروفات</h2>
          <button onClick={() => setShowAddExpense(true)} className="text-xs font-bold text-white bg-brand rounded-lg px-3 py-1.5">
            + إضافة مصروف
          </button>
        </div>
        <ul className="space-y-2">
          {expenses.map((e) => (
            <li key={e.id} className="flex justify-between text-sm bg-gray-50 rounded-xl px-3 py-2">
              <span>{e.title}</span>
              <span className="tabular-nums font-semibold">
                {formatMinorUnits(e.amount_minor, currency)} {currency}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {showAddExpense && caseId && (
        <AddExpenseSheet
          caseId={caseId}
          currency={currency}
          members={settlement.memberBalances}
          onClose={() => setShowAddExpense(false)}
          onSaved={async () => {
            setShowAddExpense(false);
            await refresh(caseId);
          }}
        />
      )}
    </main>
  );
}

function AddExpenseSheet({
  caseId,
  currency,
  members,
  onClose,
  onSaved,
}: {
  caseId: string;
  currency: string;
  members: MemberBalance[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [payerId, setPayerId] = useState(members[0]?.memberId ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // idempotency_key يُنشأ في الواجهة عند بدء العملية (C7)
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  async function handleSave() {
    setError(null);
    if (!title.trim() || !amount || !payerId) {
      setError("أكمل كل الحقول المطلوبة");
      return;
    }
    setSaving(true);
    const res = await fetch(`/api/cases/${caseId}/expenses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({
        title,
        amount: parseFloat(amount),
        payers: [{ memberId: payerId, amountPaid: parseFloat(amount) }],
        beneficiaryMode: "all",
      }),
    });
    setSaving(false);
    if (!res.ok && res.status !== 409) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "تعذّر حفظ المصروف");
      return;
    }
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-white w-full max-w-md rounded-t-3xl p-5">
        <h3 className="font-display text-lg font-bold mb-4">إضافة مصروف</h3>

        <label className="text-xs font-semibold text-gray-500">ماذا تم شراؤه أو دفعه؟</label>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full mt-1 mb-3 rounded-xl border border-gray-300 px-3 py-2.5 text-sm" />

        <label className="text-xs font-semibold text-gray-500">المبلغ ({currency})</label>
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          type="number"
          step="0.001"
          className="w-full mt-1 mb-3 rounded-xl border border-gray-300 px-3 py-2.5 text-sm tabular-nums"
        />

        <label className="text-xs font-semibold text-gray-500">من دفع؟</label>
        <div className="flex gap-2 mt-1 mb-4 overflow-x-auto">
          {members.map((m) => (
            <button
              key={m.memberId}
              onClick={() => setPayerId(m.memberId)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
                payerId === m.memberId ? "bg-brand text-white" : "bg-gray-100 text-gray-700"
              }`}
            >
              {m.name}
            </button>
          ))}
        </div>

        {error && <p className="text-debit text-sm mb-3">{error}</p>}

        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-xl py-3 text-sm font-semibold border border-gray-300">
            إلغاء
          </button>
          <button onClick={handleSave} disabled={saving} className="flex-1 rounded-xl py-3 text-sm font-bold text-white bg-brand disabled:opacity-60">
            {saving ? "جارٍ الحفظ..." : "حفظ المصروف"}
          </button>
        </div>
      </div>
    </div>
  );
}
