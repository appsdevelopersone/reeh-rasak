import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** PATCH /api/cases/:id/shopping-list/:itemId — Body: { done?: boolean, text?: string } */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const { id, itemId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body?.done === "boolean") updates.done = body.done;
  if (typeof body?.text === "string" && body.text.trim()) updates.text = body.text.trim();

  const { data, error } = await supabase
    .from("shopping_list_items")
    .update(updates)
    .eq("id", itemId)
    .eq("case_id", id)
    .select("id, text, done")
    .single();

  if (error || !data) return NextResponse.json({ error: "تعذّر تحديث العنصر" }, { status: 500 });
  return NextResponse.json(data);
}

/** DELETE /api/cases/:id/shopping-list/:itemId */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const { id, itemId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const { error } = await supabase.from("shopping_list_items").delete().eq("id", itemId).eq("case_id", id);
  if (error) return NextResponse.json({ error: "تعذّر حذف العنصر" }, { status: 500 });

  return NextResponse.json({ deleted: true });
}
