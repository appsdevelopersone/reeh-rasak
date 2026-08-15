// شِم مؤقت فقط لبيئة التطوير بدون اتصال إنترنت (لا يمكن تثبيت @types/node هنا).
// عند تشغيل المشروع فعليًا مع `npm install` نتوقع تثبيت @types/node تلقائيًا
// (هو تبعية ضمنية لـ typescript/node)، وعندها يمكن حذف هذا الملف بأمان.

declare module "node:test" {
  export function test(name: string, fn: () => void | Promise<void>): void;
}

declare module "node:assert/strict" {
  interface Assert {
    equal(actual: unknown, expected: unknown, message?: string): void;
    deepEqual(actual: unknown, expected: unknown, message?: string): void;
    ok(value: unknown, message?: string): void;
    throws(fn: () => unknown, message?: string): void;
  }
  const assert: Assert;
  export default assert;
}
