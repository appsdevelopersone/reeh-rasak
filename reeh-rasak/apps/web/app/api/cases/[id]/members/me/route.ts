import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * PATCH /api/cases/:id/members/me — FR-05
 * Body: { displayNameInCase: string }
 * يغيّر الاسم داخل هذه الحالة فقط، دون المساس بـ users.display_name الأساسي.
 *
 * قاعدة إضافية (طلب مستخدم صريح): يُرفض الاسم إذا كان مطابقًا (بعد تجاهل
 * حالة الأحرف والمسافات الزائدة) لاسم عضو آخر في نفس الحالة — سواء كان
 * ذلك العضو معتمَدًا أو بانتظار الموافقة — منعًا لالتباس هوية شخصين
 * بنفس الاسم داخل نفس الحالة.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const displayNameInCase = typeof body?.displayNameInCase === "string" ? body.displayNameInCase.trim() : "";
  if (!displayNameInCase) return NextResponse.json({ error: "الاسم مطلوب" }, { status: 400 });

  const { data: otherMembers } = await supabase
    .from("case_members")
    .select("user_id, display_name_in_case, users(display_name)")
    .eq("case_id", id)
    .neq("user_id", user.id)
    .in("status", ["approved", "pending"]);

  const normalized = displayNameInCase.toLowerCase();
  const collision = (otherMembers ?? []).some((m: any) => {
    const otherName = (m.display_name_in_case ?? m.users?.display_name ?? "").trim().toLowerCase();
    return otherName === normalized;
  });
  if (collision) {
    return NextResponse.json(
      { error: `يوجد مشارك آخر بنفس الاسم "${displayNameInCase}" في هذه الحالة. اختر اسمًا مختلفًا قليلًا (مثال: أضف اسم العائلة) لتفادي الالتباس.` },
      { status: 409 }
    );
  }

  const { data, error } = await supabase
    .from("case_members")
    .update({ display_name_in_case: displayNameInCase })
    .eq("case_id", id)
    .eq("user_id", user.id)
    .select("display_name_in_case")
    .single();

  if (error || !data) return NextResponse.json({ error: "تعذّر تحديث الاسم" }, { status: 500 });

  return NextResponse.json({ displayNameInCase: data.display_name_in_case });
}
