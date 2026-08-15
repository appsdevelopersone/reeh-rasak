import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * POST /api/users — FR-01: إنشاء هوية المستخدم الأساسية
 * Body: { displayName: string }
 * Response 201: { userId, displayName }
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const displayName = typeof body?.displayName === "string" ? body.displayName.trim() : "";

  if (displayName.length < 2 || displayName.length > 50) {
    return NextResponse.json(
      { error: "الاسم يجب أن يكون بين 2 و50 حرفًا" },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("users")
    .insert({ display_name: displayName })
    .select("id, display_name")
    .single();

  if (error) {
    return NextResponse.json({ error: "تعذّر إنشاء المستخدم" }, { status: 500 });
  }

  return NextResponse.json({ userId: data.id, displayName: data.display_name }, { status: 201 });
}
