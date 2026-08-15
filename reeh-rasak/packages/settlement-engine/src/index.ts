export * from "./types";
export { computeSettlement } from "./computeSettlement";

// ملاحظة: distributeShareEqually / calculateBalances / simplifyDebts
// غير مُصدَّرة عمدًا من الحزمة العامة (index) — يجب استدعاء computeSettlement
// فقط من خارج هذه الحزمة (راجع C1 وT-13). تبقى متاحة داخليًا للاختبارات.
