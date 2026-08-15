import type { SettlementResult } from "@reeh-rasak/settlement-engine";
import { formatMinorUnits } from "@/lib/money";

interface ExpenseRow {
  title: string;
  amountMinor: number;
  payerName: string;
}

interface ShareTextParams {
  caseName: string;
  currency: string;
  expenses: ExpenseRow[];
  settlement: SettlementResult;
  memberNames: Record<string, string>; // memberId -> name
}

/** FR-19/FR-20: كشف المشتريات النهائي كنص جاهز للمشاركة */
export function buildPurchasesText({ caseName, currency, expenses }: ShareTextParams): string {
  const lines = [caseName, "", "المشتريات:", ""];
  for (const e of expenses) {
    lines.push(`${e.title}: ${formatMinorUnits(e.amountMinor, currency)} د.أ (${e.payerName})`);
  }
  const total = expenses.reduce((s, e) => s + e.amountMinor, 0);
  lines.push("", "الإجمالي:", `${formatMinorUnits(total, currency)} د.أ`);
  return lines.join("\n");
}

/**
 * FR-20: نص التسوية (خطة الدفع) جاهز للمشاركة.
 * قاعدة صارمة (ملاحظة مستخدم حاسمة): لا تُستخدم رموز الأسهم ولا الشرطات
 * الطويلة في أي نص يراه المستخدم؛ كل العلاقات تُكتب بالكلمات صراحة.
 */
export function buildSettlementText({ caseName, currency, settlement, memberNames }: ShareTextParams): string {
  const lines = [
    caseName,
    `إجمالي المصروفات: ${formatMinorUnits(settlement.totalExpensesMinor, currency)} د.أ`,
    `عدد المشاركين: ${settlement.balances.length}`,
    "",
  ];
  if (settlement.isSettled) {
    lines.push("التسوية مكتملة.");
  } else {
    for (const t of settlement.transactions) {
      lines.push(
        `${memberNames[t.from] ?? t.from} يدفع ${formatMinorUnits(t.amountMinor, currency)} د.أ إلى ${
          memberNames[t.to] ?? t.to
        }.`
      );
    }
    lines.push("", "بعد تنفيذ هذه العمليات: التسوية مكتملة.");
  }
  return lines.join("\n");
}

interface ShoppingItemRow {
  text: string;
  done: boolean;
}

interface ContributionRow {
  memberName: string;
  amountMinor: number;
  note?: string | null;
}

/** ميزة جديدة (تبرع/هدية جماعية): نص المساهمين جاهز للمشاركة خارج التطبيق */
export function buildContributionsText(
  caseName: string,
  currency: string,
  totalCollectedMinor: number,
  goalAmountMinor: number | null,
  contributions: ContributionRow[]
): string {
  const lines = [caseName, ""];
  if (goalAmountMinor) {
    lines.push(`تم جمع ${formatMinorUnits(totalCollectedMinor, currency)} من أصل ${formatMinorUnits(goalAmountMinor, currency)} د.أ`);
  } else {
    lines.push(`إجمالي المساهمات: ${formatMinorUnits(totalCollectedMinor, currency)} د.أ`);
  }
  lines.push("", "المساهمون:");
  for (const c of contributions) {
    lines.push(`${c.memberName}: ${formatMinorUnits(c.amountMinor, currency)} د.أ${c.note ? ` (${c.note})` : ""}`);
  }
  return lines.join("\n");
}

/** ميزة جديدة (طلب مستخدم): نص قائمة التسوق جاهز للمشاركة خارج التطبيق */
export function buildShoppingListText(caseName: string, items: ShoppingItemRow[]): string {
  const lines = [caseName, "قائمة التسوق:", ""];
  for (const it of items) lines.push(`${it.done ? "[x]" : "[ ]"} ${it.text}`);
  return lines.join("\n");
}

/** FR-20: مشاركة ملخص الحالة الشامل — يدمج المشتريات والتسوية وحصص كل عضو */
export function buildSummaryText(params: ShareTextParams): string {
  const { currency, settlement, memberNames } = params;
  const divider = "-----------------";
  const lines = [buildPurchasesText(params), "", divider, "", buildSettlementText(params), "", divider, "", "تفاصيل كل مشارك:"];
  for (const b of settlement.balances) {
    const name = memberNames[b.memberId] ?? b.memberId;
    const status =
      b.balance > 0
        ? `له ${formatMinorUnits(b.balance, currency)} د.أ`
        : b.balance < 0
          ? `عليه ${formatMinorUnits(-b.balance, currency)} د.أ`
          : "متوازن";
    lines.push(`${name}: دفع ${formatMinorUnits(b.paid, currency)}، حصته ${formatMinorUnits(b.share, currency)}، ${status}`);
  }
  return lines.join("\n");
}
