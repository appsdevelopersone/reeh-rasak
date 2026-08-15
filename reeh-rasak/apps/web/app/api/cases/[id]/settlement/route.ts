import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCaseSettlement } from "@/lib/settlement/getCaseSettlement";

/**
 * GET /api/cases/:id/settlement — للقراءة فقط (لا يُنشئ سجلات دفع فعلي).
 * يستدعي computeSettlement عبر getCaseSettlement (نقطة الاستدعاء الوحيدة
 * المسموحة خارج packages/settlement-engine — C1, T-13).
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: members } = await supabase
    .from("case_members")
    .select("id, display_name_in_case, users(display_name)")
    .eq("case_id", id)
    .eq("status", "approved");

  const nameById = new Map(
    (members ?? []).map((m: any) => [m.id, m.display_name_in_case ?? m.users?.display_name ?? ""])
  );

  const settlement = await getCaseSettlement(id);

  return NextResponse.json({
    totalExpenses: settlement.totalExpensesMinor,
    memberBalances: settlement.balances.map((b) => ({
      memberId: b.memberId,
      name: nameById.get(b.memberId) ?? "",
      totalPaid: b.paid,
      currentShare: b.share,
      balance: b.balance,
    })),
    transactions: settlement.transactions.map((t) => ({
      from: t.from,
      to: t.to,
      amount: t.amountMinor,
    })),
    isSettled: settlement.isSettled,
  });
}
