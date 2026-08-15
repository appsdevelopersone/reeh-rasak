import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** GET /api/cases/:id/shopping-list — قائمة التسوق المرجعية لهذه الحالة */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("shopping_list_items")
    .select("id, text, done, created_at")
    .eq("case_id", id)
    .order("created_at", { ascending: true });

  if (error) return NextResponse.json({ error: "تعذّر جلب قائمة التسوق" }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}

/** POST /api/cases/:id/shopping-list — Body: { text } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const { data: myMember } = await supabase
    .from("case_members")
    .select("id")
    .eq("case_id", id)
    .eq("user_id", user.id)
    .eq("status", "approved")
    .single();
  if (!myMember) return NextResponse.json({ error: "يجب أن تكون عضوًا معتمَدًا" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return NextResponse.json({ error: "النص مطلوب" }, { status: 400 });

  const { data, error } = await supabase
    .from("shopping_list_items")
    .insert({ case_id: id, text, created_by: myMember.id })
    .select("id, text, done")
    .single();

  if (error) return NextResponse.json({ error: "تعذّر إضافة العنصر" }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}
