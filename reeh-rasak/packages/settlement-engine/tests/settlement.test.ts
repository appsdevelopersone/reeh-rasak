import { test } from "node:test";
import assert from "node:assert/strict";
import { distributeShareEqually } from "../src/calculateShares";
import { calculateBalances } from "../src/calculateBalances";
import { simplifyDebts } from "../src/simplifyDebts";
import { computeSettlement } from "../src/computeSettlement";
import type { SettlementInput } from "../src/types";

// ===== 4.6 / 8.1 اختبار ١ — القسمة غير المتساوية =====
test("distributeShareEqually: 10000 على 3 مستفيدين (A<B<C)", () => {
  const shares = distributeShareEqually(10000, ["C", "A", "B"]);
  assert.equal(shares.get("A"), 3334);
  assert.equal(shares.get("B"), 3333);
  assert.equal(shares.get("C"), 3333);
  const sum = Array.from(shares.values()).reduce((a, b) => a + b, 0);
  assert.equal(sum, 10000);
});

test("distributeShareEqually: قسمة متساوية تمامًا", () => {
  const shares = distributeShareEqually(9000, ["A", "B", "C"]);
  assert.equal(shares.get("A"), 3000);
  assert.equal(shares.get("B"), 3000);
  assert.equal(shares.get("C"), 3000);
});

test("distributeShareEqually: مستفيد واحد يأخذ كامل المبلغ", () => {
  const shares = distributeShareEqually(12345, ["A"]);
  assert.equal(shares.get("A"), 12345);
});

test("distributeShareEqually: عدد كبير من المستفيدين (101) لا يفقد fils", () => {
  const ids = Array.from({ length: 101 }, (_, i) => `M${String(i).padStart(3, "0")}`);
  const shares = distributeShareEqually(10037, ids);
  const sum = Array.from(shares.values()).reduce((a, b) => a + b, 0);
  assert.equal(sum, 10037);
});

test("distributeShareEqually: يرفض مبلغًا سالبًا أو غير صحيح", () => {
  assert.throws(() => distributeShareEqually(-5, ["A"]));
  assert.throws(() => distributeShareEqually(5.5, ["A"]));
});

test("distributeShareEqually: يرفض قائمة مستفيدين فارغة", () => {
  assert.throws(() => distributeShareEqually(1000, []));
});

// ===== 8.1 اختبار ٢ — دافع واحد عن الجميع =====
test("اختبار 2: دافع واحد عن الجميع (4 أشخاص)", () => {
  const input: SettlementInput = {
    members: [
      { id: "A", name: "أحمد" },
      { id: "B", name: "محمد" },
      { id: "C", name: "خالد" },
      { id: "D", name: "سامر" },
    ],
    expenses: [
      {
        id: "e1",
        amountMinor: 12000,
        payers: [{ memberId: "A", amountPaidMinor: 12000 }],
        beneficiaries: [{ memberId: "A" }, { memberId: "B" }, { memberId: "C" }, { memberId: "D" }],
      },
    ],
  };
  const balances = calculateBalances(input);
  const byId = Object.fromEntries(balances.map((b) => [b.memberId, b]));
  assert.deepEqual(byId.A, { memberId: "A", paid: 12000, share: 3000, balance: 9000 });
  assert.deepEqual(byId.B, { memberId: "B", paid: 0, share: 3000, balance: -3000 });
  assert.deepEqual(byId.C, { memberId: "C", paid: 0, share: 3000, balance: -3000 });
  assert.deepEqual(byId.D, { memberId: "D", paid: 0, share: 3000, balance: -3000 });

  const tx = simplifyDebts(balances);
  assert.equal(tx.length, 3);
  for (const t of tx) {
    assert.equal(t.to, "A");
    assert.equal(t.amountMinor, 3000);
  }
});

// ===== 8.1 اختبار ٣ — مصروفات مختلطة =====
test("اختبار 3: مصروفات للجميع + مصروف لأشخاص محددين", () => {
  const input: SettlementInput = {
    members: [
      { id: "A", name: "أحمد" },
      { id: "B", name: "محمد" },
      { id: "C", name: "خالد" },
    ],
    expenses: [
      {
        id: "e1",
        amountMinor: 9000,
        payers: [{ memberId: "A", amountPaidMinor: 9000 }],
        beneficiaries: [{ memberId: "A" }, { memberId: "B" }, { memberId: "C" }],
      },
      {
        id: "e2",
        amountMinor: 6000,
        payers: [{ memberId: "B", amountPaidMinor: 6000 }],
        beneficiaries: [{ memberId: "A" }, { memberId: "B" }],
      },
    ],
  };
  const balances = calculateBalances(input);
  const byId = Object.fromEntries(balances.map((b) => [b.memberId, b]));
  assert.deepEqual(byId.A, { memberId: "A", paid: 9000, share: 6000, balance: 3000 });
  assert.deepEqual(byId.B, { memberId: "B", paid: 6000, share: 6000, balance: 0 });
  assert.deepEqual(byId.C, { memberId: "C", paid: 0, share: 3000, balance: -3000 });

  const tx = simplifyDebts(balances);
  assert.deepEqual(tx, [{ from: "C", to: "A", amountMinor: 3000 }]);
});

// ===== 8.1 اختبار ٤ — دافع متعدد لنفس المصروف =====
test("اختبار 4: دافع متعدد لنفس المصروف", () => {
  const input: SettlementInput = {
    members: [
      { id: "A", name: "أحمد" },
      { id: "B", name: "محمد" },
      { id: "C", name: "خالد" },
    ],
    expenses: [
      {
        id: "e1",
        amountMinor: 18000,
        payers: [
          { memberId: "A", amountPaidMinor: 9000 },
          { memberId: "B", amountPaidMinor: 9000 },
        ],
        beneficiaries: [{ memberId: "A" }, { memberId: "B" }, { memberId: "C" }],
      },
    ],
  };
  const result = computeSettlement(input);
  const byId = Object.fromEntries(result.balances.map((b) => [b.memberId, b.balance]));
  assert.equal(byId.A, 3000);
  assert.equal(byId.B, 3000);
  assert.equal(byId.C, -6000);

  const targets = new Set(result.transactions.map((t) => t.from));
  assert.deepEqual(targets, new Set(["C"]));
  const totalToC = result.transactions.reduce((s, t) => s + t.amountMinor, 0);
  assert.equal(totalToC, 6000);
});

// ===== 8.1 اختبار ٥ — إعادة الحساب بعد حذف مصروف (soft delete = استبعاد من input) =====
test("اختبار 5: إعادة الحساب الكامل بعد استبعاد مصروف محذوف", () => {
  const members = [
    { id: "A", name: "أحمد" },
    { id: "B", name: "محمد" },
    { id: "C", name: "خالد" },
    { id: "D", name: "سامر" },
  ];
  const original: SettlementInput = {
    members,
    expenses: [
      {
        id: "e1",
        amountMinor: 12000,
        payers: [{ memberId: "A", amountPaidMinor: 12000 }],
        beneficiaries: [{ memberId: "A" }, { memberId: "B" }, { memberId: "C" }, { memberId: "D" }],
      },
      {
        id: "e2-added-by-D",
        amountMinor: 4000,
        payers: [{ memberId: "D", amountPaidMinor: 4000 }],
        beneficiaries: [{ memberId: "A" }, { memberId: "B" }, { memberId: "C" }, { memberId: "D" }],
      },
    ],
  };

  // بعد "حذف" الجزء الذي أضافه D (استبعاده من input بالكامل، كما يحدث فعليًا بعد soft delete)
  const afterDelete: SettlementInput = {
    members,
    expenses: original.expenses.filter((e) => e.id !== "e2-added-by-D"),
  };

  const result = computeSettlement(afterDelete);
  const byId = Object.fromEntries(result.balances.map((b) => [b.memberId, b.balance]));
  assert.equal(byId.A, 9000);
  assert.equal(byId.B, -3000);
  assert.equal(byId.C, -3000);
  assert.equal(byId.D, -3000);
});

// ===== 8.1 اختبار ٦ — التسوية المكتملة =====
test("اختبار 6: تسوية مكتملة (لا معاملات)", () => {
  const input: SettlementInput = {
    members: [
      { id: "A", name: "أحمد" },
      { id: "B", name: "محمد" },
    ],
    expenses: [
      {
        id: "e1",
        amountMinor: 4000,
        payers: [{ memberId: "A", amountPaidMinor: 2000 }, { memberId: "B", amountPaidMinor: 2000 }],
        beneficiaries: [{ memberId: "A" }, { memberId: "B" }],
      },
    ],
  };
  const result = computeSettlement(input);
  assert.deepEqual(result.balances.map((b) => b.balance), [0, 0]);
  assert.deepEqual(result.transactions, []);
  assert.equal(result.isSettled, true);
});

// ===== تحقق إضافي: مجموع الأرصدة يساوي صفرًا دائمًا (C1 assertion) =====
test("calculateBalances: يرمي خطأ إذا اختل التوازن (دافع/مستفيد خارج قائمة الأعضاء)", () => {
  const input: SettlementInput = {
    members: [{ id: "A", name: "أحمد" }],
    expenses: [
      {
        id: "e1",
        amountMinor: 1000,
        payers: [{ memberId: "GHOST", amountPaidMinor: 1000 }],
        beneficiaries: [{ memberId: "A" }],
      },
    ],
  };
  assert.throws(() => calculateBalances(input));
});

// ===== simplifyDebts: عدد المعاملات لا يتجاوز عدد الأعضاء - 1 =====
test("simplifyDebts: عدد المعاملات <= عدد الأعضاء - 1، وكل معاملة تُصفّر طرفًا واحدًا على الأقل", () => {
  const input: SettlementInput = {
    members: [
      { id: "A", name: "A" },
      { id: "B", name: "B" },
      { id: "C", name: "C" },
      { id: "D", name: "D" },
      { id: "E", name: "E" },
    ],
    expenses: [
      {
        id: "e1",
        amountMinor: 50000,
        payers: [{ memberId: "A", amountPaidMinor: 50000 }],
        beneficiaries: [
          { memberId: "A" },
          { memberId: "B" },
          { memberId: "C" },
          { memberId: "D" },
          { memberId: "E" },
        ],
      },
      {
        id: "e2",
        amountMinor: 10000,
        payers: [{ memberId: "C", amountPaidMinor: 10000 }],
        beneficiaries: [{ memberId: "B" }, { memberId: "C" }],
      },
    ],
  };
  const result = computeSettlement(input);
  assert.ok(result.transactions.length <= input.members.length - 1);

  // تحقق أن تطبيق كل المعاملات يُصفّر كل الأرصدة
  const runningBalance = Object.fromEntries(result.balances.map((b) => [b.memberId, b.balance]));
  for (const t of result.transactions) {
    runningBalance[t.from] += t.amountMinor;
    runningBalance[t.to] -= t.amountMinor;
  }
  for (const id of Object.keys(runningBalance)) {
    assert.equal(runningBalance[id], 0, `الرصيد المتبقي لـ ${id} يجب أن يكون صفرًا بعد تطبيق كل المعاملات`);
  }
});

// ===== مصروف بمستفيد واحد فقط (توثيقي، بلا تأثير مالي حقيقي حسب FR-10) =====
test("مصروف بدافع ومستفيد واحد فقط: يُحسب كرصيد صفري بينهما (لا يوزَّع فعليًا)", () => {
  const input: SettlementInput = {
    members: [{ id: "A", name: "A" }],
    expenses: [
      {
        id: "e1",
        amountMinor: 5000,
        payers: [{ memberId: "A", amountPaidMinor: 5000 }],
        beneficiaries: [{ memberId: "A" }],
      },
    ],
  };
  const result = computeSettlement(input);
  assert.equal(result.balances[0].balance, 0);
  assert.equal(result.isSettled, true);
});
