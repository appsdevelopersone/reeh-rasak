import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { toMinorUnits } from "@/lib/money";

/**
 * POST /api/cases/:id/expenses — FR-07, FR-09, FR-10, FR-11
 * Header: Idempotency-Key: <uuid> (إلزامي — C7)
 * Body: { title, amount, payers: [{memberId, amountPaid}], beneficiaryMode, beneficiaryMemberIds?, notes? }
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: caseId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const idempotencyKey = req.headers.get("Idempotency-Key");
  if (!idempotencyKey) {
    return NextResponse.json({ error: "Idempotency-Key مطلوب" }, { status: 400 });
  }

  const { data: caseRow } = await supabase.from("cases").select("currency, status").eq("id", caseId).single();
  if (!caseRow) return NextResponse.json({ error: "الحالة غير موجودة" }, { status: 404 });
  if (caseRow.status === "closed") {
    return NextResponse.json({ error: "الحالة مغلقة — أعد فتحها لإضافة مصروفات" }, { status: 409 });
  }

  const { data: myMember } = await supabase
    .from("case_members")
    .select("id")
    .eq("case_id", caseId)
    .eq("user_id", user.id)
    .eq("status", "approved")
    .single();
  if (!myMember) return NextResponse.json({ error: "يجب أن تكون عضوًا معتمَدًا" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  if (title.length < 1 || title.length > 100) {
    return NextResponse.json({ error: "العنوان مطلوب (١-١٠٠ حرف)" }, { status: 400 });
  }

  const amountMinor = toMinorUnits(body?.amount, caseRow.currency);
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    return NextResponse.json({ error: "المبلغ يجب أن يكون رقمًا موجبًا" }, { status: 400 });
  }

  const payersInput: Array<{ memberId: string; amountPaid: number }> = Array.isArray(body?.payers)
    ? body.payers
    : [];
  if (payersInput.length === 0) {
    return NextResponse.json({ error: "الدافع محدَّد مطلوب" }, { status: 400 });
  }
  const payers = payersInput.map((p) => ({
    memberId: p.memberId,
    amountPaidMinor: toMinorUnits(p.amountPaid, caseRow.currency),
  }));
  const payersSum = payers.reduce((s, p) => s + p.amountPaidMinor, 0);
  if (payersSum !== amountMinor) {
    return NextResponse.json(
      { error: "مجموع مبالغ الدافعين يجب أن يساوي المبلغ الإجمالي تمامًا" },
      { status: 400 }
    );
  }

  const beneficiaryMode = body?.beneficiaryMode === "specific" ? "specific" : "all";
  let beneficiaryMemberIds: string[] = [];
  if (beneficiaryMode === "specific") {
    beneficiaryMemberIds = Array.isArray(body?.beneficiaryMemberIds) ? body.beneficiaryMemberIds : [];
    if (beneficiaryMemberIds.length < 2) {
      return NextResponse.json(
        { error: "يجب تحديد عضوين على الأقل عند اختيار أشخاص محددون" },
        { status: 400 }
      );
    }
  }
  // ملاحظة: لوضع 'all' لا داعي لجلب الأعضاء الحاليين هنا إطلاقًا — هذا الوضع
  // لا يخزِّن أي قائمة مستفيدين مجمَّدة (راجع التعليق قرب expense_beneficiaries
  // أدناه)، وتُحسب القائمة الفعلية ديناميكيًا فقط عند كل استدعاء لـ
  // getCaseSettlement بالاعتماد على الأعضاء المعتمَدين وقتها.

  // إدراج المصروف — unique(case_id, created_by, idempotency_key) في القاعدة يمنع التكرار فعليًا (C7)
  const { data: expense, error: expenseError } = await supabase
    .from("expenses")
    .insert({
      case_id: caseId,
      title,
      amount_minor: amountMinor,
      beneficiary_mode: beneficiaryMode,
      notes: typeof body?.notes === "string" ? body.notes : null,
      created_by: myMember.id,
      idempotency_key: idempotencyKey,
    })
    .select("id")
    .single();

  if (expenseError) {
    // 23505 = unique violation → نفس idempotency_key سبق استخدامه لنفس المستخدم (C7)
    if ((expenseError as any).code === "23505") {
      const { data: existing } = await supabase
        .from("expenses")
        .select("id")
        .eq("case_id", caseId)
        .eq("created_by", myMember.id)
        .eq("idempotency_key", idempotencyKey)
        .single();
      return NextResponse.json({ expenseId: existing?.id }, { status: 409 });
    }
    return NextResponse.json({ error: "تعذّر إنشاء المصروف" }, { status: 500 });
  }

  await supabase.from("expense_payers").insert(
    payers.map((p) => ({ expense_id: expense.id, member_id: p.memberId, amount_paid_minor: p.amountPaidMinor }))
  );

  // تخزين المستفيدين الصريح — فقط لوضع 'specific' (اختيار متعمَّد يبقى مجمَّدًا).
  // وضع 'all' لا يُخزَّن له مستفيدون هنا إطلاقًا: قرار مُعدَّل (يعكس FR-15 الأصلي،
  // راجع docs/SPECKIT.md وPROGRESS.md) — "الجميع" تُحسب ديناميكيًا من الأعضاء
  // المعتمَدين الحاليين وقت كل حساب تسوية (getCaseSettlement)، بما يشمل من
  // ينضم لاحقًا حتى لو كان المصروف قديمًا. تخزين قائمة مجمَّدة هنا سيتناقض
  // مع ذلك السلوك ولذلك أصبح متعمَّدًا تركه فارغًا لوضع 'all'.
  if (beneficiaryMode === "specific") {
    const n = beneficiaryMemberIds.length;
    const sortedIds = [...beneficiaryMemberIds].sort();
    const base = Math.floor(amountMinor / n);
    const remainder = amountMinor - base * n;
    const beneficiaryRows = sortedIds.map((memberId, i) => ({
      expense_id: expense.id,
      member_id: memberId,
      share_minor: base + (i < remainder ? 1 : 0),
    }));
    await supabase.from("expense_beneficiaries").insert(beneficiaryRows);
  }

  // طلب مستخدم صريح: أي مصروف مُسجَّل يُضاف تلقائيًا لقائمة التسوق المرجعية
  // لهذه الحالة كعنصر "مُنجَز" (لأنه اشتُري فعلًا) — أو يُعلَّم عنصر موجود
  // بنفس الاسم كمُنجَز إن وُجد، بدل تكراره. بعدها أي مشارك يضيف/يحذف يدويًا
  // من القائمة بحرّية دون قيد.
  const { data: existingItem } = await supabase
    .from("shopping_list_items")
    .select("id")
    .eq("case_id", caseId)
    .ilike("text", title)
    .maybeSingle();
  if (existingItem) {
    await supabase.from("shopping_list_items").update({ done: true, updated_at: new Date().toISOString() }).eq("id", existingItem.id);
  } else {
    await supabase.from("shopping_list_items").insert({ case_id: caseId, text: title, done: true, created_by: myMember.id });
  }

  await supabase.from("activity_log").insert({
    case_id: caseId,
    actor_id: user.id,
    action_type: "expense_created",
    target_type: "expense",
    target_id: expense.id,
    new_value: { title, amountMinor },
  });

  return NextResponse.json({ expenseId: expense.id }, { status: 201 });
}

/** GET /api/cases/:id/expenses?includeDeleted=false — FR-16 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: caseId } = await params;
  const supabase = await createClient();

  const { searchParams } = new URL(req.url);
  const includeDeleted = searchParams.get("includeDeleted") === "true";

  let query = supabase
    .from("expenses")
    .select(
      "id, title, amount_minor, beneficiary_mode, notes, created_by, created_at, updated_at, deleted_at, " +
        "expense_payers(member_id, amount_paid_minor), expense_beneficiaries(member_id)"
    )
    .eq("case_id", caseId)
    .order("created_at", { ascending: false });

  if (!includeDeleted) query = query.is("deleted_at", null);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "تعذّر جلب المصروفات" }, { status: 500 });

  return NextResponse.json({ expenses: data ?? [] });
}
