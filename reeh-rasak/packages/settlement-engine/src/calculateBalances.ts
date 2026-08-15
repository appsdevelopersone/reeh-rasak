import type { MemberBalance, SettlementInput } from "./types";
import { distributeShareEqually } from "./calculateShares";

/**
 * يحسب total_paid و total_share و balance لكل عضو، اعتمادًا على كل المصروفات
 * غير المحذوفة في input.expenses. مطابق حرفيًا لـ SPECKIT قسم 4.3.
 *
 * @param input مشاركون approved + مصروفات غير محذوفة
 * @returns رصيد كل عضو (paid, share, balance)، بحيث مجموع كل الأرصدة = صفر بالضبط
 */
export function calculateBalances(input: SettlementInput): MemberBalance[] {
  const paidMap = new Map<string, number>();
  const shareMap = new Map<string, number>();
  for (const member of input.members) {
    paidMap.set(member.id, 0);
    shareMap.set(member.id, 0);
  }

  for (const expense of input.expenses) {
    for (const payer of expense.payers) {
      paidMap.set(payer.memberId, (paidMap.get(payer.memberId) ?? 0) + payer.amountPaidMinor);
    }

    const beneficiaryIds = expense.beneficiaries.map((b) => b.memberId);
    if (beneficiaryIds.length === 0) continue; // لا يوزَّع شيء (توثيق فقط، بلا تأثير على التسوية)

    const shares = distributeShareEqually(expense.amountMinor, beneficiaryIds);
    for (const [memberId, shareMinor] of shares) {
      shareMap.set(memberId, (shareMap.get(memberId) ?? 0) + shareMinor);
    }
  }

  const balances: MemberBalance[] = input.members.map((member) => {
    const paid = paidMap.get(member.id) ?? 0;
    const share = shareMap.get(member.id) ?? 0;
    return { memberId: member.id, paid, share, balance: paid - share };
  });

  // تحقق إلزامي: مجموع كل الأرصدة يجب أن يساوي صفرًا تمامًا
  const totalBalance = balances.reduce((a, b) => a + b.balance, 0);
  if (totalBalance !== 0) {
    throw new Error(
      `خطأ داخلي حرج: مجموع الأرصدة لا يساوي صفرًا (${totalBalance}). ` +
        `على الأرجح مصروف يحوي مستفيدين غير موجودين ضمن members، أو دافعين غير معرَّفين.`
    );
  }

  return balances;
}
