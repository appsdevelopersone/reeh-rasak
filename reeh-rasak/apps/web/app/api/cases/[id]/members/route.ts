import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCaseSettlement } from "@/lib/settlement/getCaseSettlement";

/**
 * GET /api/cases/:id/members?status=pending|approved — FR-06
 * لكل عضو approved: الاسم، total_paid، current_share، balance (من محرك التسوية).
 * حالة العضوية (approved/pending) لا تظهر إلا لصاحب الحالة (FR-06).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get("status");

  const { data: caseRow } = await supabase.from("cases").select("owner_id").eq("id", id).single();
  const isOwner = caseRow?.owner_id === user.id;

  let query = supabase
    .from("case_members")
    .select("id, user_id, display_name_in_case, status, role, users(display_name)")
    .eq("case_id", id);

  if (statusFilter) query = query.eq("status", statusFilter);
  else if (!isOwner) query = query.eq("status", "approved"); // غير المالك لا يرى pending الآخرين

  const { data: members, error } = await query;
  if (error) return NextResponse.json({ error: "تعذّر جلب المشاركين" }, { status: 500 });

  const settlement = await getCaseSettlement(id);
  const balanceByMember = new Map(settlement.balances.map((b) => [b.memberId, b]));

  const result = (members ?? []).map((m: any) => {
    const balance = balanceByMember.get(m.id);
    return {
      id: m.id,
      displayName: m.display_name_in_case ?? m.users?.display_name ?? "",
      totalPaid: balance?.paid ?? 0,
      currentShare: balance?.share ?? 0,
      balance: balance?.balance ?? 0,
      ...(isOwner ? { status: m.status, role: m.role } : {}),
    };
  });

  return NextResponse.json({ members: result });
}
