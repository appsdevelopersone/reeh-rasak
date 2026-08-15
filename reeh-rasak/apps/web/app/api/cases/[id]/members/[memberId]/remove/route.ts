import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * PATCH /api/cases/:id/members/:memberId/remove — owner only.
 * قرار حاسم (FR-15): لا حذف فعلي؛ status='removed' فقط. مصروفاته وحصصه
 * التاريخية تبقى كما هي في السجل، لكنه لا يظهر كمستفيد افتراضي ضمن "الجميع"
 * في مصروفات جديدة بعد تاريخ إزالته.
 */
export async function PATCH(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; memberId: string }> }
) {
  const { id, memberId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const { data: caseRow } = await supabase.from("cases").select("owner_id").eq("id", id).single();
  if (caseRow?.owner_id !== user.id) {
    return NextResponse.json({ error: "صلاحية صاحب الحالة فقط" }, { status: 403 });
  }

  const { data, error } = await supabase
    .from("case_members")
    .update({ status: "removed" })
    .eq("id", memberId)
    .eq("case_id", id)
    .select("status")
    .single();

  if (error || !data) return NextResponse.json({ error: "تعذّر إزالة العضو" }, { status: 500 });

  await supabase.from("activity_log").insert({
    case_id: id,
    actor_id: user.id,
    action_type: "member_removed",
    target_type: "member",
    target_id: memberId,
  });

  return NextResponse.json({ status: data.status });
}
