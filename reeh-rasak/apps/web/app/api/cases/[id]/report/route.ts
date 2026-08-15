import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCaseSettlement } from "@/lib/settlement/getCaseSettlement";

/** GET /api/cases/:id/report — FR-50: تقرير شامل للحالة */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const settlement = await getCaseSettlement(id);
  const memberCount = settlement.balances.length;
  const averageShare = memberCount > 0 ? Math.round(settlement.totalExpensesMinor / memberCount) : 0;
  const totalPaid = settlement.balances.reduce((s, b) => s + b.paid, 0);

  return NextResponse.json({
    totalPaid,
    totalExpenses: settlement.totalExpensesMinor,
    memberCount,
    averageShare,
    perMemberBreakdown: settlement.balances,
    settlement: {
      transactions: settlement.transactions,
      isSettled: settlement.isSettled,
    },
  });
}
