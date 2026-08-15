/**
 * طبقة عرض القيم المالية فقط. التحويل بين القيمة المعروضة (مثال 45.750)
 * والقيمة الداخلية بوحدة أصغر جزء من العملة (amountMinor) يتم هنا فقط،
 * ولا يُستخدم float في أي منطق حسابي فعلي (C1).
 */

export const CURRENCY_DECIMALS: Record<string, number> = {
  JOD: 3, // الدينار الأردني: 1 دينار = 1000 fils
  USD: 2,
  EUR: 2,
  SAR: 2,
};

/** يحوّل قيمة معروضة (مثال "45.750" أو 45.75) إلى عدد صحيح minor units */
export function toMinorUnits(displayAmount: number | string, currency: string): number {
  const decimals = CURRENCY_DECIMALS[currency] ?? 2;
  const [intPart, fracPart = ""] = String(displayAmount).split(".");
  const paddedFrac = (fracPart + "0".repeat(decimals)).slice(0, decimals);
  const sign = intPart.startsWith("-") ? -1 : 1;
  const cleanInt = intPart.replace("-", "") || "0";
  const minor = Number(cleanInt) * 10 ** decimals + Number(paddedFrac || "0");
  return sign * minor;
}

/** يحوّل عدد صحيح minor units إلى نص معروض مطابق لعدد خانات العملة */
export function formatMinorUnits(amountMinor: number, currency: string): string {
  const decimals = CURRENCY_DECIMALS[currency] ?? 2;
  const factor = 10 ** decimals;
  const sign = amountMinor < 0 ? "-" : "";
  const abs = Math.abs(amountMinor);
  const intPart = Math.floor(abs / factor);
  const fracPart = String(abs % factor).padStart(decimals, "0");
  return `${sign}${intPart}.${fracPart}`;
}
