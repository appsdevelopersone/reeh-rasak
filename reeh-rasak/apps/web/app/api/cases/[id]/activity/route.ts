import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** GET /api/cases/:id/activity?limit=50&before=<timestamp> — FR-18 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { searchParams } = new URL(req.url);
  const limit = Math.min(200, Number(searchParams.get("limit")) || 50);
  const before = searchParams.get("before");

  let query = supabase
    .from("activity_log")
    .select("id, actor_id, action_type, target_type, target_id, old_value, new_value, created_at")
    .eq("case_id", id)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (before) query = query.lt("created_at", before);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "تعذّر جلب سجل النشاط" }, { status: 500 });

  return NextResponse.json({ activities: data ?? [] });
}
