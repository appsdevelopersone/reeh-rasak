import type { MemberId } from "./types";

/**
 * يوزّع مبلغًا صحيحًا (fils/cents) بالتساوي على قائمة مستفيدين، مع توزيع الباقي
 * (remainder) على أول N أشخاص بترتيب ثابت (memberId تصاعديًا) بحيث يكون
 * مجموع الحصص = المبلغ الأصلي تمامًا. مطابق حرفيًا لـ SPECKIT قسم 4.2.
 *
 * @param amountMinor مبلغ صحيح موجب بوحدة أصغر جزء من العملة
 * @param beneficiaryIds معرّفات المستفيدين (يجب ألا تكون فارغة، بدون تكرار)
 * @returns خريطة memberId -> shareMinor، بحيث مجموع القيم = amountMinor بالضبط
 */
export function distributeShareEqually(
  amountMinor: number,
  beneficiaryIds: MemberId[]
): Map<MemberId, number> {
  if (!Number.isInteger(amountMinor) || amountMinor < 0) {
    throw new Error("amountMinor يجب أن يكون عددًا صحيحًا غير سالب");
  }
  const uniqueIds = Array.from(new Set(beneficiaryIds));
  if (uniqueIds.length === 0) {
    throw new Error("يجب وجود مستفيد واحد على الأقل");
  }

  const n = uniqueIds.length;
  const base = Math.floor(amountMinor / n);
  const remainder = amountMinor - base * n; // 0 <= remainder < n

  // ترتيب ثابت لضمان ثبات النتيجة عبر كل الاستدعاءات (C1)
  const sortedIds = [...uniqueIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const result = new Map<MemberId, number>();
  sortedIds.forEach((id, i) => {
    result.set(id, base + (i < remainder ? 1 : 0));
  });

  // تحقق إلزامي
  const sum = Array.from(result.values()).reduce((a, b) => a + b, 0);
  if (sum !== amountMinor) {
    throw new Error(
      `خطأ داخلي حرج في توزيع الحصص: sum(${sum}) !== amountMinor(${amountMinor})`
    );
  }

  return result;
}
