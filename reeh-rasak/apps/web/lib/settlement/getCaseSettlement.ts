import { computeSettlement, type SettlementInput, type SettlementResult } from "@reeh-rasak/settlement-engine";
import { createClient } from "@/lib/supabase/server";

/**
 * يجلب أعضاء الحالة المعتمدين (approved) ومصروفاتها غير المحذوفة من Supabase،
 * ويبنيهما بالشكل الذي يتوقعه SettlementInput، ثم يستدعي computeSettlement
 * (الدالة التجميعية الوحيدة المسموح استدعاؤها من خارج packages/settlement-engine — C1, T-13).
 *
 * هذه هي نقطة الاستدعاء الوحيدة المفترضة من الواجهة/الـ API Routes لأي حساب تسوية.
 *
 * ⚠️ قرار مُعدَّل (يعكس FR-15 الأصلي — راجع docs/SPECKIT.md قسم "قرارات مُعدَّلة"):
 * مصروف بوضع beneficiary_mode = 'all' يُحسب دائمًا على قائمة الأعضاء
 * المعتمَدين الحاليين وقت حساب التسوية، وليس على من كانوا أعضاءً وقت
 * إنشاء المصروف. أي عضو ينضم لاحقًا يشارك تلقائيًا في كل مصروفات "الجميع"
 * حتى القديمة منها. أما مصروف بوضع 'specific' فيبقى مجمَّدًا على القائمة
 * الصريحة التي اختارها منشئه وقت الإنشاء (لم يتغيّر — هذا اختيار مقصود
 * ولا معنى لإعادة حسابه تلقائيًا).
 */
export async function getCaseSettlement(caseId: string): Promise<SettlementResult> {
  const supabase = await createClient();

  const { data: members, error: membersError } = await supabase
    .from("case_members")
    .select("id, user_id, display_name_in_case, users(display_name)")
    .eq("case_id", caseId)
    .eq("status", "approved");

  if (membersError) throw membersError;

  const currentMemberIds = (members ?? []).map((m: any) => m.id);

  const { data: expenses, error: expensesError } = await supabase
    .from("expenses")
    .select(
      "id, amount_minor, beneficiary_mode, expense_payers(member_id, amount_paid_minor), expense_beneficiaries(member_id)"
    )
    .eq("case_id", caseId)
    .is("deleted_at", null);

  if (expensesError) throw expensesError;

  const input: SettlementInput = {
    members: (members ?? []).map((m: any) => ({
      id: m.id,
      name: m.display_name_in_case ?? m.users?.display_name ?? "",
    })),
    expenses: (expenses ?? []).map((e: any) => ({
      id: e.id,
      amountMinor: e.amount_minor,
      payers: (e.expense_payers ?? []).map((p: any) => ({
        memberId: p.member_id,
        amountPaidMinor: p.amount_paid_minor,
      })),
      // 'all' → القائمة الحالية دومًا (ديناميكي). 'specific' → القائمة المخزَّنة وقت الإنشاء (مجمَّدة).
      beneficiaries:
        e.beneficiary_mode === "all"
          ? currentMemberIds.map((id: string) => ({ memberId: id }))
          : (e.expense_beneficiaries ?? []).map((b: any) => ({ memberId: b.member_id })),
    })),
  };

  return computeSettlement(input);
}
