import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/contacts/suggested?excludeCaseId=<uuid> — ميزة جديدة (طلب مستخدم):
 * يقترح على المستخدم أشخاصًا شارك معهم حالات سابقة، مجمَّعين حسب اسم تلك
 * الحالة (كتقريب بسيط لفكرة "مجموعات" — مثال: كل من شاركوه في "رحلة مدرسة
 * النور" يظهرون تحت نفس المجموعة). هذا حل أولي بسيط، وليس نظام "مجموعات
 * محفوظة" حقيقي (Saved Groups) — راجع PROGRESS.md للتصميم الأعمق المقترح.
 */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const excludeCaseId = searchParams.get("excludeCaseId");

  // كل الحالات التي كان فيها المستخدم عضوًا معتمَدًا من قبل
  const { data: myCaseMemberships } = await supabase
    .from("case_members")
    .select("case_id, cases(name)")
    .eq("user_id", user.id)
    .eq("status", "approved");

  const caseIds = (myCaseMemberships ?? [])
    .map((m: any) => m.case_id)
    .filter((cid: string) => cid !== excludeCaseId);

  if (caseIds.length === 0) return NextResponse.json({ groups: [] });

  const caseNameById = new Map((myCaseMemberships ?? []).map((m: any) => [m.case_id, m.cases?.name]));

  const { data: coMembers } = await supabase
    .from("case_members")
    .select("case_id, user_id, display_name_in_case, users(display_name)")
    .in("case_id", caseIds)
    .eq("status", "approved")
    .neq("user_id", user.id);

  // تجميع حسب اسم الحالة التي جمعتهم؛ إزالة التكرار داخل كل مجموعة حسب user_id
  const groups = new Map<string, Map<string, { userId: string; name: string }>>();
  for (const m of coMembers ?? []) {
    const groupName = caseNameById.get(m.case_id) ?? "حالات سابقة";
    if (!groups.has(groupName)) groups.set(groupName, new Map());
    const name = m.display_name_in_case ?? (m as any).users?.display_name ?? "";
    groups.get(groupName)!.set(m.user_id, { userId: m.user_id, name });
  }

  const result = Array.from(groups.entries()).map(([groupName, peopleMap]) => ({
    group: groupName,
    people: Array.from(peopleMap.values()),
  }));

  return NextResponse.json({ groups: result });
}
