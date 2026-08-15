import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { toMinorUnits } from "@/lib/money";

/**
 * قاعدة حاسمة (FR-17): صلاحية التعديل/الحذف تُبنى على created_by (من أدخل
 * العملية)، وليس على paid_by، بالإضافة إلى owner الذي يملك صلاحية كاملة.
 */
async function assertCanEdit(supabase: any, caseId: string, expenseId: string, userId: string) {
  const { data: caseRow } = await supabase.from("cases").select("owner_id, currency, status").eq("id", caseId).single();
  if (!caseRow) return { ok: false, status: 404, error: "الحالة غير موجودة" };
  if (caseRow.status === "closed") return { ok: false, status: 409, error: "الحالة مغلقة" };

  const { data: expense } = await supabase
    .from("expenses")
    .select("id, created_by, case_members!expenses_created_by_fkey(user_id)")
    .eq("id", expenseId)
    .eq("case_id", caseId)
    .single();
  if (!expense) return { ok: false, status: 404, error: "المصروف غير موجود" };

  const isOwner = caseRow.owner_id === userId;
  const isCreator = expense.case_members?.user_id === userId;
  if (!isOwner && !isCreator) return { ok: false, status: 403, error: "لا تملك صلاحية تعديل هذا المصروف" };

  return { ok: true, currency: caseRow.currency };
}

/** PATCH /api/cases/:id/expenses/:expenseId — owner أو created_by فقط */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; expenseId: string }> }
) {
  const { id: caseId, expenseId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const permission = await assertCanEdit(supabase, caseId, expenseId, user.id);
  if (!permission.ok) return NextResponse.json({ error: permission.error }, { status: permission.status });

  const { data: before } = await supabase.from("expenses").select("*").eq("id", expenseId).single();

  const body = await req.json().catch(() => null);
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body?.title === "string") updates.title = body.title.trim();
  if (body?.amount !== undefined) updates.amount_minor = toMinorUnits(body.amount, permission.currency);
  if (typeof body?.notes === "string") updates.notes = body.notes;

  const { data, error } = await supabase
    .from("expenses")
    .update(updates)
    .eq("id", expenseId)
    .select()
    .single();

  if (error || !data) return NextResponse.json({ error: "تعذّر تعديل المصروف" }, { status: 500 });

  // ملاحظة: تعديل payers/beneficiaries (إن أُرسلا) يتطلب حذف الصفوف القديمة
  // وإعادة إدراجها بنفس منطق POST — تُرك كتوسعة لاحقة صريحة عند الحاجة الفعلية.

  await supabase.from("activity_log").insert({
    case_id: caseId,
    actor_id: user.id,
    action_type: "expense_updated",
    target_type: "expense",
    target_id: expenseId,
    old_value: before,
    new_value: data,
  });

  return NextResponse.json({ expenseId: data.id });
}

/** DELETE /api/cases/:id/expenses/:expenseId — Soft delete فقط (C3) */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; expenseId: string }> }
) {
  const { id: caseId, expenseId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const permission = await assertCanEdit(supabase, caseId, expenseId, user.id);
  if (!permission.ok) return NextResponse.json({ error: permission.error }, { status: permission.status });

  const { error } = await supabase
    .from("expenses")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", expenseId);

  if (error) return NextResponse.json({ error: "تعذّر حذف المصروف" }, { status: 500 });

  await supabase.from("activity_log").insert({
    case_id: caseId,
    actor_id: user.id,
    action_type: "expense_deleted",
    target_type: "expense",
    target_id: expenseId,
  });

  return NextResponse.json({ deleted: true });
}
