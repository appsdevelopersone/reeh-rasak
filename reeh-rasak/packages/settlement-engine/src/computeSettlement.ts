import type { SettlementInput, SettlementResult } from "./types";
import { calculateBalances } from "./calculateBalances";
import { simplifyDebts } from "./simplifyDebts";

/**
 * الدالة التجميعية الوحيدة التي يجب أن تستدعيها الواجهة/الخادم (T-13).
 * ممنوع فتح calculateBalances/simplifyDebts/distributeShareEqually مباشرة
 * خارج هذه الحزمة (C1).
 *
 * تعيد الحساب بالكامل من الصفر في كل مرة (Full Recompute) — لا Patch جزئي (FR-15).
 */
export function computeSettlement(input: SettlementInput): SettlementResult {
  const balances = calculateBalances(input);
  const transactions = simplifyDebts(balances);
  const totalExpensesMinor = input.expenses.reduce((sum, e) => sum + e.amountMinor, 0);

  return {
    totalExpensesMinor,
    balances,
    transactions,
    isSettled: transactions.length === 0,
  };
}
