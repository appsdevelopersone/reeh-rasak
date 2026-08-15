import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** GET /api/cases/:id — RLS يضمن ألا يُرجِع بيانات لغير الأعضاء المعتمدين أو المالك (C2) */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cases")
    .select("id, name, description, currency, share_code, status, owner_id, created_at")
    .eq("id", id)
    .single();

  if (error || !data) return NextResponse.json({ error: "الحالة غير موجودة" }, { status: 404 });
  return NextResponse.json(data);
}

/**
 * PATCH /api/cases/:id — owner فقط (تُفرَض أيضًا عبر RLS كخط دفاع ثانٍ)
 * قاعدة حاسمة (FR-25): currency قابل للتعديل فقط إذا لا توجد مصروفات على الحالة بعد.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const updates: Record<string, unknown> = {};
  if (typeof body?.name === "string") updates.name = body.name.trim();
  if (typeof body?.description === "string") updates.description = body.description;

  if (typeof body?.currency === "string") {
    const { count } = await supabase
      .from("expenses")
      .select("id", { count: "exact", head: true })
      .eq("case_id", id)
      .is("deleted_at", null);
    if ((count ?? 0) > 0) {
      return NextResponse.json(
        { error: "لا يمكن تغيير العملة بعد وجود مصروفات في الحالة" },
        { status: 409 }
      );
    }
    updates.currency = body.currency;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "لا توجد حقول لتحديثها" }, { status: 400 });
  }
  updates.updated_at = new Date().toISOString();

  const { data: before } = await supabase.from("cases").select("*").eq("id", id).single();

  const { data, error } = await supabase
    .from("cases")
    .update(updates)
    .eq("id", id)
    .eq("owner_id", user.id) // خط دفاع ثانٍ صريح فوق RLS
    .select()
    .single();

  if (error || !data) return NextResponse.json({ error: "تعذّر التحديث" }, { status: 403 });

  await supabase.from("activity_log").insert({
    case_id: id,
    actor_id: user.id,
    action_type: "case_updated",
    target_type: "case",
    target_id: id,
    old_value: before,
    new_value: data,
  });

  return NextResponse.json(data);
}
