import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** DELETE /api/cases/:id/contributions/:contributionId — Soft delete (C3)، المساهم نفسه أو صاحب الحالة فقط */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; contributionId: string }> }
) {
  const { id, contributionId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const { data: caseRow } = await supabase.from("cases").select("owner_id").eq("id", id).single();
  const { data: contribution } = await supabase
    .from("contributions")
    .select("id, case_members(user_id)")
    .eq("id", contributionId)
    .eq("case_id", id)
    .single();

  if (!contribution) return NextResponse.json({ error: "المساهمة غير موجودة" }, { status: 404 });

  const isOwner = caseRow?.owner_id === user.id;
  const isContributor = (contribution as any).case_members?.user_id === user.id;
  if (!isOwner && !isContributor) return NextResponse.json({ error: "لا تملك صلاحية حذف هذه المساهمة" }, { status: 403 });

  const { error } = await supabase.from("contributions").update({ deleted_at: new Date().toISOString() }).eq("id", contributionId);
  if (error) return NextResponse.json({ error: "تعذّر حذف المساهمة" }, { status: 500 });

  await supabase.from("activity_log").insert({
    case_id: id,
    actor_id: user.id,
    action_type: "contribution_deleted",
    target_type: "contribution",
    target_id: contributionId,
  });

  return NextResponse.json({ deleted: true });
}
