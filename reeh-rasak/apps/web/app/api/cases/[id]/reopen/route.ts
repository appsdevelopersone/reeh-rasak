import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** POST /api/cases/:id/reopen — owner only (FR-21) */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const { data, error } = await supabase
    .from("cases")
    .update({ status: "active", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("owner_id", user.id)
    .select("status")
    .single();

  if (error || !data) return NextResponse.json({ error: "تعذّر إعادة فتح الحالة" }, { status: 403 });

  await supabase.from("activity_log").insert({
    case_id: id,
    actor_id: user.id,
    action_type: "case_reopened",
    target_type: "case",
    target_id: id,
  });

  return NextResponse.json({ status: data.status });
}
