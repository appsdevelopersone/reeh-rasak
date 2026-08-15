import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCaseSettlement } from "@/lib/settlement/getCaseSettlement";
import { buildPurchasesText, buildSettlementText, buildSummaryText, buildShoppingListText, buildContributionsText } from "@/lib/share-text";

/** GET /api/cases/:id/share-text?type=purchases|settlement|summary|shopping|contributions&lang=ar|en — FR-20 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type") ?? "summary";
  // ملاحظة: lang=en يُترك لتوسعة next-intl لاحقًا؛ النصوص هنا عربية افتراضيًا (T-03)

  const { data: caseRow } = await supabase.from("cases").select("name, currency, case_type, goal_amount_minor").eq("id", id).single();
  if (!caseRow) return NextResponse.json({ error: "الحالة غير موجودة" }, { status: 404 });

  if (type === "shopping") {
    const { data: shoppingItems } = await supabase
      .from("shopping_list_items")
      .select("text, done")
      .eq("case_id", id)
      .order("created_at", { ascending: true });
    return NextResponse.json({ text: buildShoppingListText(caseRow.name, shoppingItems ?? []) });
  }

  // حالات نوع 'donation'/'gift' لا تملك expenses/settlement إطلاقًا — نص مختلف كليًا
  if (caseRow.case_type !== "trip" || type === "contributions") {
    const { data: contributionRows } = await supabase
      .from("contributions")
      .select("amount_minor, note, case_members(display_name_in_case, users(display_name))")
      .eq("case_id", id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });

    const contributions = (contributionRows ?? []).map((c: any) => ({
      memberName: c.case_members?.display_name_in_case ?? c.case_members?.users?.display_name ?? "",
      amountMinor: c.amount_minor,
      note: c.note,
    }));
    const totalCollectedMinor = contributions.reduce((s, c) => s + c.amountMinor, 0);

    return NextResponse.json({
      text: buildContributionsText(caseRow.name, caseRow.currency, totalCollectedMinor, caseRow.goal_amount_minor, contributions),
    });
  }

  const { data: members } = await supabase
    .from("case_members")
    .select("id, display_name_in_case, users(display_name)")
    .eq("case_id", id)
    .eq("status", "approved");
  const memberNames: Record<string, string> = Object.fromEntries(
    (members ?? []).map((m: any) => [m.id, m.display_name_in_case ?? m.users?.display_name ?? ""])
  );

  const { data: expensesRows } = await supabase
    .from("expenses")
    .select("title, amount_minor, expense_payers(member_id)")
    .eq("case_id", id)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });

  const expenses = (expensesRows ?? []).map((e: any) => ({
    title: e.title,
    amountMinor: e.amount_minor,
    payerName: memberNames[e.expense_payers?.[0]?.member_id] ?? "",
  }));

  const settlement = await getCaseSettlement(id);
  const params_ = { caseName: caseRow.name, currency: caseRow.currency, expenses, settlement, memberNames };

  const text =
    type === "purchases"
      ? buildPurchasesText(params_)
      : type === "settlement"
        ? buildSettlementText(params_)
        : buildSummaryText(params_);

  return NextResponse.json({ text });
}
