/**
 * أنواع محرك التسوية — مطابقة لـ SPECKIT قسم 4.1
 * كل المبالغ integer بوحدة "أصغر جزء من العملة" (fils/cents). ممنوع float.
 */

export type MemberId = string;

export interface Member {
  id: MemberId;
  name: string;
}

export interface ExpensePayer {
  memberId: MemberId;
  amountPaidMinor: number; // integer
}

export interface ExpenseBeneficiaryInput {
  memberId: MemberId;
}

export interface Expense {
  id: string;
  amountMinor: number; // integer, sum(payers.amountPaidMinor) must equal this
  payers: ExpensePayer[];
  beneficiaries: ExpenseBeneficiaryInput[];
}

export interface SettlementInput {
  /** approved members only, any order (engine sorts internally by id for determinism) */
  members: Member[];
  /** non-deleted expenses only (deleted_at IS NULL) */
  expenses: Expense[];
}

export interface MemberBalance {
  memberId: MemberId;
  paid: number; // total paid (minor units)
  share: number; // total share owed (minor units)
  balance: number; // paid - share; positive = "له", negative = "عليه"
}

export interface Transaction {
  from: MemberId; // من يدفع
  to: MemberId; // لمن يدفع
  amountMinor: number;
}

export interface SettlementResult {
  totalExpensesMinor: number;
  balances: MemberBalance[];
  transactions: Transaction[];
  isSettled: boolean;
}
