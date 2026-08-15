import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * POST /api/cases/join — FR-03
 * Body: { shareCode: string }
 * Response 200: { caseId, memberStatus }
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const shareCode = typeof body?.shareCode === "string" ? body.shareCode.trim().toUpperCase() : "";
  if (!shareCode) return NextResponse.json({ error: "الرمز غير صحيح" }, { status: 400 });

  const { data: caseRow, error: caseError } = await supabase
    .from("cases")
    .select("id")
    .eq("share_code", shareCode)
    .maybeSingle();

  if (caseError || !caseRow) {
    return NextResponse.json({ error: "الرمز غير صحيح" }, { status: 404 });
  }

  const { data: existingMember } = await supabase
    .from("case_members")
    .select("id, status")
    .eq("case_id", caseRow.id)
    .eq("user_id", user.id)
    .maybeSingle();

  // عضو مسبقًا بأي حالة (pending/approved) → لا يُنشأ طلب جديد، يُعرض وضعه الحالي
  if (existingMember && existingMember.status !== "rejected") {
    return NextResponse.json({ caseId: caseRow.id, memberStatus: existingMember.status });
  }

  // كان مرفوضًا سابقًا → يُعاد الطلب إلى pending عند إعادة إدخال الرمز (FR-04)
  if (existingMember && existingMember.status === "rejected") {
    const { error: updateError } = await supabase
      .from("case_members")
      .update({ status: "pending" })
      .eq("id", existingMember.id);
    if (updateError) return NextResponse.json({ error: "تعذّر إرسال طلب الانضمام" }, { status: 500 });

    await supabase.from("activity_log").insert({
      case_id: caseRow.id,
      actor_id: user.id,
      action_type: "member_join_requested",
      target_type: "member",
      target_id: existingMember.id,
    });
    return NextResponse.json({ caseId: caseRow.id, memberStatus: "pending" });
  }

  // طلب انضمام جديد بالكامل
  const { data: newMember, error: insertError } = await supabase
    .from("case_members")
    .insert({ case_id: caseRow.id, user_id: user.id, status: "pending", role: "member" })
    .select("id")
    .single();

  if (insertError || !newMember) {
    return NextResponse.json({ error: "تعذّر إرسال طلب الانضمام" }, { status: 500 });
  }

  await supabase.from("activity_log").insert({
    case_id: caseRow.id,
    actor_id: user.id,
    action_type: "member_join_requested",
    target_type: "member",
    target_id: newMember.id,
  });

  return NextResponse.json({ caseId: caseRow.id, memberStatus: "pending" });
}
