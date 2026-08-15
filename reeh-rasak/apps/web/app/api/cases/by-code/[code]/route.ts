import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/cases/by-code/:code — يبحث عن حالة برمز المشاركة (share_code).
 * مسار مساعد غير مذكور صراحة في عقود API الأصلية (قسم 5) لكن مطلوب عمليًا
 * لأن روابط الحالة في الواجهة (/case/[code]) تعتمد على الرمز لا الـ UUID.
 * RLS تضمن ألا تُرجَع بيانات حالة المستخدم ليس عضوًا معتمَدًا فيها أو مالكها.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("cases")
    .select("id, name, description, currency, share_code, status, owner_id, created_at")
    .eq("share_code", code.toUpperCase())
    .single();

  if (error || !data) return NextResponse.json({ error: "الحالة غير موجودة" }, { status: 404 });
  return NextResponse.json(data);
}
