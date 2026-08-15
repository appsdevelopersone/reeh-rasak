import type { MemberBalance, Transaction } from "./types";

/**
 * يبسّط الديون إلى أقل عدد ممكن من عمليات الدفع (Greedy Minimum Cash Flow).
 * مطابق حرفيًا لـ SPECKIT قسم 4.4.
 *
 * @param balances أرصدة الأعضاء (ناتج calculateBalances)
 * @returns قائمة معاملات {from, to, amountMinor}؛ فارغة يعني "التسوية مكتملة"
 */
export function simplifyDebts(balances: MemberBalance[]): Transaction[] {
  type Bucket = { id: string; amount: number };

  const byIdAsc = (a: Bucket, b: Bucket) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const byAmountDescThenIdAsc = (a: Bucket, b: Bucket) =>
    b.amount - a.amount || byIdAsc(a, b);

  const creditors: Bucket[] = balances
    .filter((b) => b.balance > 0)
    .map((b) => ({ id: b.memberId, amount: b.balance }))
    .sort(byAmountDescThenIdAsc);

  const debtors: Bucket[] = balances
    .filter((b) => b.balance < 0)
    .map((b) => ({ id: b.memberId, amount: -b.balance }))
    .sort(byAmountDescThenIdAsc);

  const transactions: Transaction[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const settleAmount = Math.min(debtor.amount, creditor.amount);

    if (settleAmount > 0) {
      transactions.push({ from: debtor.id, to: creditor.id, amountMinor: settleAmount });
    }

    debtor.amount -= settleAmount;
    creditor.amount -= settleAmount;

    if (debtor.amount === 0) i += 1;
    if (creditor.amount === 0) j += 1;
  }

  return transactions;
}
