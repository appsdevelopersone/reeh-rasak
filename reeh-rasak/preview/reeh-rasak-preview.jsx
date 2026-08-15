import React, { useState, useMemo, useRef, useEffect } from "react";
import * as Tone from "tone";
import { Plus, Users, Receipt, Wallet, X, Check, Moon, Sun, Share2, Clock, UserCheck, Copy, Info, GripVertical, ListChecks, Globe, UserMinus, LayoutList, PartyPopper, Eye, EyeOff, Coffee, MoreVertical, Lock, Unlock, ChevronRight, ChevronLeft, ChevronDown, BookOpen, HelpCircle, Settings as SettingsIcon, DollarSign, Palette, Trash2, Pencil } from "lucide-react";

/* محرك التسوية — نفس خوارزمية packages/settlement-engine */
function distributeShareEqually(amountMinor, beneficiaryIds) {
  const ids = Array.from(new Set(beneficiaryIds));
  if (ids.length === 0) return new Map();
  const n = ids.length;
  const base = Math.floor(amountMinor / n);
  const remainder = amountMinor - base * n;
  const sorted = [...ids].sort();
  const result = new Map();
  sorted.forEach((id, i) => result.set(id, base + (i < remainder ? 1 : 0)));
  return result;
}
/**
 * calculateBalances — مطابقة لمنطق packages/settlement-engine، مع تعديل مهم:
 * مصروف beneficiaryMode='all' يُحسب دائمًا على قائمة الأعضاء الحاليين
 * (current members، المُمرَّرة كوسيط)، وليس على قائمة مجمَّدة وقت الإنشاء.
 * مصروف beneficiaryMode='specific' يبقى مجمَّدًا على e.beneficiaries كما هو.
 * (قرار مستخدم صريح بتاريخ 2026-08-10 — راجع PROGRESS.md وdocs/SPECKIT.md FR-15)
 */
function calculateBalances(members, expenses) {
  const paid = new Map(members.map((m) => [m.id, 0]));
  const share = new Map(members.map((m) => [m.id, 0]));
  const currentMemberIds = members.map((m) => m.id);
  for (const e of expenses) {
    for (const p of e.payers) paid.set(p.memberId, (paid.get(p.memberId) || 0) + p.amountPaidMinor);
    const benIds = e.beneficiaryMode === "all" ? currentMemberIds : e.beneficiaries.map((b) => b.memberId);
    if (benIds.length === 0) continue;
    const shares = distributeShareEqually(e.amountMinor, benIds);
    for (const [id, s] of shares) share.set(id, (share.get(id) || 0) + s);
  }
  return members.map((m) => {
    const p = paid.get(m.id) || 0;
    const s = share.get(m.id) || 0;
    return { memberId: m.id, paid: p, share: s, balance: p - s };
  });
}
function simplifyDebts(balances) {
  const byAmountDescIdAsc = (a, b) => b.amount - a.amount || (a.id < b.id ? -1 : 1);
  const creditors = balances.filter((b) => b.balance > 0).map((b) => ({ id: b.memberId, amount: b.balance })).sort(byAmountDescIdAsc);
  const debtors = balances.filter((b) => b.balance < 0).map((b) => ({ id: b.memberId, amount: -b.balance })).sort(byAmountDescIdAsc);
  const tx = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i], c = creditors[j];
    const amt = Math.min(d.amount, c.amount);
    if (amt > 0) tx.push({ from: d.id, to: c.id, amountMinor: amt });
    d.amount -= amt; c.amount -= amt;
    if (d.amount === 0) i++;
    if (c.amount === 0) j++;
  }
  return tx;
}
function computeSettlement(members, expenses) {
  const balances = calculateBalances(members, expenses);
  const transactions = simplifyDebts(balances);
  const totalExpensesMinor = expenses.reduce((s, e) => s + e.amountMinor, 0);
  return { totalExpensesMinor, balances, transactions, isSettled: transactions.length === 0 };
}

/**
 * حساب جدول الجمعية (ROSCA / Rotating Savings Circle) — مُعاد تصميمه بالكامل
 * بناءً على تصحيح مستخدم صريح: **مدة الجمعية ليست رقمًا مستقلًا يُدخَل يدويًا
 * عند الإنشاء** (كان هذا خطأ تصميميًا حقيقيًا — كان يُنتج مثلًا 24 شهرًا لجمعية
 * فيها 3 مشاركين فقط، فتظهر 21 دورة "غير محدَّد" لا معنى لها).
 *
 * القاعدة الصحيحة: كل مشارك = دور واحد بالضبط (شهر واحد يقبض فيه)، بصرف النظر
 * عن حجم سهمه (السهم يحدد فقط قسطه الشهري، لا عدد أدواره). لذلك:
 *   - المدة بالأشهر = عدد المشاركين تلقائيًا، دائمًا، دون أي إدخال يدوي منفصل.
 *   - ترتيب الاستلام = ترتيب المشاركين الفعلي بالقائمة (نفس القائمة القابلة
 *     لإعادة الترتيب بالسحب في تبويب المشاركين) — لا حقل "شهر الاستلام" منفصل
 *     بعد الآن؛ سحب دائرة مشارك لمكان جديد يُغيّر دوره في الجمعية مباشرة.
 * الوعاء الشهري يبقى كما كان: قيمة السهم × إجمالي الأسهم (يدفعه الجميع كل شهر
 * بلا استثناء، حتى من استلم دوره مسبقًا).
 */
function computeJamiyaSchedule(jamiya, members, memberSettings) {
  const getUnits = (id) => memberSettings[id]?.shareUnits ?? 1;
  const totalShareUnits = members.reduce((s, m) => s + getUnits(m.id), 0);
  const monthlyPotMinor = Math.round(jamiya.shareValueMinor * totalShareUnits);
  const durationMonths = members.length;
  const schedule = [];
  for (let i = 1; i <= durationMonths; i++) {
    const absoluteMonth = jamiya.startMonth + (i - 1);
    const year = jamiya.startYear + Math.floor((absoluteMonth - 1) / 12);
    const month = ((absoluteMonth - 1) % 12) + 1;
    const recipient = members[i - 1]; // الترتيب الحالي بالقائمة بالضبط
    schedule.push({ monthIndex: i, year, month, recipientId: recipient?.id ?? null, amountMinor: monthlyPotMinor });
  }
  return { totalShareUnits, monthlyPotMinor, durationMonths, schedule, getUnits };
}

const MONTH_NAMES_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const MONTH_NAMES_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// طلب مستخدم صريح: تحديد سنة البداية بشريط سنوات أفقي تفاعلي (راجع
// YearReelPicker) بدل الكتابة اليدوية أو قائمة اختيار عادية.
const CURRENT_YEAR_FOR_JAMIYA = new Date().getFullYear();

const toMinor = (val) => Math.round(parseFloat(val || "0") * 1000);
// طلب مستخدم صريح: إخفاء ".000" لما يكون المبلغ رقمًا صحيحًا (250.000 ← 250)
// — عرض فقط، لا يمسّ التخزين أو الحساب الداخلي بأي شكل (يبقى integer minor
// units كما هو، لا مجال لخطأ تقريب). المبالغ التي فيها كسور فعلية (مثال
// 45.750) تبقى تُعرض كاملة كما هي دون أي فقدان دقة.
const fmt = (minor) => {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const int = Math.floor(abs / 1000);
  const fracValue = abs % 1000;
  if (fracValue === 0) return `${sign}${int}`;
  const frac = String(fracValue).padStart(3, "0");
  return `${sign}${int}.${frac}`;
};
const timeAgo = (ts, lang) => {
  const diffMin = Math.round((Date.now() - ts) / 60000);
  if (lang === "en") {
    if (diffMin < 1) return "now";
    if (diffMin < 60) return `${diffMin}m ago`;
    return `${Math.round(diffMin / 60)}h ago`;
  }
  if (diffMin < 1) return "الآن";
  if (diffMin < 60) return `قبل ${diffMin} دقيقة`;
  return `قبل ${Math.round(diffMin / 60)} ساعة`;
};
const formatDate = (ts, lang) =>
  new Date(ts).toLocaleDateString(lang === "en" ? "en-GB" : "ar-JO", { year: "numeric", month: "short", day: "numeric" });

// ألوان صريحة ومتنوعة الطيف لتمييز المشاركين عن بعض بوضوح (طلب مستخدم:
// الألوان القديمة كانت كلها درجات من نفس الأخضر الجادي وصعب تمييزها).
// تُستبعد عمدًا درجات الأخضر النقي والبرتقالي لأنها محجوزة لدلالة "له/عليه".
const AVATAR_BG = [
  "#2563EB", // أزرق
  "#7C3AED", // بنفسجي
  "#DB2777", // وردي
  "#0891B2", // سماوي
  "#4F46E5", // نيلي
  "#B45309", // كهرماني غامق
  "#0D9488", // تركواز
  "#BE185D", // فوشيا غامق
  "#6D28D9", // بنفسجي غامق
  "#1D4ED8", // أزرق غامق
];
// ملاحظة: تم استبدال التلوين المعتمد على hash للـ id (كان يُنتج تكرارًا
// ملحوظًا لبعض المعرّفات القصيرة مثل m1/m2/m3) بتلوين معتمد على الترتيب
// (index) داخل القائمة — أضمن بصريًا لتوزيع متنوّع دائمًا. أُبقي المصفوفة
// نفسها؛ فقط طريقة الاختيار تغيّرت (راجع نقاط الاستخدام: AVATAR_BG[idx % AVATAR_BG.length]).

/* ============================================================
   بيانات تجريبية — رحلتان مستقلتان لإظهار التنقل بينهما
   ============================================================ */
const initialCases = [
  {
    id: "c1", name: "رحلة العقبة", type: "رحلة", typeEn: "Trip", caseType: "trip", status: "active",
    createdAt: Date.now() - 1000 * 60 * 60 * 24 * 6,
    lastAccessedAt: Date.now() - 1000 * 60 * 30,
    members: [
      { id: "m1", name: "أحمد", nameEn: "Ahmad" },
      { id: "m2", name: "محمد", nameEn: "Mohammad" },
      { id: "m3", name: "خالد", nameEn: "Khaled" },
    ],
    pending: [{ id: "p1", name: "سامر", nameEn: "Samer" }, { id: "p2", name: "ياسمين", nameEn: "Yasmin" }],
    expenses: [
      { id: "e1", title: "بنزين وانطلاق", amountMinor: 12000, beneficiaryMode: "all", payers: [{ memberId: "m1", amountPaidMinor: 12000 }], beneficiaries: [] },
      { id: "e2", title: "غداء", amountMinor: 9000, beneficiaryMode: "all", payers: [{ memberId: "m2", amountPaidMinor: 9000 }], beneficiaries: [] },
    ],
    contributions: [],
    goalAmountMinor: null,
    activity: [
      { id: "a1", text: "أحمد أنشأ الرحلة", textEn: "Ahmad created the trip", ts: Date.now() - 1000 * 60 * 60 * 24 * 6 },
      { id: "a2", text: "أحمد وافق على انضمام محمد", textEn: "Ahmad approved Mohammad's join request", ts: Date.now() - 1000 * 60 * 60 * 24 * 5 },
    ],
    shoppingList: [
      { id: "s1", text: "فحم للشواء", textEn: "Charcoal for the BBQ", done: false },
      { id: "s2", text: "خيام", textEn: "Tents", done: true },
      { id: "s3", text: "ثلج", textEn: "Ice", done: false },
    ],
    jamiya: null,
    jamiyaMemberSettings: {},
  },
  {
    id: "c2", name: "رحلة البتراء", type: "رحلة", typeEn: "Trip", caseType: "trip", status: "closed",
    createdAt: Date.now() - 1000 * 60 * 60 * 24 * 45,
    lastAccessedAt: Date.now() - 1000 * 60 * 60 * 24 * 20,
    members: [
      { id: "m1", name: "أحمد", nameEn: "Ahmad" },
      { id: "m4", name: "ليان", nameEn: "Layan" },
    ],
    pending: [],
    expenses: [
      { id: "e3", title: "تذاكر الدخول", amountMinor: 50000, beneficiaryMode: "all", payers: [{ memberId: "m4", amountPaidMinor: 50000 }], beneficiaries: [] },
    ],
    contributions: [],
    goalAmountMinor: null,
    activity: [{ id: "a3", text: "ليان أنشأت الرحلة", textEn: "Layan created the trip", ts: Date.now() - 1000 * 60 * 60 * 24 * 45 }],
    shoppingList: [{ id: "s4", text: "أحذية مشي", textEn: "Walking shoes", done: true }],
    jamiya: null,
    jamiyaMemberSettings: {},
  },
  {
    id: "c3", name: "تبرع لعائلة أبو سالم", type: "تبرع جماعي", typeEn: "Group Donation", caseType: "donation", status: "active",
    createdAt: Date.now() - 1000 * 60 * 60 * 24 * 2,
    lastAccessedAt: Date.now() - 1000 * 60 * 60 * 2,
    members: [
      { id: "m1", name: "أحمد", nameEn: "Ahmad" },
      { id: "m2", name: "محمد", nameEn: "Mohammad" },
      { id: "m4", name: "ليان", nameEn: "Layan" },
    ],
    pending: [],
    expenses: [],
    contributions: [
      { id: "k1", memberId: "m1", amountMinor: 40000, note: "", isAnonymous: false },
      { id: "k2", memberId: "m2", amountMinor: 35000, note: "", isAnonymous: true },
      { id: "k3", memberId: "m4", amountMinor: 20000, note: "", isAnonymous: false },
    ],
    goalAmountMinor: 100000,
    activity: [{ id: "a4", text: "أحمد أنشأ تبرع جماعي \"تبرع لعائلة أبو سالم\"", textEn: "Ahmad created the group donation \"Donation for the Abu Salem family\"", ts: Date.now() - 1000 * 60 * 60 * 24 * 2 }],
    shoppingList: [],
    jamiya: null,
    jamiyaMemberSettings: {},
  },
  {
    id: "c4", name: "جمعية العائلة", type: "الجمعية", typeEn: "Jam'iya", caseType: "jamiya", status: "active",
    createdAt: Date.now() - 1000 * 60 * 60 * 24 * 10,
    lastAccessedAt: Date.now() - 1000 * 60 * 60 * 24 * 5,
    members: [
      { id: "m1", name: "أحمد", nameEn: "Ahmad" },
      { id: "m2", name: "محمد", nameEn: "Mohammad" },
      { id: "m5", name: "سامية", nameEn: "Samia" },
    ],
    pending: [],
    expenses: [],
    contributions: [],
    goalAmountMinor: null,
    activity: [{ id: "a5", text: "أحمد أنشأ الجمعية \"جمعية العائلة\"", textEn: "Ahmad created the Jam'iya \"Family Savings Circle\"", ts: Date.now() - 1000 * 60 * 60 * 24 * 10 }],
    shoppingList: [],
    // المدة تُشتق تلقائيًا من عدد المشاركين (3 هنا)، وترتيب القبض = ترتيب
    // المشاركين بالقائمة نفسها: أحمد أولًا، محمد ثانيًا، سامية أخيرًا.
    jamiya: { shareValueMinor: 50000, paymentDay: 1, startMonth: 4, startYear: new Date().getFullYear() },
    jamiyaMemberSettings: {
      m1: { shareUnits: 1 },
      m2: { shareUnits: 1 },
      m5: { shareUnits: 1 },
    },
  },
];

// رمز مشاركة تجريبي ثابت لهذه المعاينة — بالتطبيق الحقيقي كل حالة لها رمز خاص بها (cases.share_code)
const SHARE_CODE = "A7K9P2";

// طلب مستخدم صريح: "لا تحضرني بـ6 أو 7 عملات" — العملة صارت حقلًا نصيًا حرًا
// بالإعدادات (يقبل أي رمز عملة بالعالم)، وهذي القائمة مجرد اختصارات سريعة
// شائعة تظهر كأزرار تحت الحقل، وليست قيدًا على الخيارات المتاحة.
// اختصارات عملات شائعة — الرمز (code) يبقى محايدًا لغويًا دائمًا (يُخزَّن
// ويُعرَض بجانب المبالغ بكل مكان)، لكن التسمية المعروضة على الزر نفسه تتبدّل
// عربي/إنجليزي حسب لغة التطبيق الحالية (طلب مستخدم صريح).
const QUICK_CURRENCIES = [
  { code: "JOD", ar: "دينار أردني", en: "Jordanian Dinar" },
  { code: "USD", ar: "دولار أمريكي", en: "US Dollar" },
  { code: "EUR", ar: "يورو", en: "Euro" },
  { code: "GBP", ar: "جنيه إسترليني", en: "British Pound" },
  { code: "SAR", ar: "ريال سعودي", en: "Saudi Riyal" },
  { code: "AED", ar: "درهم إماراتي", en: "UAE Dirham" },
  { code: "EGP", ar: "جنيه مصري", en: "Egyptian Pound" },
  { code: "KWD", ar: "دينار كويتي", en: "Kuwaiti Dinar" },
  { code: "QAR", ar: "ريال قطري", en: "Qatari Riyal" },
  { code: "BHD", ar: "دينار بحريني", en: "Bahraini Dinar" },
  { code: "OMR", ar: "ريال عماني", en: "Omani Rial" },
  { code: "TRY", ar: "ليرة تركية", en: "Turkish Lira" },
  { code: "CAD", ar: "دولار كندي", en: "Canadian Dollar" },
  { code: "AUD", ar: "دولار أسترالي", en: "Australian Dollar" },
  { code: "JPY", ar: "ين ياباني", en: "Japanese Yen" },
  { code: "CNY", ar: "يوان صيني", en: "Chinese Yuan" },
  { code: "INR", ar: "روبية هندية", en: "Indian Rupee" },
  { code: "CHF", ar: "فرنك سويسري", en: "Swiss Franc" },
];

// نُسق ألوان لطيفة يختار منها المستخدم من الإعدادات (طلب مستخدم صريح: "ألوان كيوت ولطيفة")
const COLOR_THEMES = [
  { id: "teal", ar: "الجادي الافتراضي", en: "Default Teal", brand: "#1F6F5C", gold: "#C9971F" },
  { id: "ocean", ar: "أزرق المحيط", en: "Ocean Blue", brand: "#2563EB", gold: "#F59E0B" },
  { id: "berry", ar: "توتي هادئ", en: "Soft Berry", brand: "#BE185D", gold: "#D97706" },
  { id: "lavender", ar: "بنفسجي ناعم", en: "Soft Lavender", brand: "#7C3AED", gold: "#D4A017" },
  { id: "mint", ar: "نعناعي منعش", en: "Fresh Mint", brand: "#0D9488", gold: "#CA8A04" },
  { id: "sunset", ar: "غروب دافئ", en: "Warm Sunset", brand: "#EA580C", gold: "#B45309" },
];

// دليل استخدام التطبيق — محتوى ثابت بالعربي والإنجليزي، يظهر في شاشة "مساعدة"
function getHelpSections(lang) {
  if (lang === "ar") {
    return [
      { emoji: "🧭", title: "الفكرة العامة", body: "ريّح راسك يساعدك تدير أي مبلغ مشترك مع مجموعة، من تقسيم مصروفات رحلة، لجمع تبرع أو هدية جماعية، لتنظيم جمعية ادخار شهرية، بدون ما تحسب بيدك. تسجّل الحركات، والتطبيق يحسب كل شيء تلقائيًا وفورًا." },
      { emoji: "🗂️", title: "أنواع الحالات المتاحة", body: "«تقسيم مصروفات»: رحلة جماعية، حساب كافيه، حساب مطعم، قطة، أو كشتة، كلها نفس الفكرة (من دفع كم، ومين عليه كم) بتسمية تناسب المناسبة. «جمع مبلغ نحو هدف»: تبرع جماعي أو هدية جماعية، لا تسوية ديون هنا، فقط تتبّع من ساهم بكم. «ادخار دوري»: الجمعية، نظام شهري يقبض فيه شخص مختلف كل شهر." },
      { emoji: "➕", title: "إنشاء حالة جديدة", body: "من شاشة «حالاتي»، اضغط «حالة جديدة»، اختر النوع من الأقسام الثلاثة، واكتب الاسم. لأنواع التبرع/الهدية يمكنك تحديد مبلغ مستهدف اختياري. للجمعية، تحدد قيمة السهم ويوم السداد وشهر/سنة البداية فقط، الباقي يُحسب تلقائيًا لاحقًا." },
      { emoji: "🔗", title: "رمز المشاركة", body: "كل حالة لها رمز مكوَّن من 6 خانات يظهر أعلى لوحتها. اضغط عليه لنسخه تلقائيًا للحافظة (تظهر علامة ✓ للتأكيد)، وأرسله لمن تريد دعوته." },
      { emoji: "📥", title: "طلبات الانضمام", body: "من يدخل رمز المشاركة يظهر كطلب معلَّق بتبويب «طلبات الانضمام»، مع عدّاد أحمر صغير فوق الأيقونة يوضّح عدد الطلبات بانتظار ردك. تقدر توافق ✓ أو ترفض ✕ كل طلب على حدة." },
      { emoji: "🎨", title: "ألوان المشاركين", body: "كل مشارك يأخذ لونًا مميزًا تلقائيًا حسب ترتيبه في القائمة (أزرق، بنفسجي، وردي، سماوي...) لتمييزهم بسهولة، بعيدًا عن الأخضر والبرتقالي المحجوزَين لدلالة الأرصدة." },
      { emoji: "✋", title: "إعادة ترتيب المشاركين", body: "اضغط مطوّلًا (لحظة واحدة تقريبًا) على أي دائرة مشارك حتى يظهر إطار متقطّع حولها وحول جارتيها، ثم اسحبها لمكانها الجديد. الضغطة السريعة العادية (بدون سحب) تفتح قائمة تعديل/إزالة بدلًا من ذلك." },
      { emoji: "✏️", title: "تعديل اسم مشارك", body: "اضغط على دائرة أي مشارك (نقرة سريعة) ثم اختر «تعديل الاسم»، تقدر تصحّح اسمك أو اسم أي مشارك آخر بأي وقت. يرفض التطبيق الاسم لو كان مطابقًا لعضو آخر أو طلب انضمام معلَّق، لتفادي الالتباس بين شخصين." },
      { emoji: "🚫", title: "إزالة مشارك", body: "من نفس قائمة تعديل الاسم، اختر «إزالة» ثم أكّد. مصروفاته وحصصه التاريخية تبقى في السجل كما هي؛ فقط لا يشارك في أي عمليات جديدة بعد إزالته." },
      { emoji: "💳", title: "إضافة مصروف", body: "اضغط «إضافة مصروف» (لحالات الرحلة فقط)، اكتب العنوان والمبلغ. تقدر تضيف أكثر من دافع لنفس المصروف (كل واحد يدفع جزءًا)، حتى لو أحدهم لم يفتح التطبيق، فقط اختره كدافع، وسيظهر المصروف باسمه للجميع." },
      { emoji: "🎯", title: "الجميع أو أشخاص محددون", body: "لكل مصروف تختار: «الجميع» يعني يتقاسمه كل الأعضاء المعتمَدين الحاليين (حتى من ينضم لاحقًا، راجع القاعدة التالية)، أو «أشخاص محددون» يعني تختار يدويًا مين بالضبط يتقاسمه، ويبقى هذا الاختيار ثابتًا للأبد بصرف النظر عمّن ينضم بعده." },
      { emoji: "🔁", title: "قاعدة مهمة: الانضمام المتأخر", body: "أي عضو ينضم لاحقًا يشارك تلقائيًا في كل مصروف كان مُحدَّدًا لـ«الجميع»، حتى لو كان ذلك المصروف قديمًا وأُضيف قبل انضمامه فعليًا. هذا قرار متعمَّد: «الجميع» تعني دائمًا كل من هو عضو الآن، لا من كان عضوًا وقت الإنشاء." },
      { emoji: "⚖️", title: "معنى «حصته»", body: "«حصته» هي المبلغ الذي يفترض أن يدفعه كل شخص من إجمالي المصروفات المشترك فيها، بغض النظر عمّا دفعه فعليًا. الفرق بين ما دفعه وحصته هو رصيده: دفع أكثر = له مبلغ، دفع أقل = عليه مبلغ." },
      { emoji: "🟢", title: "الدائرة الملوّنة (البالانس)", body: "حلقة بصرية بجانب اسم كل شخص تعبّر عن حجم رصيده نسبةً لأكبر رصيد بالحالة، أخضر ممتلئ يعني «له» مبلغ كبير، برتقالي ممتلئ يعني «عليه» مبلغ كبير. اللون دائمًا مرفق برقم ونص صريح («له»/«عليه»)، فلا يعتمد الفهم على اللون وحده." },
      { emoji: "🤝", title: "خطة الدفع", body: "يحسب التطبيق أقل عدد ممكن من عمليات التحويل لتصفير كل الأرصدة دفعة واحدة، بخطوات بسيطة: «فلان يدفع كذا إلى فلان». لما تظهر كل الأرصدة صفرًا تكون التسوية مكتملة، وتظهر رسالة تأكيد خضراء." },
      { emoji: "🛒", title: "قائمة التسوق", body: "قائمة مرجعية (لحالات الرحلة والهدية الجماعية) منفصلة تمامًا عن المصروفات الفعلية، لتدوين ما يجب شراؤه. أي مصروف تُسجّله يُعلَّم تلقائيًا كمُنجَز بهذه القائمة إن وُجد عنصر بنفس الاسم، أو يُضاف تلقائيًا إن لم يكن موجودًا. بعدها أي مشارك يضيف/يحذف عناصر يدويًا بحرّية." },
      { emoji: "🎁", title: "التبرع والهدية الجماعية", body: "بدل المصروفات، تسجّل «مساهمات» (اسم المساهم + المبلغ + ملاحظة اختيارية). يمكن تحديد مبلغ مستهدف اختياري وقت الإنشاء، ويظهر شريط تقدّم نحوه. عند اكتمال الهدف: تأثير احتفالي (قصاصات ملوّنة) وبطاقة تأكيد خضراء، ولو تجاوز المبلغ الهدف يُحسب مقدار الزيادة بدقة ويُذكر اسم صاحبها." },
      { emoji: "🕵️", title: "المساهمات المجهولة", body: "عند إضافة مساهمة، فعّل «إخفاء اسمي عن باقي المشاركين». يظهر اسمك كـ«مجهول» مرقّمًا (مجهول١، مجهول٢...)، نفس الشخص المجهول يحتفظ بنفس رقمه دائمًا. صاحب الحالة فقط يقدر يفعّل مفتاح «أنت صاحب الحالة؟» لكشف الأسماء الحقيقية عند الحاجة." },
      { emoji: "🔄", title: "الجمعية: الفكرة", body: "نظام ادخار دوري: كل مشارك يدفع «سهمًا» شهريًا بقيمة ثابتة يحددها المنشئ، ويقبض شخص مختلف كل شهر إجمالي ما جُمع (الوعاء الشهري = قيمة السهم × عدد كل الأسهم). الجميع يستمر بالدفع طوال مدة الجمعية، حتى من استلم دوره مسبقًا." },
      { emoji: "🔢", title: "الجمعية: المدة والدور تلقائيان", body: "لا تحتاج تكتب عدد الأشهر يدويًا، المدة = عدد المشاركين تلقائيًا (بافتراض سهم واحد لكل شخص)، ودور كل شخص = ترتيبه الفعلي بقائمة المشاركين (أول واحد بالقائمة يقبض الشهر الأول، وهكذا). لتغيير دور شخص، فقط اسحب دائرته لمكان جديد في تبويب «الحالة»، نفس ميزة إعادة الترتيب المستخدمة بكل مكان بالتطبيق." },
      { emoji: "½", title: "الجمعية: الأسهم الجزئية", body: "من تبويب «الحالة» بلوحة الجمعية، لكل مشارك تحدد عدد أسهمه: سهم كامل، ¾، نص، ربع، أو أي رقم آخر. السهم يحدد فقط قسطه الشهري (قيمة السهم × عدد أسهمه)، لا يغيّر عدد أدواره؛ كل شخص له دور واحد بالضبط بصرف النظر عن حجم سهمه." },
      { emoji: "✅", title: "الجمعية: تأكيد الدفعات بخطوتين", body: "كل شهر بجدول الجمعية قابل للتوسيع ليعرض حالة دفع كل مشارك لذلك الشهر تحديدًا. أي مشارك يقدر يعلّم نفسه «أنا دفعت» فتصير حالته «بانتظار تأكيد المنشئ»، ثم منشئ الجمعية فقط (بتفعيل مفتاح «أنت المنشئ؟») يقدر يؤكدها نهائيًا بعلامة ✓ خضراء. هذا يمنع أي شخص من ادّعاء دفع لم يحصل فعليًا." },
      { emoji: "🛠️", title: "الجمعية: تعديل التفاصيل لاحقًا", body: "من زر «تعديل» بأعلى بطاقة بيانات الجمعية، يقدر المنشئ تغيير قيمة السهم، يوم السداد، أو شهر/سنة البداية بأي وقت، مفيد لو تغيّرت الظروف بعد بدء الجمعية." },
      { emoji: "📤", title: "مشاركة النصوص خارج التطبيق", body: "من زر المشاركة بأعلى لوحة الحالة، يولّد التطبيق نصًا جاهزًا للنسخ يناسب نوع الحالة (كشف مشتريات، خطة دفع، قائمة مساهمين، جدول جمعية...) لإرساله بأي وسيلة تواصل تفضّلها." },
      { emoji: "🔒", title: "إغلاق الحالة وإعادة فتحها", body: "من قائمة (⋮) أعلى الشاشة، تقدر تغلق الحالة بعد انتهائها (يمنع إضافة مصروفات/مساهمات/مدفوعات جديدة، ويظهر وسم «مغلقة»)، وتعيد فتحها بنفس الطريقة بأي وقت." },
      { emoji: "🗑️", title: "حذف حالة نهائيًا", body: "من نفس قائمة (⋮)، آخر خيار بلون أحمر. يطلب تأكيدًا صريحًا قبل التنفيذ لأن الحذف نهائي ولا يمكن التراجع عنه، تُحذف كل البيانات المرتبطة بالحالة بالكامل." },
      { emoji: "💱", title: "الإعدادات: العملة", body: "من قائمة (⋮) اختر الإعدادات، ثم اختر من 6 عملات شائعة (دينار، دولار، يورو، ريال، درهم، جنيه مصري). التغيير يُطبَّق فورًا على كل مبلغ بالتطبيق." },
      { emoji: "🎨", title: "الإعدادات: ألوان التطبيق", body: "من نفس شاشة الإعدادات، اختر من 6 نُسق ألوان لطيفة لتخصيص مظهر التطبيق (اللون الأساسي ولون التمييز) حسب ذوقك." },
      { emoji: "🌗", title: "اللغة والوضع الداكن", body: "زرّا اللغة (AR/EN) والوضع الداكن/الفاتح موجودان أعلى كل شاشة، ويطبَّقان فورًا على كامل التطبيق بما فيها اتجاه الصفحة (يمين-لشمال بالعربي، شمال-ليمين بالإنجليزي)." },
      { emoji: "☕", title: "عن التطبيق ودعمه", body: "من تذييل الشاشة الرئيسية، اضغط «جميع الحقوق محفوظة لشركة Orjowan.com» لعرض اسم صاحب التطبيق وطريقة التواصل معه أو دعمه." },
    ];
  }
  return [
    { emoji: "🧭", title: "The big picture", body: "Reeh Rasak helps you manage any shared amount with a group, splitting trip expenses, collecting a donation or group gift, or running a monthly savings circle, without doing the math yourself. Log activity, and the app calculates everything instantly." },
    { emoji: "🗂️", title: "Available case types", body: "'Split expenses': Group Trip, Cafe Bill, Restaurant Bill, Qatta, or Kashta, all the same core idea (who paid how much, who owes how much) with a label matching the occasion. 'Collect toward a goal': Group Donation or Group Gift, no debt settlement, just tracking who contributed how much. 'Recurring savings': Jam'iya, a monthly system where a different person collects each month." },
    { emoji: "➕", title: "Creating a new case", body: "From 'My Cases', tap 'New case', pick a type from the three sections, and enter a name. For donation/gift types you can set an optional goal amount. For a Jam'iya, you only set the share value, payment day, and start month/year, everything else is calculated automatically later." },
    { emoji: "🔗", title: "Share code", body: "Every case has a 6-character code shown at the top of its dashboard. Tap it to copy instantly (a ✓ confirms it), and send it to whoever you want to invite." },
    { emoji: "📥", title: "Join requests", body: "Anyone who enters the share code appears as a pending request under 'Join Requests', with a small red counter above the tab icon showing how many are waiting. Approve ✓ or reject ✕ each one individually." },
    { emoji: "🎨", title: "Participant colors", body: "Every participant automatically gets a distinct color based on their position in the list (blue, purple, pink, cyan...) for easy recognition, kept separate from green/orange, which are reserved for balance meaning." },
    { emoji: "✋", title: "Reordering participants", body: "Press and hold (about a second) any participant's circle until a dashed outline appears around it and its neighbors, then drag it to its new spot. A quick tap instead opens an edit/remove menu." },
    { emoji: "✏️", title: "Editing a participant's name", body: "Tap any participant's circle (a quick tap), then choose 'Edit name', you can correct your own name or anyone else's, anytime. The app blocks a name that matches another member or a pending request, to avoid mixing people up." },
    { emoji: "🚫", title: "Removing a participant", body: "From the same edit menu, choose 'Remove' then confirm. Their historical expenses and shares stay in the record as-is; they simply won't be part of any new activity going forward." },
    { emoji: "💳", title: "Adding an expense", body: "Tap 'Add Expense' (trip-type cases only), enter a title and amount. You can add more than one payer for the same expense (each covering part of it), even if one of them never opened the app, just pick them as a payer, and it shows under their name for everyone." },
    { emoji: "🎯", title: "Everyone vs specific people", body: "For each expense you choose: 'Everyone' means it's split among all currently approved members (including anyone who joins later, see the next rule), or 'Specific people' means you manually pick exactly who's involved, and that choice stays fixed forever regardless of who joins afterward." },
    { emoji: "🔁", title: "Important rule: late joiners", body: "Anyone who joins later automatically shares in every expense marked 'Everyone', even if that expense is old and was added before they actually joined. This is intentional: 'Everyone' always means everyone who's a member right now, not who was a member at creation time." },
    { emoji: "⚖️", title: "What 'share' means", body: "'Share' is the amount each person is expected to pay from the shared expenses, regardless of what they actually paid. The difference between what they paid and their share is their balance: paid more = they're owed, paid less = they owe." },
    { emoji: "🟢", title: "The colored ring (balance gauge)", body: "A visual ring next to each person's name showing the size of their balance relative to the largest balance in the case, a full green ring means they're owed a lot, full orange means they owe a lot. The color is always paired with a number and explicit text ('is owed'/'owes'), so understanding never depends on color alone." },
    { emoji: "🤝", title: "The payment plan", body: "The app computes the fewest possible transfers to zero out every balance at once, shown as simple steps: 'X pays Y to Z'. Once every balance shows zero, the settlement is complete, with a green confirmation message." },
    { emoji: "🛒", title: "Shopping list", body: "A reference checklist (for trip and group gift cases), fully separate from actual expenses, for noting what needs to be bought. Any expense you log is automatically checked off here if a matching item exists, or added automatically if not. After that, any participant can freely add/remove items manually." },
    { emoji: "🎁", title: "Donations & group gifts", body: "Instead of expenses, you log 'contributions' (contributor name + amount + optional note). You can set an optional goal amount at creation, with a progress bar toward it. When the goal is reached: a celebratory confetti effect and a green confirmation card appear, and if the amount exceeds the goal, the exact overage is calculated and attributed to the contributor who caused it." },
    { emoji: "🕵️", title: "Anonymous contributions", body: "When adding a contribution, enable 'Hide my name from other participants'. You'll appear as a numbered 'Anonymous' (Anonymous 1, Anonymous 2...), the same anonymous person always keeps the same number. Only the case owner can enable the 'Are you the owner?' toggle to reveal real names when needed." },
    { emoji: "🔄", title: "Jam'iya: the concept", body: "A rotating savings system: every participant pays a fixed monthly 'share' set by the organizer, and a different person collects the full pot each month (monthly pot = share value × total shares). Everyone keeps paying for the entire circle duration, even after receiving their own turn." },
    { emoji: "🔢", title: "Jam'iya: duration & turns are automatic", body: "You don't type a number of months manually, the duration equals the number of participants automatically (assuming one share each), and each person's turn equals their actual position in the participant list (the first person on the list collects month one, and so on). To change someone's turn, just drag their circle to a new spot in the 'Case' tab, the same reordering feature used everywhere in the app." },
    { emoji: "½", title: "Jam'iya: partial shares", body: "From the 'Case' tab on the circle dashboard, set each participant's number of shares: full, ¾, half, quarter, or any other value. The share only affects their monthly due (share value × their shares), it doesn't change how many turns they get; everyone gets exactly one turn regardless of share size." },
    { emoji: "✅", title: "Jam'iya: two-step payment confirmation", body: "Every month in the circle schedule can be expanded to show each participant's payment status for that specific month. Any participant can mark themselves 'I paid', which moves their status to 'awaiting organizer confirmation', then only the circle organizer (by enabling the 'Are you the organizer?' toggle) can confirm it with a green ✓. This prevents anyone from falsely claiming a payment that never happened." },
    { emoji: "🛠️", title: "Jam'iya: editing details later", body: "From the 'Edit' button at the top of the circle details card, the organizer can change the share value, payment day, or start month/year at any time, useful if circumstances change after the circle has started." },
    { emoji: "📤", title: "Sharing text outside the app", body: "From the share button at the top of the case dashboard, the app generates ready-to-copy text tailored to the case type (purchase list, payment plan, contributor list, circle schedule...) for sending via any communication method you prefer." },
    { emoji: "🔒", title: "Closing and reopening a case", body: "From the (⋮) menu at the top, you can close a case once it's done (blocks new expenses/contributions/payments, and shows a 'Closed' badge), and reopen it the same way anytime." },
    { emoji: "🗑️", title: "Permanently deleting a case", body: "From the same (⋮) menu, the last option, shown in red. It requires explicit confirmation before proceeding since deletion is permanent and cannot be undone, all data linked to the case is fully deleted." },
    { emoji: "💱", title: "Settings: currency", body: "From the (⋮) menu, open Settings, then choose from 6 common currencies (Dinar, Dollar, Euro, Riyal, Dirham, Egyptian Pound). The change applies instantly to every amount in the app." },
    { emoji: "🎨", title: "Settings: app colors", body: "From the same Settings screen, choose from 6 pleasant color themes to customize the app's look (primary and accent colors) to your taste." },
    { emoji: "🌗", title: "Language & dark mode", body: "The language (AR/EN) and dark/light mode buttons are at the top of every screen, and apply instantly across the whole app, including page direction (right-to-left in Arabic, left-to-right in English)." },
    { emoji: "☕", title: "About the app & supporting it", body: "From the footer on the main screen, tap 'All rights reserved to Orjowan.com' to see the app owner's name and how to contact or support them." },
  ];
}

// الأسئلة المتكررة، محتوى ثابت بالعربي والإنجليزي، يظهر في شاشة "الأسئلة المتكررة"
function getFaqItems(lang) {
  if (lang === "ar") {
    return [
      { q: "ليش حصص المشاركين مختلفة عن بعض رغم إن المصروف كان «للجميع»؟", a: "لأن الحصة تُحسب حسب من كان عضوًا فعليًا وقت كل مصروف. لو انضم أحد لاحقًا، يشارك تلقائيًا في كل مصروفات «الجميع» حتى القديمة منها، لكن لو كانت هناك مصروفات «لأشخاص محددين» فقط لبعض الأعضاء، فهذه تبقى كما هي دائمًا." },
      { q: "أقدر أضيف مصروفًا نيابةً عن شخص ما قدر يفتح التطبيق؟", a: "أكيد. عند إضافة مصروف، اختر ذلك الشخص كـ«من دفع» حتى لو هو نفسه ما فتح التطبيق، سيظهر المصروف باسمه ويراه الجميع." },
      { q: "كيف أحذف أو أعدّل مصروفًا أضفته بالغلط؟", a: "من سجل المصروفات بلوحة الحالة، اضغط على أيقونة الحذف (✕) بجانب المصروف. التعديل الكامل غير متاح بعد بهذه المعاينة، لكنه على قائمة المطلوبات القادمة." },
      { q: "هل أقدر أرتب ترتيب المشاركين؟", a: "نعم، اضغط ضغطة مطوّلة على أي دائرة مشارك ثم اسحبها لمكانها الجديد. الضغطة السريعة العادية تفتح قائمة تعديل الاسم أو الإزالة بدلًا من ذلك." },
      { q: "أقدر أعدّل اسمي أو اسم مشارك ثاني بعد ما نضيفه؟", a: "أكيد، اضغط دائرة المشارك (نقرة سريعة) ثم اختر «تعديل الاسم». يرفض التطبيق الاسم الجديد لو كان مطابقًا لعضو آخر أو طلب انضمام معلَّق، منعًا للالتباس." },
      { q: "كيف أخفي اسمي عند التبرع أو المساهمة؟", a: "عند إضافة مساهمة، فعّل خيار «إخفاء اسمي عن باقي المشاركين». سيظهر اسمك كـ«مجهول» مرقّمًا (مجهول١، مجهول٢...)، وصاحب الحالة وحده يقدر يكشف هويتك الحقيقية." },
      { q: "شو الفرق بين رحلة، تبرع جماعي، هدية جماعية، والجمعية؟", a: "الرحلة (وما شابهها: كافيه/مطعم/قطة/كشتة) لتقسيم مصروفات فعلية بين المشاركين (فيها «من يدين لمن»). التبرع والهدية الجماعية لجمع مبلغ نحو هدف واحد، بلا تسوية ديون، فقط إجمالي المبلغ المجموع. الجمعية نظام ادخار شهري دوري، شخص مختلف يقبض كل شهر." },
      { q: "شو معنى الدائرة الملوّنة (البالانس) جنب كل شخص؟", a: "حلقة بصرية تعبّر عن حجم الرصيد نسبةً لأكبر رصيد بالحالة، أخضر يعني «له مبلغ»، برتقالي يعني «عليه مبلغ». دائمًا مرفقة برقم ونص صريح، فما تعتمد على اللون وحده." },
      { q: "هل بيانات التطبيق وخصوصيتي محفوظة؟", a: "هذه معاينة تجريبية للتصميم، بياناتها محلية بالمتصفح فقط ولا تُحفظ بأي خادم. عند بناء النسخة الفعلية، ستُطبَّق سياسات خصوصية وصلاحيات كاملة (مثل: كشف هوية المتبرع المجهول لصاحب الحالة فقط)." },
      { q: "كيف أدعم التطبيق أو أتواصل مع صاحبه؟", a: "من تذييل الشاشة الرئيسية، اضغط «جميع الحقوق محفوظة لشركة Orjowan.com» لعرض معلومات التواصل ودعم التطبيق." },
      { q: "ليش عدد أشهر الجمعية يساوي عدد المشاركين؟ أقدر أغيّره؟", a: "المدة تُشتق تلقائيًا من عدد المشاركين (بافتراض سهم واحد لكل شخص) لأن كل شخص له دور واحد بالضبط، بصرف النظر عن حجم سهمه. لا تحتاج تكتب رقمًا يدويًا، فقط أضف/رتّب المشاركين وستتحدّث المدة والجدول تلقائيًا." },
      { q: "كيف أغيّر دور شخص في الجمعية (أي شهر يقبض فيه)؟", a: "الدور = ترتيب الشخص الفعلي بقائمة المشاركين بتبويب «الحالة». اسحب دائرته لمكان جديد (نفس ميزة إعادة الترتيب) وسيتغيّر دوره في جدول الجمعية فورًا، لا يوجد حقل «شهر استلام» منفصل تكتبه يدويًا." },
      { q: "كيف يعمل تأكيد دفعات الجمعية؟", a: "أي مشارك يقدر يعلّم نفسه «أنا دفعت» فتصير حالته «بانتظار تأكيد المنشئ» لذلك الشهر تحديدًا. منشئ الجمعية فقط (بتفعيل مفتاح «أنت المنشئ؟») يقدر يؤكدها نهائيًا بعلامة ✓، هذا يمنع أي أحد من الادّعاء الكاذب بأنه دفع." },
      { q: "أقدر أعدّل تفاصيل الجمعية بعد إنشائها؟", a: "نعم، من زر «تعديل» بأعلى بطاقة بيانات الجمعية، تقدر تغيّر قيمة السهم، يوم السداد، أو شهر/سنة البداية بأي وقت، مفيد لو انسحب مشارك أو تغيّرت الظروف." },
      { q: "كيف أغيّر عملة التطبيق؟", a: "من قائمة (⋮) أعلى الشاشة، اختر الإعدادات، ثم اختر العملة من 6 خيارات متاحة. يُطبَّق فورًا على كل مبلغ بالتطبيق." },
      { q: "أقدر أغيّر ألوان التطبيق؟", a: "نعم، من نفس شاشة الإعدادات، فيه 6 نُسق ألوان لطيفة تختار منها حسب ذوقك." },
      { q: "شو الفرق بين إغلاق الحالة وحذفها؟", a: "الإغلاق مؤقت وقابل للتراجع (تقدر تعيد الفتح بأي وقت)، ويمنع فقط إضافة نشاط مالي جديد مع بقاء كل البيانات. الحذف نهائي ولا رجعة عنه، ويمسح كل شيء مرتبط بالحالة بالكامل." },
      { q: "كيف أحذف حالة نهائيًا؟", a: "من قائمة (⋮) أعلى الشاشة، آخر خيار بلون أحمر «حذف نهائيًا». يطلب منك تأكيدًا صريحًا قبل التنفيذ لأنه إجراء لا رجعة عنه." },
      { q: "ليش فيه حساب كافيه، مطعم، قطة، وكشتة، مو بس «رحلة»؟", a: "كلها نفس فكرة تقسيم المصروفات بالضبط (نفس محرك الحساب)، فقط بتسمية تناسب المناسبة الفعلية بدل تسميتها كلها «رحلة» بشكل غير منطقي لموقف بسيط زي فنجان قهوة أو عزيمة مطعم." },
      { q: "وين ألاقي زر المساعدة والأسئلة المتكررة مرة ثانية؟", a: "من قائمة (⋮) أعلى لوحة أي حالة، موجودة دائمًا هناك مع باقي الخيارات (الإغلاق، الإعدادات، الحذف)." },
    ];
  }
  return [
    { q: "Why do participants have different shares even though the expense was 'Everyone'?", a: "Because each share is calculated based on who was actually a member at the time of each expense. If someone joins later, they automatically share in every 'Everyone' expense, even old ones, but expenses marked for specific people always stay exactly as set." },
    { q: "Can I log an expense on behalf of someone who couldn't open the app?", a: "Yes. When adding an expense, just pick that person as the payer, even if they never opened the app themselves, it will show under their name for everyone to see." },
    { q: "How do I delete or edit an expense I added by mistake?", a: "From the expense list on the case dashboard, tap the (✕) icon next to it to delete. Full editing isn't available in this preview yet, but it's on the roadmap." },
    { q: "Can I reorder the participants?", a: "Yes, press and hold any participant's circle, then drag it to its new spot. A quick tap instead opens an edit-name or remove menu." },
    { q: "Can I edit my name or another participant's name after adding them?", a: "Yes, tap the participant's circle (a quick tap), then choose 'Edit name'. The app rejects a new name if it matches another member or a pending request, to avoid confusion." },
    { q: "How do I hide my name when donating or contributing?", a: "When adding a contribution, enable 'Hide my name from other participants'. You'll appear as a numbered 'Anonymous' (Anonymous 1, Anonymous 2...), and only the case owner can reveal your real identity." },
    { q: "What's the difference between a trip, a group donation, a group gift, and a Jam'iya?", a: "A trip (and similar: cafe/restaurant/qatta/kashta) splits real expenses between participants (there's a 'who owes whom'). Donations and group gifts collect money toward a single goal, with no debt settlement, just a running total. A Jam'iya is a recurring monthly savings system where a different person collects each month." },
    { q: "What does the colored ring (balance gauge) next to each person mean?", a: "A visual ring showing the size of their balance relative to the largest balance in the case, green means 'is owed', orange means 'owes'. It's always paired with a number and explicit text, so you never have to rely on color alone." },
    { q: "Is my data and privacy protected?", a: "This is a design preview, its data lives only in your browser and isn't saved to any server. The real build will enforce full privacy and permission rules (e.g. only the case owner can reveal an anonymous donor's identity)." },
    { q: "How do I support the app or contact its creator?", a: "From the footer on the main screen, tap 'All rights reserved to Orjowan.com' to see contact and support details." },
    { q: "Why does the Jam'iya duration equal the number of participants? Can I change it?", a: "Duration is derived automatically from the participant count (assuming one share each), because every person gets exactly one turn regardless of their share size. You don't type a number manually, just add/reorder participants and the duration and schedule update instantly." },
    { q: "How do I change someone's turn in the Jam'iya (which month they collect)?", a: "Their turn equals their actual position in the participant list under the 'Case' tab. Drag their circle to a new spot (the same reordering feature) and their turn updates immediately in the circle schedule, there's no separate 'payout month' field to type manually." },
    { q: "How does Jam'iya payment confirmation work?", a: "Any participant can mark themselves 'I paid', moving their status to 'awaiting organizer confirmation' for that specific month. Only the circle organizer (by enabling 'Are you the organizer?') can confirm it with a green ✓, this prevents anyone from falsely claiming a payment that never happened." },
    { q: "Can I edit the Jam'iya's details after creating it?", a: "Yes, from the 'Edit' button at the top of the circle details card, you can change the share value, payment day, or start month/year anytime, useful if a participant withdraws or circumstances change." },
    { q: "How do I change the app's currency?", a: "From the (⋮) menu at the top, open Settings, then pick a currency from 6 available options. It applies instantly to every amount across the app." },
    { q: "Can I change the app's colors?", a: "Yes, from the same Settings screen, there are 6 pleasant color themes to choose from based on your taste." },
    { q: "What's the difference between closing a case and deleting it?", a: "Closing is temporary and reversible (you can reopen anytime) and only blocks new financial activity, while all data stays intact. Deleting is permanent and cannot be undone, it erases everything linked to the case entirely." },
    { q: "How do I permanently delete a case?", a: "From the (⋮) menu at the top, the last option in red, 'Permanently delete'. It asks for explicit confirmation before proceeding since it's irreversible." },
    { q: "Why is there a Cafe, Restaurant, Qatta, and Kashta option, not just 'Trip'?", a: "They're all exactly the same expense-splitting logic under the hood, just labeled to match the actual occasion, instead of awkwardly calling everything a 'trip' for something as simple as a coffee run or a restaurant bill." },
    { q: "Where do I find the Help and FAQ buttons again?", a: "From the (⋮) menu at the top of any case's dashboard, they're always there alongside the other options (Close, Settings, Delete)." },
  ];
}

const T = {
  ar: {
    appName: "ريّح راسك", myCases: "حالاتي", shareCode: "رمز المشاركة", back: "رجوع",
    tabDashboard: "الحالة", tabRequests: "طلبات الانضمام", tabActivity: "السجل", tabShopping: "قائمة التسوق",
    members: "المشاركون", add: "إضافة", settlementLive: "التسوية: تتحدّث فورًا",
    paid: "دفع", share: "حصته", owed: "له", owes: "عليه", balanced: "متوازن",
    paymentPlan: "خطة الدفع", settled: "التسوية مكتملة", expenses: "المصروفات", addExpense: "إضافة مصروف",
    noExpenses: "لا يوجد مصروفات بعد", pendingRequests: "طلبات الانضمام المعلَّقة", noRequests: "لا توجد طلبات معلَّقة حاليًا",
    wantsToJoin: "يريد الانضمام", activityLog: "سجل النشاط", whatWasBought: "ماذا تم شراؤه أو دفعه؟",
    amount: "المبلغ", whoPaid: "من دفع؟ يمكنك اختيار أكثر من شخص", addPayer: "+ إضافة دافع",
    remaining: "الإجمالي حتى الآن", forWhom: "لمن يعود هذا المصروف؟", everyone: "الجميع", specific: "أشخاص محددون",
    cancel: "إلغاء", saveExpense: "حفظ المصروف", share_: "مشاركة", purchases: "المشتريات", settlement: "التسوية",
    summary: "ملخص شامل", shoppingShare: "قائمة التسوق", copyText: "نسخ النص", copied: "تم النسخ!",
    removeFromTrip: "إزالة من الحالة", removeConfirmQ: "هل تريد إزالة", fromTripQ: "من هذه الحالة؟", confirmRemove: "نعم، إزالة",
    markedPaidOnBehalf: "تقدر تضيف مصروفًا نيابةً عن أي مشارك لم يستطع فتح التطبيق، فقط اختره كدافع أعلاه، وسيراه الجميع.",
    shoppingListTitle: "قائمة تسوق هذه الحالة",
    shoppingListHelp: "قائمة مرجعية لما يجب شراؤه، منفصلة تمامًا عن المصروفات أو المساهمات الفعلية.",
    addItem: "أضف عنصرًا...", newCase: "جديدة", comingSoon: "قريبًا",
    dragHint: "اضغط مطوّلًا واسحب الدوائر لإعادة الترتيب",
    shareHelp: "له",
    createdOn: "أُنشئت في", suggestedContacts: "أشخاص تعاملت معهم من قبل", orTypeNew: "أو اكتب اسمًا جديدًا",
    caseTypeQuestion: "لماذا «حالة» وليس «رحلة»؟",
  },
  en: {
    appName: "Reeh Rasak", myCases: "My Cases", shareCode: "Share Code", back: "Back",
    tabDashboard: "Case", tabRequests: "Join Requests", tabActivity: "Activity", tabShopping: "Shopping List",
    members: "Members", add: "Add", settlementLive: "Settlement: updates live",
    paid: "paid", share: "share", owed: "is owed", owes: "owes", balanced: "settled up",
    paymentPlan: "Payment Plan", settled: "Settlement complete", expenses: "Expenses", addExpense: "Add Expense",
    noExpenses: "No expenses yet", pendingRequests: "Pending join requests", noRequests: "No pending requests",
    wantsToJoin: "wants to join", activityLog: "Activity Log", whatWasBought: "What was purchased or paid?",
    amount: "Amount", whoPaid: "Who paid? You can pick more than one person", addPayer: "+ Add payer",
    remaining: "Total so far", forWhom: "Who is this expense for?", everyone: "Everyone", specific: "Specific people",
    cancel: "Cancel", saveExpense: "Save Expense", share_: "Share", purchases: "Purchases", settlement: "Settlement",
    summary: "Full Summary", shoppingShare: "Shopping List", copyText: "Copy text", copied: "Copied!",
    removeFromTrip: "Remove from case", removeConfirmQ: "Remove", fromTripQ: "from this case?", confirmRemove: "Yes, remove",
    markedPaidOnBehalf: "You can log a payment on behalf of anyone who couldn't open the app. Just pick them as a payer above, and everyone will see it.",
    shoppingListTitle: "Shopping list for this case",
    shoppingListHelp: "A reference checklist of what to buy, fully separate from actual expenses or contributions.",
    addItem: "Add an item...", newCase: "New", comingSoon: "Coming soon",
    dragHint: "Press and hold, then drag the circles to reorder",
    shareHelp: "is owed",
    createdOn: "Created on", suggestedContacts: "People you've worked with before", orTypeNew: "or type a new name",
    caseTypeQuestion: "Why 'case' and not 'trip'?",
  },
};

/**
 * Hook مشترك لإعادة الترتيب بالسحب، نظام "اضغط مطوّلًا ثم اسحب" (Hold-to-arm)
 * قابل لإعادة الاستخدام لأي قائمة (أفقية أو عمودية) بأي مكان بالتطبيق.
 * طلب مستخدم صريح: توفير أكثر من طريقة لإعادة ترتيب مشاركي الجمعية (الدوائر
 * الصغيرة صعبة أحيانًا)، فاستُخرجت هذه من كود الدوائر الأصلي لإعادة استخدامها
 * على حاوية أكبر (كونتينر كل مشارك بلوحة الجمعية) بدون تكرار نفس المنطق مرتين.
 *
 * - ضغطة سريعة (تاب) = تُستدعى onTap(id) إن وُجدت (مثال: فتح قائمة تعديل/إزالة).
 * - تمرير سريع بدون توقّف = لا تدخّل (يسمح بالتمرير الطبيعي للحاوية).
 * - ضغط مطوّل (~260ms) بدون حركة كبيرة = "تسليح" وضع السحب، فيصبح العنصر قابلًا للنقل.
 * - axis: "x" لقوائم أفقية (كالدوائر)، "y" لقوائم عمودية (كبطاقات الأعضاء).
 * - عناصر الحاوية يجب أن تحمل data-drag-id={id} ليتعرّف عليها الـ hook.
 */
function useDragReorder({ containerRef, axis, onReorder, onTap }) {
  const [draggingId, setDraggingId] = useState(null);
  const draggingIdRef = useRef(null);
  const armedRef = useRef(false);
  const armTimerRef = useRef(null);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const pointerIdRef = useRef(null);
  const targetElRef = useRef(null);
  const HOLD_MS = 260;
  const ARM_CANCEL_PX = 24; // عتبة إلغاء التسليح أثناء الانتظار — سخية لتحمّل ارتعاش الإصبع الطبيعي
  const TAP_PX = 10; // عتبة تمييز "نقرة" عند الإفلات لو ما تسلّح السحب إطلاقًا

  function clearArmTimer() {
    if (armTimerRef.current) {
      clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
  }

  function handlePointerDown(e, id) {
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    pointerIdRef.current = e.pointerId;
    targetElRef.current = e.currentTarget;
    armedRef.current = false;
    draggingIdRef.current = null;
    clearArmTimer();
    armTimerRef.current = setTimeout(() => {
      armedRef.current = true;
      draggingIdRef.current = id;
      setDraggingId(id);
      try { targetElRef.current.setPointerCapture(pointerIdRef.current); } catch {}
    }, HOLD_MS);
  }

  function handlePointerMove(e) {
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;
    if (!armedRef.current) {
      if (Math.hypot(dx, dy) > ARM_CANCEL_PX) clearArmTimer();
      return;
    }
    const id = draggingIdRef.current;
    if (!id || !containerRef.current) return;
    const items = Array.from(containerRef.current.querySelectorAll("[data-drag-id]"));
    let targetId = id;
    let minDist = Infinity;
    const pointerCoord = axis === "y" ? e.clientY : e.clientX;
    for (const el of items) {
      const rect = el.getBoundingClientRect();
      const center = axis === "y" ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
      const dist = Math.abs(center - pointerCoord);
      if (dist < minDist) { minDist = dist; targetId = el.dataset.dragId; }
    }
    if (targetId !== id) onReorder(id, targetId);
  }

  function handlePointerUp(e, id) {
    clearArmTimer();
    const wasArmed = armedRef.current;
    if (wasArmed) {
      try { targetElRef.current?.releasePointerCapture(pointerIdRef.current); } catch {}
    }
    armedRef.current = false;
    draggingIdRef.current = null;
    setDraggingId(null);
    if (!wasArmed) {
      const dx = e.clientX - startXRef.current;
      const dy = e.clientY - startYRef.current;
      if (Math.hypot(dx, dy) < TAP_PX && onTap) onTap(id);
    }
  }

  function handlePointerCancel() {
    clearArmTimer();
    if (armedRef.current) {
      try { targetElRef.current?.releasePointerCapture(pointerIdRef.current); } catch {}
    }
    armedRef.current = false;
    draggingIdRef.current = null;
    setDraggingId(null);
  }

  return { draggingId, handlePointerDown, handlePointerMove, handlePointerUp, handlePointerCancel };
}

function BalanceGauge({ balance, maxAbs, dark }) {
  const pct = maxAbs > 0 ? Math.min(1, Math.abs(balance) / maxAbs) : 0;
  const isCredit = balance > 0;
  const isZero = Math.abs(balance) < 1;
  const color = isZero ? (dark ? "#5B6A63" : "#9AA79F") : isCredit ? "#2F9E44" : "#E8622C";
  const r = 26, c = 2 * Math.PI * r;
  return (
    <svg width="56" height="56" viewBox="0 0 64 64" className="shrink-0">
      <circle cx="32" cy="32" r={r} fill="none" stroke={dark ? "#26332F" : "#E3EAE5"} strokeWidth="6" />
      <circle cx="32" cy="32" r={r} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - (isZero ? 0.06 : 0.12 + pct * 0.88))}
        transform="rotate(-90 32 32)" style={{ transition: "stroke-dashoffset 400ms ease, stroke 400ms ease" }} />
    </svg>
  );
}

/** أيقونة مساعدة — تُبلِّغ الأب عند الضغط بموضعها الفعلي على الشاشة، بحيث
 *  يظهر التلميح قريبًا منها (لا في أسفل الشاشة دائمًا)، مع بقاء تلميح واحد
 *  فقط ظاهرًا بأي لحظة في كل التطبيق. */
function HelpTip({ id, text, activeId, onToggle }) {
  return (
    <button onClick={(e) => onToggle(id, text, e)} className="align-middle opacity-60 hover:opacity-100 mx-1" aria-label="مساعدة" type="button">
      <Info size={12} style={activeId === id ? { opacity: 1 } : {}} />
    </button>
  );
}

export default function ReehRasakPreview() {
  const [dark, setDark] = useState(false);
  const [lang, setLang] = useState("ar");
  const [currency, setCurrency] = useState("JOD");
  const [themeId, setThemeId] = useState("teal");
  const theme = COLOR_THEMES.find((th) => th.id === themeId) || COLOR_THEMES[0];
  const t = T[lang];
  const dir = lang === "ar" ? "rtl" : "ltr";

  const [screen, setScreen] = useState("dashboard"); // myCases | dashboard
  const [cases, setCases] = useState(initialCases);
  const [activeCaseId, setActiveCaseId] = useState("c1");
  const activeCase = cases.find((c) => c.id === activeCaseId) ?? cases[0];

  function updateActiveCase(updater) {
    setCases((prev) => prev.map((c) => (c.id === activeCaseId ? updater(c) : c)));
  }

  const [tab, setTab] = useState("dashboard");
  const [newItemText, setNewItemText] = useState("");

  const [showAddExpense, setShowAddExpense] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMemberName, setNewMemberName] = useState("");
  const [addMemberError, setAddMemberError] = useState(null);
  const [showShare, setShowShare] = useState(false);
  const [shareType, setShareType] = useState("summary");
  const [copied, setCopied] = useState(false);
  const [shareCodeCopied, setShareCodeCopied] = useState(false);
  const [showNewCaseModal, setShowNewCaseModal] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showCaseMenu, setShowCaseMenu] = useState(false);
  const [caseMenuPos, setCaseMenuPos] = useState({ x: 0, y: 0 });
  const [showHelpGuide, setShowHelpGuide] = useState(false);
  const [showFaq, setShowFaq] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [memberPendingRemoval, setMemberPendingRemoval] = useState(null); // id قيد تأكيد الإزالة
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const [renamingMemberId, setRenamingMemberId] = useState(null);
  const [renameValue, setRenameValue] = useState("");

  const [title, setTitle] = useState("");
  const [payerRows, setPayerRows] = useState([{ memberId: activeCase.members[0]?.id, amount: "" }]);
  const [benMode, setBenMode] = useState("all");
  const [selectedBens, setSelectedBens] = useState([]);

  // تلميح مساعدة واحد فقط ظاهر بأي وقت في كل التطبيق، ويظهر قريبًا من
  // الأيقونة المضغوطة (لا في أسفل الشاشة دائمًا) — مع ضمان بقائه داخل
  // حدود شاشة التطبيق (clamped) بغض النظر عن موضع الأيقونة.
  const TOOLTIP_WIDTH = 230;
  const [activeTooltip, setActiveTooltip] = useState(null); // { id, text, x, placement, y } | null
  function toggleTooltip(id, text, e) {
    // ⚠️ إصلاح خطأ حرج: قراءة e.currentTarget يجب أن تحدث بشكل متزامن هنا
    // (أثناء تنفيذ معالج الحدث الفعلي)، وليس داخل دالة تحديث setState
    // (functional updater) — لأن React يُعيد استخدام كائن الحدث الاصطناعي
    // (Synthetic Event) بعد انتهاء المعالج، فيصبح currentTarget فارغًا
    // (null) بحلول وقت تنفيذ الـ updater لاحقًا، مسبّبًا خطأ
    // "Cannot read properties of null (reading 'getBoundingClientRect')".
    if (activeTooltip?.id === id) {
      setActiveTooltip(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    let x = rect.left + rect.width / 2 - TOOLTIP_WIDTH / 2;
    x = Math.max(8, Math.min(x, viewportW - TOOLTIP_WIDTH - 8));
    // لو الأيقونة قريبة من أعلى الشاشة، اعرض التلميح تحتها بدل فوقها كي لا يخرج من الحافة العلوية
    const placement = rect.top < 140 ? "below" : "above";
    const y = placement === "above" ? viewportH - rect.top + 8 : rect.bottom + 8;
    setActiveTooltip({ id, text, x, y, placement });
  }

  // إعادة ترتيب المشاركين بالسحب — الدوائر بتبويب "الحالة" — عبر الـ hook المشترك
  const membersContainerRef = useRef(null);
  const memberCircleDrag = useDragReorder({
    containerRef: membersContainerRef,
    axis: "x",
    onReorder: (id, targetId) => {
      updateActiveCase((c) => {
        const from = c.members.findIndex((m) => m.id === id);
        const to = c.members.findIndex((m) => m.id === targetId);
        if (from === -1 || to === -1 || from === to) return c;
        const next = [...c.members];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        return { ...c, members: next };
      });
    },
    onTap: (id) => {
      setMemberPendingRemoval((prev) => (prev === id ? null : id));
      setConfirmingRemoval(false);
      setRenamingMemberId(null);
    },
  });
  const { draggingId } = memberCircleDrag;

  // ترتيب شاشة "حالاتي" بالسحب — نفس الـ hook المشترك، محور عمودي هذه المرة
  // (طلب مستخدم صريح: "اجعل حالاتي قابلة لإعادة الترتيب مثل الدوائر"). يُستدعى
  // هنا بلا شرط دائمًا (قاعدة React: لا يجوز استدعاء hook داخل شرط)، حتى لو
  // كانت شاشة "حالاتي" غير معروضة بهذه اللحظة تحديدًا.
  const myCasesListRef = useRef(null);
  const casesDrag = useDragReorder({
    containerRef: myCasesListRef,
    axis: "y",
    onReorder: (id, targetId) => {
      setCases((prev) => {
        const from = prev.findIndex((c) => c.id === id);
        const to = prev.findIndex((c) => c.id === targetId);
        if (from === -1 || to === -1 || from === to) return prev;
        const next = [...prev];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        return next;
      });
    },
    onTap: (id) => {
      setCases((prev) => prev.map((c) => (c.id === id ? { ...c, lastAccessedAt: Date.now() } : c)));
      setActiveCaseId(id);
      setScreen("dashboard");
      setTab("dashboard");
    },
  });

  // فلترة وفرز شاشة "حالاتي" (طلب مستخدم صريح: تاريخ، آخر استخدام، وأنواع
  // فرز/تصفية إضافية أقترحها). الافتراضي "يدوي" يحترم ترتيب السحب أعلاه؛
  // أي فرز آخر يُنتج ترتيب عرض محسوب فقط، بلا تعديل لمصفوفة cases الأصلية،
  // فيرجع الترتيب اليدوي سليمًا فور اختيار "يدوي" مجددًا.
  const [caseSearchQuery, setCaseSearchQuery] = useState("");
  const [caseSortBy, setCaseSortBy] = useState("custom"); // custom | newest | oldest | lastUsed | nameAsc | amountDesc
  const [caseTypeFilter, setCaseTypeFilter] = useState("all"); // all | trip | donation | gift | jamiya
  const [caseStatusFilter, setCaseStatusFilter] = useState("all"); // all | active | closed

  const displayedCases = useMemo(() => {
    let list = cases.filter((c) => {
      if (caseTypeFilter !== "all" && c.caseType !== caseTypeFilter) return false;
      if (caseStatusFilter !== "all" && c.status !== caseStatusFilter) return false;
      if (caseSearchQuery.trim() && !c.name.toLowerCase().includes(caseSearchQuery.trim().toLowerCase())) return false;
      return true;
    });
    if (caseSortBy === "custom") return list;
    list = [...list];
    if (caseSortBy === "newest") list.sort((a, b) => b.createdAt - a.createdAt);
    else if (caseSortBy === "oldest") list.sort((a, b) => a.createdAt - b.createdAt);
    else if (caseSortBy === "lastUsed") list.sort((a, b) => (b.lastAccessedAt ?? b.createdAt) - (a.lastAccessedAt ?? a.createdAt));
    else if (caseSortBy === "nameAsc") list.sort((a, b) => a.name.localeCompare(b.name, lang === "ar" ? "ar" : "en"));
    else if (caseSortBy === "amountDesc") {
      const amountOf = (c) => c.caseType === "trip" ? computeSettlement(c.members, c.expenses).totalExpensesMinor : (c.contributions ?? []).reduce((s, k) => s + k.amountMinor, 0);
      list.sort((a, b) => amountOf(b) - amountOf(a));
    }
    return list;
  }, [cases, caseSearchQuery, caseSortBy, caseTypeFilter, caseStatusFilter, lang]);

  const settlement = useMemo(() => computeSettlement(activeCase.members, activeCase.expenses), [activeCase]);
  const maxAbsBalance = useMemo(() => Math.max(1, ...settlement.balances.map((b) => Math.abs(b.balance))), [settlement]);
  const nameOf = (id) => {
    const m = activeCase.members.find((x) => x.id === id);
    if (!m) return "؟";
    return lang === "en" ? m.nameEn || m.name : m.name;
  };

  // ⚠️ إصلاح خطأ مُبلَّغ عنه: كانت logActivity تستقبل نصًا واحدًا محسومًا
  // بلغة لحظة الحدث فقط (عبر lang === "ar" ? ... : ...)، فيُخزَّن نص ثابت
  // بلغة واحدة للأبد — لو بدّل المستخدم اللغة لاحقًا، يبقى ذلك السطر بلغته
  // الأصلية القديمة بدل أن يتبع اللغة الحالية (بعكس كل نص آخر بالتطبيق).
  // الحل: كل استدعاء يمرّر النسختين معًا دائمًا (كما تفعل بيانات البذر
  // التجريبية أصلًا)، ويُختار المعروض منهما وقت العرض حسب اللغة الحالية.
  function logActivity(textAr, textEn) {
    updateActiveCase((c) => ({ ...c, activity: [{ id: `a${Date.now()}`, text: textAr, textEn: textEn, ts: Date.now() }, ...c.activity] }));
  }

  function confirmRemoveMember(id) {
    const m = activeCase.members.find((x) => x.id === id);
    updateActiveCase((c) => ({ ...c, members: c.members.filter((x) => x.id !== id) }));
    setMemberPendingRemoval(null);
    setConfirmingRemoval(false);
    if (m) logActivity(`تمت إزالة ${m.name} من هذه الحالة`, `${m.nameEn} was removed from this case`);
  }

  // طلب مستخدم صريح: يسمح لمنشئ الحالة بتعديل اسمه واسم أي مشارك آخر بأي وقت
  function startRename(id) {
    const m = activeCase.members.find((x) => x.id === id);
    setRenamingMemberId(id);
    setRenameValue(m ? (lang === "en" ? m.nameEn || m.name : m.name) : "");
  }
  function saveRename() {
    const trimmed = renameValue.trim();
    if (!trimmed || !renamingMemberId) return;
    const currentName = activeCase.members.find((x) => x.id === renamingMemberId)?.name?.trim().toLowerCase();
    if (trimmed.toLowerCase() !== currentName && nameCollidesWithExisting(trimmed)) {
      setAddMemberError(
        lang === "ar"
          ? `يوجد عضو أو طلب انضمام معلَّق بنفس الاسم "${trimmed}" بالفعل. اختر اسمًا مختلفًا.`
          : `A member or pending request already uses the name "${trimmed}". Choose a different name.`
      );
      return;
    }
    updateActiveCase((c) => ({ ...c, members: c.members.map((m) => (m.id === renamingMemberId ? { ...m, name: trimmed, nameEn: trimmed } : m)) }));
    logActivity(`تم تغيير اسم مشارك إلى "${trimmed}"`, `A participant's name was changed to "${trimmed}"`);
    setRenamingMemberId(null);
    setRenameValue("");
    setMemberPendingRemoval(null);
  }

  function addPayerRow() {
    const unused = activeCase.members.find((m) => !payerRows.some((r) => r.memberId === m.id));
    setPayerRows((prev) => [...prev, { memberId: unused?.id ?? activeCase.members[0].id, amount: "" }]);
  }
  function updatePayerRow(index, field, value) {
    setPayerRows((prev) => prev.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
  }
  function removePayerRow(index) {
    setPayerRows((prev) => prev.filter((_, i) => i !== index));
  }
  const totalAmountMinor = payerRows.reduce((s, r) => s + toMinor(r.amount), 0);

  function resetExpenseForm() {
    setTitle(""); setPayerRows([{ memberId: activeCase.members[0]?.id, amount: "" }]); setBenMode("all"); setSelectedBens([]);
    setShowAddExpense(false);
  }

  function addExpense() {
    if (!title.trim() || totalAmountMinor <= 0) return;
    const payers = payerRows.filter((r) => toMinor(r.amount) > 0).map((r) => ({ memberId: r.memberId, amountPaidMinor: toMinor(r.amount) }));
    if (payers.length === 0) return;
    // beneficiaryMode='all' → لا تُخزَّن قائمة مجمَّدة إطلاقًا (تُحسب ديناميكيًا في calculateBalances دائمًا من الأعضاء الحاليين).
    // beneficiaryMode='specific' → تُخزَّن القائمة المُختارة صراحةً وتبقى مجمَّدة كما هي (قرار مقصود).
    if (benMode === "specific" && selectedBens.length === 0) return;
    const beneficiaries = benMode === "specific" ? selectedBens.map((id) => ({ memberId: id })) : [];
    const trimmedTitle = title.trim();
    const newExpense = { id: `e${Date.now()}`, title: trimmedTitle, amountMinor: totalAmountMinor, beneficiaryMode: benMode, payers, beneficiaries };

    // طلب مستخدم صريح: أي مصروف مُسجَّل يُضاف تلقائيًا لقائمة التسوق كعنصر
    // "مُنجَز" (لأنه اشتُري فعلًا)، ما لم يوجد فيها عنصر بنفس الاسم مسبقًا.
    // بعدها أي مشارك حر يضيف/يحذف من القائمة يدويًا كما يريد.
    updateActiveCase((c) => {
      const alreadyOnList = c.shoppingList.some((it) => it.text.trim().toLowerCase() === trimmedTitle.toLowerCase());
      const nextShoppingList = alreadyOnList
        ? c.shoppingList.map((it) => (it.text.trim().toLowerCase() === trimmedTitle.toLowerCase() ? { ...it, done: true } : it))
        : [...c.shoppingList, { id: `s${Date.now()}`, text: trimmedTitle, done: true }];
      return { ...c, expenses: [...c.expenses, newExpense], shoppingList: nextShoppingList };
    });

    const payerNames = payers.map((p) => nameOf(p.memberId)).join(lang === "ar" ? " و" : " & ");
    logActivity(`${payerNames} دفعوا مصروف «${trimmedTitle}» بقيمة ${fmt(totalAmountMinor)} ${currency}`, `${payerNames} paid "${trimmedTitle}", ${fmt(totalAmountMinor)} ${currency}`);
    resetExpenseForm();
  }

  function removeExpense(id) {
    const e = activeCase.expenses.find((x) => x.id === id);
    updateActiveCase((c) => ({ ...c, expenses: c.expenses.filter((x) => x.id !== id) }));
    if (e) logActivity(`تم حذف مصروف «${e.title}»`, `Expense "${e.title}" was deleted`);
  }

  // تحقق تصادم الاسم مع طلب انضمام معلَّق — منعًا للخربطة بين شخصين بنفس الاسم (طلب مستخدم صريح)
  // طلب مستخدم صريح: هذا الفحص كان يغطي طلبات الانضمام المعلَّقة فقط، وما
  // كان يغطي الأعضاء الموجودين فعلًا بالحالة — فكان يسمح بإضافة "سامر" من
  // المقترحين حتى لو كان هناك "سامر" آخر عضو فعلي بالفعل بالحالة (نتيجة
  // موافقة سابقة)، فيصير هناك سامر مكرَّر. الفحص الآن يغطي الاثنين معًا.
  function nameCollidesWithExisting(name) {
    const normalized = name.trim().toLowerCase();
    const inPending = activeCase.pending.some((p) => p.name.trim().toLowerCase() === normalized);
    const inMembers = activeCase.members.some((m) => m.name.trim().toLowerCase() === normalized);
    return inPending || inMembers;
  }

  function addMemberByName(name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (nameCollidesWithExisting(trimmed)) {
      setAddMemberError(
        lang === "ar"
          ? `يوجد عضو أو طلب انضمام معلَّق بنفس الاسم "${trimmed}" في هذه الحالة. غيّر الاسم قليلًا للتمييز بينهما (مثال: إضافة الاسم الأخير) قبل الإضافة.`
          : `A member or pending join request already uses the name "${trimmed}" in this case. Please tweak the name (e.g. add a last name) to tell them apart before adding.`
      );
      return;
    }
    setAddMemberError(null);
    updateActiveCase((c) => ({ ...c, members: [...c.members, { id: `m${Date.now()}`, name: trimmed, nameEn: trimmed }] }));
    setNewMemberName("");
  }
  function addKnownContact(contact) {
    if (activeCase.members.some((m) => m.id === contact.id)) return;
    if (nameCollidesWithExisting(contact.name)) {
      setAddMemberError(
        lang === "ar"
          ? `يوجد عضو أو طلب انضمام معلَّق بنفس اسم "${contact.name}" في هذه الحالة. راجع قائمة المشاركين وتبويب طلبات الانضمام أولًا لتفادي الخربطة.`
          : `A member or pending join request already uses the name "${contact.name}" in this case. Check the member list and Join Requests tab first to avoid mixing them up.`
      );
      return;
    }
    setAddMemberError(null);
    updateActiveCase((c) => ({ ...c, members: [...c.members, { id: contact.id, name: contact.name, nameEn: contact.nameEn }] }));
  }

  function approveRequest(p) {
    updateActiveCase((c) => ({ ...c, pending: c.pending.filter((x) => x.id !== p.id), members: [...c.members, { id: p.id, name: p.name, nameEn: p.nameEn || p.name }] }));
    logActivity(`تمت الموافقة على انضمام ${p.name}`, `${p.nameEn || p.name} was approved to join`);
  }
  function rejectRequest(p) {
    updateActiveCase((c) => ({ ...c, pending: c.pending.filter((x) => x.id !== p.id) }));
    logActivity(`تم رفض انضمام ${p.name}`, `${p.nameEn || p.name}'s join request was rejected`);
  }
  function toggleShoppingItem(id) {
    updateActiveCase((c) => ({ ...c, shoppingList: c.shoppingList.map((it) => (it.id === id ? { ...it, done: !it.done } : it)) }));
  }
  function addShoppingItem() {
    if (!newItemText.trim()) return;
    updateActiveCase((c) => ({ ...c, shoppingList: [...c.shoppingList, { id: `s${Date.now()}`, text: newItemText.trim(), done: false }] }));
    setNewItemText("");
  }
  function removeShoppingItem(id) {
    updateActiveCase((c) => ({ ...c, shoppingList: c.shoppingList.filter((it) => it.id !== id) }));
  }

  // ===== إنشاء حالة جديدة — رحلة / تبرع / هدية جماعية (لم تعد "قريبًا"، مُنفَّذة بالكامل) =====
  function createNewCase({ type, typeLabelAr, typeLabelEn, name, goalAmountMinor, jamiya }) {
    const isJamiya = type === "jamiya";
    // ⚠️ إصلاح خطأ مشابه لخلل سجل النشاط: كانت هذه التسميات تُحسم بلغة لحظة
    // الإنشاء فقط (lang === "ar" ? ... : ...) وتُخزَّن كنص واحد ثابت — بعكس
    // كل مكان آخر بالتطبيق حيث type=عربي دائمًا وtypeEn=إنجليزي دائمًا
    // (والعرض يختار بينهما حسب اللغة الحالية وقت العرض، لا وقت الإنشاء).
    const typeLabelArResolved = isJamiya ? "الجمعية" : (typeLabelAr || (type === "donation" ? "تبرع جماعي" : "هدية"));
    const typeLabelEnResolved = isJamiya ? "Jam'iya" : (typeLabelEn || (type === "donation" ? "Group Donation" : "Gift"));
    const newCase = {
      id: `c${Date.now()}`,
      name,
      type: typeLabelArResolved,
      typeEn: typeLabelEnResolved,
      caseType: type, // 'trip' | 'donation' | 'gift' | 'jamiya'
      status: "active",
      createdAt: Date.now(),
      lastAccessedAt: Date.now(),
      members: [{ id: `m${Date.now()}`, name: lang === "ar" ? "أنا" : "Me", nameEn: "Me" }],
      pending: [],
      expenses: [],
      contributions: [], // فقط لـ donation/gift: [{id, memberId, amountMinor, note}]
      goalAmountMinor: goalAmountMinor ?? null,
      activity: [{ id: `a${Date.now()}`, text: `تم إنشاء ${typeLabelArResolved} "${name}"`, textEn: `${typeLabelEnResolved} "${name}" was created`, ts: Date.now() }],
      shoppingList: [],
      // بيانات الجمعية فقط — المدة وترتيب القبض يُشتقّان تلقائيًا من عدد
      // المشاركين وترتيبهم بالقائمة (راجع computeJamiyaSchedule)، لا حاجة لتخزينهما هنا
      jamiya: isJamiya
        ? { shareValueMinor: jamiya.shareValueMinor, paymentDay: jamiya.paymentDay, startMonth: jamiya.startMonth, startYear: jamiya.startYear }
        : null,
      // لكل عضو بالجمعية: shareUnits فقط (عدد الأسهم أو كسورها) — دوره الشهري محسوب تلقائيًا من ترتيبه بالقائمة
      jamiyaMemberSettings: {},
    };
    setCases((prev) => [...prev, newCase]);
    setActiveCaseId(newCase.id);
    setScreen("dashboard");
    setTab("dashboard");
    setShowNewCaseModal(false);
  }

  // ===== إغلاق/إعادة فتح الحالة (FR-21) — صلاحية صاحب الحالة فقط بالتطبيق
  // الحقيقي؛ هنا في المعاينة كل مستخدم يقدر يجرّبها لأنه ما فيه حسابات حقيقية =====
  function closeCase() {
    updateActiveCase((c) => ({ ...c, status: "closed" }));
    logActivity("تم إغلاق هذه الحالة", "This case was closed");
    setShowCaseMenu(false);
  }
  function reopenCase() {
    updateActiveCase((c) => ({ ...c, status: "active" }));
    logActivity("تمت إعادة فتح هذه الحالة", "This case was reopened");
    setShowCaseMenu(false);
  }
  // حذف حالة نهائيًا — طلب مستخدم صريح، بتأكيد إلزامي قبل التنفيذ (لا تراجع بعده)
  function deleteActiveCase() {
    const remaining = cases.filter((c) => c.id !== activeCase.id);
    setCases(remaining);
    setShowDeleteConfirm(false);
    setScreen("myCases");
  }

  // ===== مساهمات (للتبرع/الهدية الجماعية فقط) =====
  const [contribAmount, setContribAmount] = useState("");
  const [contribMemberId, setContribMemberId] = useState(null);
  const [contribNote, setContribNote] = useState("");
  const [contribAnonymous, setContribAnonymous] = useState(false);
  const [showAddContribution, setShowAddContribution] = useState(false);

  const totalContributedMinor = (activeCase.contributions ?? []).reduce((s, c) => s + c.amountMinor, 0);
  const jamiyaInfo = activeCase.caseType === "jamiya" && activeCase.jamiya
    ? computeJamiyaSchedule(activeCase.jamiya, activeCase.members, activeCase.jamiyaMemberSettings ?? {})
    : null;
  const goalReached = !!activeCase.goalAmountMinor && totalContributedMinor >= activeCase.goalAmountMinor;
  const overageMinor = goalReached ? totalContributedMinor - activeCase.goalAmountMinor : 0;

  // يحسب لكل مساهمة (بترتيبها الزمني الفعلي) إن كانت جزئيًا أو كليًا ضمن
  // "الزيادة" عن الهدف، ويميّز بدقة بين حالتين (طلب مستخدم صريح):
  // (أ) مساهمة "أكملت" الهدف وفيها جزء زائد أيضًا فوقه في نفس الدفعة.
  // (ب) مساهمة كاملة جاءت بعد اكتمال الهدف مسبقًا (كلها زيادة).
  const contributionsWithOverageFlag = useMemo(() => {
    const goal = activeCase.goalAmountMinor;
    let running = 0;
    return (activeCase.contributions ?? []).map((k) => {
      const before = running;
      running += k.amountMinor;
      if (!goal || running <= goal) {
        return { ...k, isExtra: false, extraPortion: 0, completingPortion: 0, crossesGoal: false };
      }
      const completingPortion = Math.max(0, goal - before); // كم من هذه المساهمة أكمل الهدف تحديدًا
      const extraPortion = k.amountMinor - completingPortion; // الباقي زيادة صافية
      return {
        ...k,
        isExtra: true,
        extraPortion,
        completingPortion,
        crossesGoal: completingPortion > 0 && extraPortion > 0, // هذه بالذات هي التي "أكملت وزادت" بنفس الدفعة
      };
    });
  }, [activeCase.contributions, activeCase.goalAmountMinor]);

  // ترقيم المتبرعين المجهولين (طلب مستخدم صريح): مجهول1، مجهول2... حسب أول
  // ظهور لكل شخص مجهول فعليًا (نفس الشخص المجهول مرتين يبقى بنفس الرقم).
  // منشئ الحالة فقط (owner) يفترض أن يقدر يكشف الاسم الحقيقي — بما أن هذه
  // معاينة بدون حساب مستخدم حقيقي متصل، أضفنا مفتاح تبديل صريح يحاكي ذلك.
  const [showRealNames, setShowRealNames] = useState(false);
  const anonymousNumberByMemberId = useMemo(() => {
    const map = new Map();
    let counter = 0;
    for (const k of activeCase.contributions ?? []) {
      if (k.isAnonymous && !map.has(k.memberId)) {
        counter += 1;
        map.set(k.memberId, counter);
      }
    }
    return map;
  }, [activeCase.contributions]);
  function contributorDisplayName(k) {
    if (k.isAnonymous && !showRealNames) {
      const num = anonymousNumberByMemberId.get(k.memberId) ?? 1;
      return lang === "ar" ? `مجهول ${num}` : `Anonymous ${num}`;
    }
    return nameOf(k.memberId);
  }


  // تأثير احتفالي لحظة الوصول للهدف لأول مرة (وليس عند كل render)
  const [showConfetti, setShowConfetti] = useState(false);
  const prevGoalReachedRef = useRef(false);
  useEffect(() => {
    const wasReached = prevGoalReachedRef.current;
    prevGoalReachedRef.current = goalReached;
    if (goalReached && !wasReached) {
      setShowConfetti(true);
      const timer = setTimeout(() => setShowConfetti(false), 2200);
      return () => clearTimeout(timer);
    }
  }, [goalReached]);
  const confettiColors = ["#1F6F5C", "#C9971F", "#2563EB", "#DB2777", "#7C3AED", "#2F9E44"];

  function addContribution() {
    const amt = toMinor(contribAmount);
    if (amt <= 0) return;
    const memberId = contribMemberId ?? activeCase.members[0]?.id;
    const newContribution = { id: `k${Date.now()}`, memberId, amountMinor: amt, note: contribNote.trim(), isAnonymous: contribAnonymous };
    updateActiveCase((c) => ({ ...c, contributions: [...(c.contributions ?? []), newContribution] }));
    // ملاحظة: السجل (activity_log) دائمًا يذكر الاسم الحقيقي — هو سجل داخلي
    // للمالك، بينما الإخفاء يخص العرض العام لقائمة المساهمين فقط.
    logActivity(
      `${nameOf(memberId)} ساهم بمبلغ ${fmt(amt)} ${currency}${contribAnonymous ? " (بشكل مجهول للعرض العام)" : ""}`,
      `${nameOf(memberId)} contributed ${fmt(amt)} ${currency}${contribAnonymous ? " (shown anonymously to others)" : ""}`
    );
    setContribAmount("");
    setContribNote("");
    setContribAnonymous(false);
    setShowAddContribution(false);
  }
  function removeContribution(id) {
    updateActiveCase((c) => ({ ...c, contributions: (c.contributions ?? []).filter((k) => k.id !== id) }));
  }

  const bg = dark ? "#0D1512" : "#EFF3EE";
  const surface = dark ? "#141F1B" : "#FFFFFF";
  const border = dark ? "#223129" : "#DCE6DF";
  const textPrimary = dark ? "#EDF3EF" : "#122019";
  const textMuted = dark ? "#8FA69B" : "#5C6E64";
  const brand = theme.brand;
  const gold = theme.gold;
  const inputBg = dark ? "#0D1512" : "#F3F6F3";

  const purchasesText = () => {
    const lines = [activeCase.name, "", `${t.purchases}:`, ""];
    for (const e of activeCase.expenses) lines.push(`${e.title}: ${fmt(e.amountMinor)} (${e.payers.map((p) => nameOf(p.memberId)).join(", ")})`);
    return lines.join("\n");
  };
  const settlementText = () => {
    const lines = [activeCase.name, ""];
    if (settlement.isSettled) lines.push(t.settled);
    else for (const tr of settlement.transactions) lines.push(lang === "ar" ? `${nameOf(tr.from)} يدفع ${fmt(tr.amountMinor)} إلى ${nameOf(tr.to)}` : `${nameOf(tr.from)} pays ${fmt(tr.amountMinor)} to ${nameOf(tr.to)}`);
    return lines.join("\n");
  };
  const shoppingText = () => {
    const lines = [`${activeCase.name}: ${t.shoppingListTitle}`, ""];
    for (const it of activeCase.shoppingList) lines.push(`${it.done ? "[x]" : "[ ]"} ${lang === "en" ? (it.textEn || it.text) : it.text}`);
    return lines.join("\n");
  };
  const contributionsText = () => {
    const lines = [activeCase.name, ""];
    if (activeCase.goalAmountMinor) {
      lines.push(
        lang === "ar"
          ? `تم جمع ${fmt(totalContributedMinor)} من أصل ${fmt(activeCase.goalAmountMinor)} ${currency}`
          : `Collected ${fmt(totalContributedMinor)} of ${fmt(activeCase.goalAmountMinor)} ${currency} goal`
      );
    } else {
      lines.push(lang === "ar" ? `إجمالي المساهمات: ${fmt(totalContributedMinor)} ${currency}` : `Total contributed: ${fmt(totalContributedMinor)} ${currency}`);
    }
    lines.push("", lang === "ar" ? "المساهمون:" : "Contributors:");
    for (const k of activeCase.contributions ?? []) {
      lines.push(`${contributorDisplayName(k)}: ${fmt(k.amountMinor)} ${currency}${k.note ? ` (${k.note})` : ""}`);
    }
    return lines.join("\n");
  };
  const jamiyaText = () => {
    if (!jamiyaInfo) return "";
    const monthNames = lang === "ar" ? MONTH_NAMES_AR : MONTH_NAMES_EN;
    const lines = [
      activeCase.name,
      lang === "ar" ? `قيمة السهم: ${fmt(activeCase.jamiya.shareValueMinor)} ${currency}/شهر` : `Share value: ${fmt(activeCase.jamiya.shareValueMinor)} ${currency}/month`,
      lang === "ar" ? `الوعاء الشهري: ${fmt(jamiyaInfo.monthlyPotMinor)} ${currency}` : `Monthly pot: ${fmt(jamiyaInfo.monthlyPotMinor)} ${currency}`,
      "",
      lang === "ar" ? "جدول الاستلام:" : "Payout schedule:",
    ];
    for (const row of jamiyaInfo.schedule) {
      const who = row.recipientId ? nameOf(row.recipientId) : (lang === "ar" ? "غير محدَّد" : "Unassigned");
      lines.push(`${monthNames[row.month - 1]} ${row.year}: ${who} (${fmt(row.amountMinor)} ${currency})`);
    }
    return lines.join("\n");
  };
  const summaryText = () => [purchasesText(), "", settlementText()].join("\n\n");
  const shareTextFor = (ty) =>
    ty === "purchases" ? purchasesText()
    : ty === "settlement" ? settlementText()
    : ty === "shopping" ? shoppingText()
    : ty === "contributions" ? contributionsText()
    : ty === "jamiya" ? jamiyaText()
    : summaryText();
  function copyShareText() {
    const text = shareTextFor(shareType);
    if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  function openShareWith(ty) {
    setShareType(ty);
    setShowShare(true);
  }
  // طلب مستخدم صريح: الضغط على رمز المشاركة ينسخه تلقائيًا للحافظة
  function copyShareCode() {
    if (navigator.clipboard) navigator.clipboard.writeText(SHARE_CODE).catch(() => {});
    setShareCodeCopied(true);
    setTimeout(() => setShareCodeCopied(false), 1500);
  }

  const TabButton = ({ id, label, icon: Icon, badge }) => (
    <button onClick={() => setTab(id)} className="flex-1 flex flex-col items-center gap-1 py-2.5 relative transition-colors" style={{ color: tab === id ? brand : textMuted }}>
      <Icon size={17} />
      <span className="text-[10px] font-semibold">{label}</span>
      {tab === id && <span className="absolute bottom-0 w-8 h-[3px] rounded-full" style={{ background: brand }} />}
      {badge > 0 && <span className="absolute top-1 left-1/2 translate-x-3 -translate-y-1 w-4 h-4 rounded-full text-[9px] flex items-center justify-center text-white font-bold" style={{ background: "#E8622C" }}>{badge}</span>}
    </button>
  );

  // المقترحون: أشخاص حقيقيون من حالات أخرى موجودة فعليًا في التطبيق (وليسوا
  // بيانات وهمية) — طلب مستخدم صريح بعد أن لاحظ اقتراحات من "رحلات لا وجود
  // لها". يُجمَّعون حسب اسم الحالة التي شاركهم فيها المستخدم (نفس منطق
  // GET /api/contacts/suggested الحقيقي في الكود الفعلي — راجع PROGRESS.md).
  // يُستبعد صراحة: (أ) من هو عضو بالفعل بالحالة الحالية، (ب) من هو أصلًا
  // بقائمة الانتظار لهذه الحالة تحديدًا — طلب مستخدم صريح: "لو كان من
  // المقترحين موجود بقائمة الانتظار، خذه من قائمة الانتظار ولا تُظهره
  // كمقترح من رحلة سابقة" (تفاديًا للتكرار والالتباس بين "شخص مقترح من
  // حالة أخرى" و"نفس الشخص فعليًا ينتظر الموافقة على الانضمام لهذه الحالة).
  const suggestionGroups = useMemo(() => {
    const currentMemberIds = new Set(activeCase.members.map((m) => m.id));
    const currentPendingIds = new Set(activeCase.pending.map((p) => p.id));
    const seen = new Set();
    const groups = {};
    for (const c of cases) {
      if (c.id === activeCase.id) continue; // لا تقترح من نفس الحالة الحالية
      for (const m of c.members) {
        if (currentMemberIds.has(m.id) || currentPendingIds.has(m.id) || seen.has(m.id)) continue;
        seen.add(m.id);
        const groupLabel = lang === "en" ? c.typeEn + ": " + (c.nameEn || c.name) : `${c.type}: ${c.name}`;
        (groups[groupLabel] ??= []).push(m);
      }
    }
    return groups;
  }, [cases, activeCase.id, activeCase.members, activeCase.pending, lang]);

  /* ============================== شاشة "رحلاتي" ============================== */
  if (screen === "myCases") {
    return (
      <div dir={dir} style={{ background: bg, minHeight: "100vh", color: textPrimary, fontFamily: "'IBM Plex Sans Arabic','Tajawal',sans-serif" }}>
        <style>{`@import url('https://fonts.googleapis.com/css2?family=Almarai:wght@400;700;800&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap'); .display-font{font-family:'Almarai',sans-serif} .tabular{font-variant-numeric:tabular-nums}`}</style>
        <header style={{ background: brand }} className="text-white px-5 pt-6 pb-6 rounded-b-3xl">
          <div className="flex items-center justify-between">
            <h1 className="display-font text-2xl font-extrabold">{t.myCases}</h1>
            <button onClick={() => setLang((l) => (l === "ar" ? "en" : "ar"))} className="h-9 px-2.5 rounded-full flex items-center gap-1 text-xs font-bold" style={{ background: "rgba(255,255,255,0.15)" }}>
              <Globe size={14} /> {lang === "ar" ? "EN" : "AR"}
            </button>
          </div>
        </header>
        <main className="px-4 -mt-2 pt-6 space-y-3 pb-10">
          <button onClick={() => setShowNewCaseModal(true)} className="w-full rounded-2xl border-2 border-dashed py-4 text-sm font-bold" style={{ borderColor: border, color: brand }}>
            + {lang === "ar" ? "حالة جديدة" : "New case"}
          </button>

          {/* بحث */}
          <input value={caseSearchQuery} onChange={(e) => setCaseSearchQuery(e.target.value)}
            placeholder={lang === "ar" ? "ابحث بالاسم..." : "Search by name..."}
            className="w-full rounded-xl px-3 py-2.5 text-sm outline-none" style={{ background: surface, border: `1px solid ${border}`, color: textPrimary }} />

          {/* فرز */}
          <div>
            <p className="text-[11px] font-semibold mb-1.5" style={{ color: textMuted }}>{lang === "ar" ? "الترتيب" : "Sort by"}</p>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {[
                ["custom", lang === "ar" ? "يدوي (بالسحب)" : "Manual (drag)"],
                ["newest", lang === "ar" ? "الأحدث إنشاءً" : "Newest created"],
                ["oldest", lang === "ar" ? "الأقدم إنشاءً" : "Oldest created"],
                ["lastUsed", lang === "ar" ? "آخر استخدام" : "Last used"],
                ["nameAsc", lang === "ar" ? "الاسم (أبجديًا)" : "Name (A-Z)"],
                ["amountDesc", lang === "ar" ? "الأعلى مبلغًا" : "Highest amount"],
              ].map(([id, label]) => (
                <button key={id} onClick={() => setCaseSortBy(id)} className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold"
                  style={caseSortBy === id ? { background: brand, color: "white" } : { background: surface, color: textPrimary, border: `1px solid ${border}` }}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* تصفية حسب النوع */}
          <div>
            <p className="text-[11px] font-semibold mb-1.5" style={{ color: textMuted }}>{lang === "ar" ? "النوع" : "Type"}</p>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {[
                ["all", lang === "ar" ? "الكل" : "All"],
                ["trip", lang === "ar" ? "رحلات وما شابه" : "Trips & similar"],
                ["donation", lang === "ar" ? "تبرعات" : "Donations"],
                ["gift", lang === "ar" ? "هدايا" : "Gifts"],
                ["jamiya", lang === "ar" ? "جمعيات" : "Jam'iyas"],
              ].map(([id, label]) => (
                <button key={id} onClick={() => setCaseTypeFilter(id)} className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold"
                  style={caseTypeFilter === id ? { background: brand, color: "white" } : { background: surface, color: textPrimary, border: `1px solid ${border}` }}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* تصفية حسب الحالة */}
          <div className="flex gap-1.5">
            {[
              ["all", lang === "ar" ? "الكل" : "All"],
              ["active", lang === "ar" ? "نشطة" : "Active"],
              ["closed", lang === "ar" ? "مغلقة" : "Closed"],
            ].map(([id, label]) => (
              <button key={id} onClick={() => setCaseStatusFilter(id)} className="flex-1 rounded-xl py-2 text-xs font-semibold"
                style={caseStatusFilter === id ? { background: brand, color: "white" } : { background: surface, color: textPrimary, border: `1px solid ${border}` }}>
                {label}
              </button>
            ))}
          </div>

          {caseSortBy === "custom" ? (
            <p className="text-[11px] flex items-center gap-1" style={{ color: textMuted }}>
              <GripVertical size={11} /> {lang === "ar" ? "اضغط مطوّلًا واسحب أي حالة لأعلى أو أسفل لإعادة ترتيبها" : "Press and hold, then drag any case up or down to reorder"}
            </p>
          ) : (
            <p className="text-[11px]" style={{ color: textMuted }}>
              {lang === "ar" ? "السحب لإعادة الترتيب متاح فقط بوضع «يدوي»." : "Drag-to-reorder is only available in 'Manual' sort mode."}
            </p>
          )}

          {displayedCases.length === 0 && (
            <p className="text-sm text-center py-8" style={{ color: textMuted }}>{lang === "ar" ? "لا توجد حالات مطابقة" : "No matching cases"}</p>
          )}

          <div ref={myCasesListRef} className="space-y-3">
            {displayedCases.map((c) => {
              const isTrip = c.caseType === "trip";
              const s = isTrip ? computeSettlement(c.members, c.expenses) : null;
              const contribTotal = !isTrip ? (c.contributions ?? []).reduce((sum, k) => sum + k.amountMinor, 0) : 0;
              const displayTotal = isTrip ? s.totalExpensesMinor : contribTotal;
              const displayColor = isTrip ? (s.isSettled ? "#2F9E44" : gold) : brand;
              const typeLabel = lang === "en" ? c.typeEn : c.type;
              const isDraggingThis = casesDrag.draggingId === c.id;
              const dragEnabled = caseSortBy === "custom";
              return (
                <div key={c.id} data-drag-id={c.id}
                  onPointerDown={dragEnabled ? (e) => casesDrag.handlePointerDown(e, c.id) : undefined}
                  onPointerMove={dragEnabled ? casesDrag.handlePointerMove : undefined}
                  onPointerUp={dragEnabled ? (e) => casesDrag.handlePointerUp(e, c.id) : undefined}
                  onPointerCancel={dragEnabled ? casesDrag.handlePointerCancel : undefined}
                  onClick={!dragEnabled ? () => { setCases((prev) => prev.map((x) => (x.id === c.id ? { ...x, lastAccessedAt: Date.now() } : x))); setActiveCaseId(c.id); setScreen("dashboard"); setTab("dashboard"); } : undefined}
                  onContextMenu={(e) => e.preventDefault()}
                  style={{
                    background: surface, borderColor: border,
                    touchAction: dragEnabled && isDraggingThis ? "none" : "pan-y",
                    opacity: isDraggingThis ? 0.7 : 1,
                    outline: isDraggingThis ? `2px dashed ${gold}` : "none",
                    outlineOffset: "2px",
                    WebkitTouchCallout: "none",
                    WebkitUserSelect: "none",
                    userSelect: "none",
                  }}
                  className={`w-full text-right rounded-2xl border p-4 flex items-center justify-between shadow-sm ${dragEnabled ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}`}>
                  <div className="pointer-events-none">
                    <div className="text-sm font-bold flex items-center gap-2">
                      {c.name}
                      <span className="text-[10px] rounded-full px-2 py-0.5" style={{ background: inputBg, color: textMuted }}>{typeLabel}</span>
                      {c.status === "closed" && <span className="text-[10px] rounded-full px-2 py-0.5" style={{ background: inputBg, color: textMuted }}>{lang === "ar" ? "مغلقة" : "Closed"}</span>}
                    </div>
                    <div className="text-xs mt-1" style={{ color: textMuted }}>{t.createdOn} {formatDate(c.createdAt, lang)} · {c.members.length} {t.members}</div>
                  </div>
                  <div className="tabular font-bold text-sm pointer-events-none" style={{ color: displayColor }}>{fmt(displayTotal)} {currency}</div>
                </div>
              );
            })}
          </div>
        </main>
        <footer className="text-center py-6">
          <button onClick={() => setShowAboutModal(true)} className="text-[11px]" style={{ color: textMuted }}>
            {lang === "ar" ? "جميع الحقوق محفوظة لشركة Orjowan.com" : "All rights reserved to Orjowan.com"}
          </button>
        </footer>
        {showNewCaseModal && <NewCaseModal t={t} lang={lang} dark={dark} surface={surface} border={border} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} brand={brand} gold={gold} currency={currency} onClose={() => setShowNewCaseModal(false)} onCreate={createNewCase} />}
        {showAboutModal && <AboutModal lang={lang} dark={dark} surface={surface} border={border} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} brand={brand} onClose={() => setShowAboutModal(false)} />}
      </div>
    );
  }

  /* ============================== شاشة لوحة الحالة ============================== */
  return (
    <div dir={dir} style={{ background: bg, minHeight: "100vh", color: textPrimary, fontFamily: "'IBM Plex Sans Arabic','Tajawal',sans-serif" }} className="pb-16">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Almarai:wght@400;700;800&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap');
        .display-font { font-family: 'Almarai', sans-serif; }
        .tabular { font-variant-numeric: tabular-nums; }
        .confetti-piece {
          position: absolute;
          top: -10px;
          width: 8px;
          height: 8px;
          border-radius: 2px;
          opacity: 0.9;
          animation: confetti-fall 1.8s ease-in forwards;
        }
        @keyframes confetti-fall {
          0% { transform: translateY(0) rotate(0deg); opacity: 1; }
          100% { transform: translateY(140px) rotate(540deg); opacity: 0; }
        }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .year-reel-item { transition: transform 220ms cubic-bezier(0.34, 1.3, 0.64, 1), color 220ms ease, opacity 220ms ease, font-weight 220ms ease; }
      `}</style>

      <header style={{ background: brand }} className="text-white px-5 pt-6 pb-8 rounded-b-3xl relative overflow-hidden">
        <div className="absolute -left-8 -top-10 w-40 h-40 rounded-full" style={{ background: "rgba(255,255,255,0.06)" }} />
        <div className="absolute -right-6 top-6 w-24 h-24 rounded-full" style={{ background: "rgba(255,255,255,0.05)" }} />
        <div className="flex items-center justify-between relative gap-2">
          <button onClick={() => setScreen("myCases")} className="h-9 px-3 rounded-full flex items-center gap-1 text-xs font-bold shrink truncate min-w-0" style={{ background: "rgba(255,255,255,0.15)" }}>
            {dir === "rtl" ? <ChevronRight size={16} className="shrink-0" /> : <ChevronLeft size={16} className="shrink-0" />}
            <span className="truncate">{t.myCases}</span>
          </button>
          <div className="flex items-center gap-2 shrink-0">
            <button onClick={() => setLang((l) => (l === "ar" ? "en" : "ar"))} className="h-9 px-2.5 rounded-full flex items-center gap-1 text-xs font-bold shrink-0" style={{ background: "rgba(255,255,255,0.15)" }}>
              <Globe size={14} /> {lang === "ar" ? "EN" : "AR"}
            </button>
            <button onClick={() => setDark((d) => !d)} className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "rgba(255,255,255,0.15)" }}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
            <div className="relative shrink-0">
              <button onClick={(e) => {
                  if (!showCaseMenu) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const menuWidth = 220;
                    let x = dir === "rtl" ? rect.left : rect.right - menuWidth;
                    x = Math.max(8, Math.min(x, window.innerWidth - menuWidth - 8));
                    setCaseMenuPos({ x, y: rect.bottom + 6 });
                  }
                  setShowCaseMenu((v) => !v);
                }} className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "rgba(255,255,255,0.15)" }} aria-label={lang === "ar" ? "خيارات الحالة" : "Case options"}>
                <MoreVertical size={18} />
              </button>
            </div>
          </div>
        </div>
        <div className="relative mt-2">
          <h1 className="display-font text-2xl font-extrabold flex items-center gap-2">
            {activeCase.name}
            {activeCase.status === "closed" && (
              <span className="text-[10px] font-semibold rounded-full px-2 py-0.5" style={{ background: "rgba(255,255,255,0.2)" }}>
                {lang === "ar" ? "مغلقة" : "Closed"}
              </span>
            )}
          </h1>
          <p className="text-xs opacity-75 mt-0.5">{t.createdOn} {formatDate(activeCase.createdAt, lang)}</p>
        </div>
        <div className="flex items-center gap-3 mt-4 relative">
          <button onClick={copyShareCode} className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm active:opacity-75" style={{ background: "rgba(255,255,255,0.15)" }}>
            <span className="opacity-75">{t.shareCode}</span>
            <span className="font-bold tracking-wider" style={{ color: "#FDE9A8" }}>{SHARE_CODE}</span>
            {shareCodeCopied ? <Check size={13} /> : <Copy size={12} className="opacity-60" />}
          </button>
          <div className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm" style={{ background: "rgba(255,255,255,0.15)" }}>
            <Wallet size={14} />
            <span className="tabular font-semibold">
              {fmt(activeCase.caseType === "trip" ? settlement.totalExpensesMinor : activeCase.caseType === "jamiya" ? (jamiyaInfo?.monthlyPotMinor ?? 0) : totalContributedMinor)} {currency}
              {activeCase.caseType === "jamiya" && <span className="opacity-70"> / {lang === "ar" ? "شهريًا" : "mo"}</span>}
            </span>
          </div>
          <button onClick={() => openShareWith(activeCase.caseType === "trip" ? "summary" : activeCase.caseType === "jamiya" ? "jamiya" : "contributions")} className="w-9 h-9 rounded-full flex items-center justify-center mr-auto" style={{ background: "rgba(255,255,255,0.15)" }}><Share2 size={16} /></button>
        </div>
      </header>

      <div className="sticky top-0 z-30 flex mx-4 -mt-4 mb-4 rounded-2xl border shadow-sm" style={{ background: surface, borderColor: border }}>
        <TabButton id="dashboard" label={t.tabDashboard} icon={Wallet} />
        <TabButton id="requests" label={t.tabRequests} icon={UserCheck} badge={activeCase.pending.length} />
        {activeCase.caseType === "trip" || activeCase.caseType === "gift" ? <TabButton id="shopping" label={t.tabShopping} icon={ListChecks} /> : null}
        <TabButton id="activity" label={t.tabActivity} icon={Clock} />
      </div>

      <main className="px-4 space-y-5">
        {tab === "dashboard" && (
          <>
            <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-1.5" style={{ color: textMuted }}>
                  <Users size={16} /><h2 className="text-sm font-semibold">{t.members} ({activeCase.members.length})</h2>
                </div>
                <button onClick={() => setShowAddMember((s) => !s)} className="text-xs font-semibold flex items-center gap-1" style={{ color: brand }}><Plus size={14} /> {t.add}</button>
              </div>
              <p className="text-[10px] mb-2 flex items-center gap-1" style={{ color: textMuted }}><GripVertical size={11} /> {t.dragHint}</p>

              <div ref={membersContainerRef} className="flex gap-3 overflow-x-auto pb-1">
                {activeCase.members.map((m, idx) => {
                  const draggingIndex = draggingId ? activeCase.members.findIndex((x) => x.id === draggingId) : -1;
                  const isDraggingThis = draggingId === m.id;
                  const isNeighbor = draggingIndex !== -1 && (idx === draggingIndex - 1 || idx === draggingIndex + 1);
                  const borderStyle = isDraggingThis
                    ? { outline: `2px dashed ${gold}`, outlineOffset: "3px" }
                    : isNeighbor
                      ? { outline: `2px dashed ${brand}`, outlineOffset: "3px", opacity: 0.85 }
                      : memberPendingRemoval === m.id
                        ? { outline: "2px solid #E8622C", outlineOffset: "2px" }
                        : { outline: "none" };
                  return (
                    <div key={m.id} data-drag-id={m.id}
                      onPointerDown={(e) => memberCircleDrag.handlePointerDown(e, m.id)}
                      onPointerMove={memberCircleDrag.handlePointerMove}
                      onPointerUp={(e) => memberCircleDrag.handlePointerUp(e, m.id)}
                      onPointerCancel={memberCircleDrag.handlePointerCancel}
                      onContextMenu={(e) => e.preventDefault()}
                      style={{
                        touchAction: isDraggingThis ? "none" : "pan-x",
                        opacity: isDraggingThis ? 0.75 : 1,
                        WebkitTouchCallout: "none",
                        WebkitUserSelect: "none",
                        userSelect: "none",
                      }}
                      className="flex flex-col items-center gap-1 shrink-0 w-14 select-none cursor-grab active:cursor-grabbing">
                      <div className="w-10 h-10 rounded-full flex items-center justify-center text-white text-sm font-bold pointer-events-none transition-transform"
                        style={{ background: AVATAR_BG[idx % AVATAR_BG.length], ...borderStyle, transform: isDraggingThis ? "scale(1.1)" : "scale(1)" }}>
                        {(lang === "en" ? m.nameEn : m.name).charAt(0)}
                      </div>
                      <span className="text-[11px] truncate w-full text-center pointer-events-none" style={{ color: textMuted }}>{lang === "en" ? m.nameEn : m.name}</span>
                    </div>
                  );
                })}
              </div>

              {memberPendingRemoval && (
                <div className="mt-3 rounded-xl p-3" style={{ background: inputBg }}>
                  {renamingMemberId === memberPendingRemoval ? (
                    <>
                      <label className="text-[11px] font-semibold" style={{ color: textMuted }}>{lang === "ar" ? "الاسم الجديد" : "New name"}</label>
                      <input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} autoFocus onKeyDown={(e) => e.key === "Enter" && saveRename()}
                        className="w-full mt-1 mb-2 rounded-lg px-3 py-2 text-sm outline-none" style={{ background: surface, border: `1px solid ${border}`, color: textPrimary }} />
                      <div className="flex gap-2">
                        <button onClick={saveRename} className="flex-1 rounded-lg py-2 text-xs font-bold text-white" style={{ background: brand }}>{lang === "ar" ? "حفظ" : "Save"}</button>
                        <button onClick={() => setRenamingMemberId(null)} className="flex-1 rounded-lg py-2 text-xs font-semibold" style={{ background: surface, color: textPrimary }}>{t.cancel}</button>
                      </div>
                    </>
                  ) : confirmingRemoval ? (
                    <>
                      <p className="text-xs font-semibold mb-2" style={{ color: "#C24A1B" }}>
                        {t.removeConfirmQ} {nameOf(memberPendingRemoval)} {t.fromTripQ}
                      </p>
                      <div className="flex gap-2">
                        <button onClick={() => confirmRemoveMember(memberPendingRemoval)} className="flex-1 rounded-lg py-2 text-xs font-bold text-white" style={{ background: "#C24A1B" }}>{t.confirmRemove}</button>
                        <button onClick={() => setConfirmingRemoval(false)} className="flex-1 rounded-lg py-2 text-xs font-semibold" style={{ background: surface, color: textPrimary }}>{t.cancel}</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-semibold mb-1" style={{ color: textPrimary }}>{nameOf(memberPendingRemoval)}</p>
                      <p className="text-[10px] mb-2" style={{ color: textMuted }}>
                        {lang === "ar" ? "💡 اضغط دائرة هذا المشارك مرة أخرى لإلغاء هذه القائمة." : "💡 Tap this participant's circle again to cancel this menu."}
                      </p>
                      <div className="flex gap-2">
                        <button onClick={() => startRename(memberPendingRemoval)} className="flex-1 flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold" style={{ background: surface, color: textPrimary, border: `1px solid ${border}` }}>
                          <Pencil size={12} /> {lang === "ar" ? "تعديل الاسم" : "Edit name"}
                        </button>
                        <button onClick={() => setConfirmingRemoval(true)} className="flex-1 flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold" style={{ background: dark ? "#2A1712" : "#FCE4D6", color: "#C24A1B" }}>
                          <UserMinus size={12} /> {lang === "ar" ? "إزالة" : "Remove"}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {showAddMember && (
                <div className="mt-3 space-y-3">
                  {Object.keys(suggestionGroups).length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold mb-1.5" style={{ color: textMuted }}>{t.suggestedContacts}</p>
                      {Object.entries(suggestionGroups).map(([group, contacts]) => (
                        <div key={group} className="mb-2">
                          <p className="text-[10px] mb-1" style={{ color: textMuted }}>{group}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {contacts.map((k) => (
                              <button key={k.id} onClick={() => addKnownContact(k)} className="rounded-full px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1"
                                style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
                                <Plus size={10} /> {lang === "en" ? k.nameEn : k.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                      <p className="text-[10px] mt-1" style={{ color: textMuted }}>{t.orTypeNew}</p>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input value={newMemberName} onChange={(e) => { setNewMemberName(e.target.value); setAddMemberError(null); }} onKeyDown={(e) => e.key === "Enter" && addMemberByName(newMemberName)} placeholder={t.members}
                      className="flex-1 rounded-lg px-3 py-2 text-sm outline-none" style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }} />
                    <button onClick={() => addMemberByName(newMemberName)} className="rounded-lg px-3 text-white text-sm font-semibold" style={{ background: brand }}>{t.add}</button>
                  </div>
                  {addMemberError && (
                    <p className="text-[11px] font-semibold" style={{ color: "#C24A1B" }}>{addMemberError}</p>
                  )}
                </div>
              )}
            </section>

            {activeCase.caseType === "trip" ? (
              <>
                <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
                  <h2 className="text-sm font-semibold mb-3 flex items-center" style={{ color: textMuted }}>
                    {t.settlementLive}
                    <HelpTip id="share-meaning" activeId={activeTooltip?.id} onToggle={toggleTooltip}
                      text={lang === "ar" ? "«حصته» هو المبلغ الذي يفترض أن يدفعه كل شخص من إجمالي المصروفات المشترك فيها، بغض النظر عمّا دفعه فعليًا." : "'Share' is the amount each person is expected to pay from the shared expenses, regardless of what they actually paid."} />
                  </h2>
                  <div className="space-y-3">
                    {settlement.balances.map((b) => {
                      const isZero = Math.abs(b.balance) < 1;
                      const isCredit = b.balance > 0;
                      const color = isZero ? textMuted : isCredit ? "#2F9E44" : "#E8622C";
                      return (
                        <div key={b.memberId} className="flex items-center gap-3">
                          <BalanceGauge balance={b.balance} maxAbs={maxAbsBalance} dark={dark} />
                          <div className="flex-1">
                            <div className="text-sm font-semibold">{nameOf(b.memberId)}</div>
                            <div className="text-xs tabular" style={{ color: textMuted }}>
                              {t.paid} {fmt(b.paid)} · {t.share} {fmt(b.share)}
                            </div>
                          </div>
                          <div className="text-left">
                            <div className="tabular font-bold" style={{ color }}>{fmt(Math.abs(b.balance))} {currency}</div>
                            <div className="text-[11px] font-medium" style={{ color }}>{isZero ? t.balanced : isCredit ? t.owed : t.owes}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
                  <h2 className="text-sm font-semibold mb-3" style={{ color: textMuted }}>{t.paymentPlan}</h2>
                  {settlement.isSettled ? (
                    <div className="flex items-center gap-2 py-3 justify-center rounded-xl" style={{ background: dark ? "#10241C" : "#EAF7EE", color: "#2F9E44" }}>
                      <Check size={16} /><span className="text-sm font-bold">{t.settled}</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {settlement.transactions.map((tr, i) => (
                        <div key={i} className="rounded-xl px-3 py-2 text-sm" style={{ background: inputBg }}>
                          <b>{nameOf(tr.from)}</b> {lang === "ar" ? "يدفع" : "pays"}{" "}
                          <b className="tabular" style={{ color: gold }}>{fmt(tr.amountMinor)} {currency}</b>{" "}
                          {lang === "ar" ? "إلى" : "to"} <b>{nameOf(tr.to)}</b>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-1.5" style={{ color: textMuted }}><Receipt size={16} /><h2 className="text-sm font-semibold">{t.expenses} ({activeCase.expenses.length})</h2></div>
                    {activeCase.status === "active" && (
                      <button onClick={() => setShowAddExpense(true)} className="flex items-center gap-1 text-xs font-bold text-white rounded-lg px-3 py-1.5" style={{ background: brand }}><Plus size={14} /> {t.addExpense}</button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {activeCase.expenses.length === 0 && (
                      <div className="flex flex-col items-center gap-2 py-6">
                        <Receipt size={28} style={{ color: textMuted, opacity: 0.4 }} />
                        <p className="text-sm text-center" style={{ color: textMuted }}>{t.noExpenses}</p>
                      </div>
                    )}
                    {[...activeCase.expenses].reverse().map((e) => (
                      <div key={e.id} className="flex items-center justify-between rounded-xl px-3 py-2.5" style={{ background: inputBg }}>
                        <div>
                          <div className="text-sm font-semibold">{e.title}</div>
                          <div className="text-[11px]" style={{ color: textMuted }}>
                            {e.payers.map((p) => nameOf(p.memberId)).join(", ")}
                            {" · "}
                            {e.beneficiaryMode === "all" ? t.everyone : t.specific}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="tabular font-bold text-sm">{fmt(e.amountMinor)} {currency}</span>
                          <button onClick={() => removeExpense(e.id)} className="w-6 h-6 rounded-full flex items-center justify-center" style={{ color: "#E8622C" }}><X size={14} /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            ) : activeCase.caseType === "jamiya" ? (
              <JamiyaDashboard
                activeCase={activeCase} lang={lang} currency={currency} dark={dark}
                surface={surface} border={border} textPrimary={textPrimary} textMuted={textMuted}
                inputBg={inputBg} brand={brand} gold={gold} nameOf={nameOf}
                updateActiveCase={updateActiveCase} logActivity={logActivity}
              />
            ) : (
              <>
                <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 relative overflow-hidden">
                  {showConfetti && (
                    <div className="absolute inset-0 pointer-events-none z-10">
                      {Array.from({ length: 16 }).map((_, i) => (
                        <span key={i} className="confetti-piece" style={{
                          left: `${(i * 6.2) % 100}%`,
                          background: confettiColors[i % confettiColors.length],
                          animationDelay: `${(i % 5) * 90}ms`,
                        }} />
                      ))}
                    </div>
                  )}
                  <h2 className="text-sm font-semibold mb-3" style={{ color: textMuted }}>
                    {activeCase.caseType === "donation" ? (lang === "ar" ? "إجمالي التبرعات" : "Total donated") : (lang === "ar" ? "إجمالي المساهمات" : "Total contributed")}
                  </h2>
                  <div className="tabular text-3xl font-extrabold" style={{ color: brand }}>{fmt(totalContributedMinor)} {currency}</div>
                  {activeCase.goalAmountMinor ? (
                    <>
                      <div className="mt-3 h-2.5 rounded-full overflow-hidden" style={{ background: inputBg }}>
                        <div className="h-full rounded-full" style={{ background: goalReached ? "#2F9E44" : brand, width: `${Math.min(100, (totalContributedMinor / activeCase.goalAmountMinor) * 100)}%`, transition: "width 400ms ease, background 400ms ease" }} />
                      </div>
                      {!goalReached ? (
                        <p className="text-xs mt-1.5 tabular" style={{ color: textMuted }}>
                          {lang === "ar"
                            ? `${fmt(totalContributedMinor)} من أصل ${fmt(activeCase.goalAmountMinor)} ${currency} (${Math.round((totalContributedMinor / activeCase.goalAmountMinor) * 100)}٪)`
                            : `${fmt(totalContributedMinor)} of ${fmt(activeCase.goalAmountMinor)} ${currency} goal (${Math.round((totalContributedMinor / activeCase.goalAmountMinor) * 100)}%)`}
                        </p>
                      ) : (
                        <div className="mt-3 rounded-xl p-3 flex items-start gap-2" style={{ background: dark ? "#10241C" : "#EAF7EE" }}>
                          <PartyPopper size={18} style={{ color: "#2F9E44" }} className="shrink-0 mt-0.5" />
                          <div>
                            <p className="text-sm font-bold" style={{ color: "#1F7A33" }}>
                              {lang === "ar" ? `اكتمل المبلغ! تم جمع ${fmt(totalContributedMinor)} ${currency}` : `Goal reached! Collected ${fmt(totalContributedMinor)} ${currency}`}
                            </p>
                            {overageMinor > 0 && (
                              <p className="text-xs mt-0.5 tabular" style={{ color: "#1F7A33" }}>
                                {lang === "ar" ? `بزيادة ${fmt(overageMinor)} ${currency} عن المبلغ المطلوب (${fmt(activeCase.goalAmountMinor)} ${currency})` : `${fmt(overageMinor)} ${currency} over the ${fmt(activeCase.goalAmountMinor)} ${currency} goal`}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-xs mt-1.5" style={{ color: textMuted }}>{lang === "ar" ? "لا يوجد مبلغ مستهدف محدَّد لهذه الحالة" : "No goal amount set for this case"}</p>
                  )}
                </section>

                <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-1">
                    <h2 className="text-sm font-semibold" style={{ color: textMuted }}>{lang === "ar" ? "المساهمون" : "Contributors"} ({(activeCase.contributions ?? []).length})</h2>
                    {activeCase.status === "active" && (
                      <button onClick={() => setShowAddContribution(true)} className="flex items-center gap-1 text-xs font-bold text-white rounded-lg px-3 py-1.5" style={{ background: brand }}>
                        <Plus size={14} /> {lang === "ar" ? "أضف مساهمة" : "Add contribution"}
                      </button>
                    )}
                  </div>
                  {anonymousNumberByMemberId.size > 0 && (
                    <button onClick={() => setShowRealNames((v) => !v)} className="flex items-center gap-1.5 text-[11px] font-semibold mb-3" style={{ color: brand }}>
                      {showRealNames ? <EyeOff size={12} /> : <Eye size={12} />}
                      {lang === "ar"
                        ? showRealNames ? "أنت صاحب الحالة — إخفاء الأسماء الحقيقية" : "أنت صاحب الحالة؟ اعرض الأسماء الحقيقية للمجهولين"
                        : showRealNames ? "You're the owner — hide real names" : "Are you the owner? Reveal anonymous donors' real names"}
                    </button>
                  )}
                  <div className="space-y-2 mt-2">
                    {contributionsWithOverageFlag.length === 0 && (
                      <div className="flex flex-col items-center gap-2 py-6">
                        <Coffee size={28} style={{ color: textMuted, opacity: 0.4 }} />
                        <p className="text-sm text-center" style={{ color: textMuted }}>{lang === "ar" ? "لا توجد مساهمات بعد" : "No contributions yet"}</p>
                      </div>
                    )}
                    {[...contributionsWithOverageFlag].reverse().map((k) => (
                      <div key={k.id} className="rounded-xl px-3 py-2.5" style={{ background: inputBg }}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0" style={{ background: k.isAnonymous && !showRealNames ? textMuted : AVATAR_BG[Math.max(0, activeCase.members.findIndex((m) => m.id === k.memberId)) % AVATAR_BG.length] }}>
                              {k.isAnonymous && !showRealNames ? "?" : nameOf(k.memberId).charAt(0)}
                            </div>
                            <div>
                              <div className="text-sm font-semibold" style={{ color: k.isExtra ? gold : textPrimary }}>
                                {contributorDisplayName(k)} {k.isExtra && <span className="text-[10px] font-bold">({lang === "ar" ? "زيادة" : "extra"})</span>}
                              </div>
                              {k.note && <div className="text-[11px]" style={{ color: textMuted }}>{k.note}</div>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="tabular font-bold text-sm" style={{ color: k.isExtra ? gold : brand }}>{fmt(k.amountMinor)} {currency}</span>
                            <button onClick={() => removeContribution(k.id)} className="w-6 h-6 rounded-full flex items-center justify-center" style={{ color: "#E8622C" }}><X size={14} /></button>
                          </div>
                        </div>
                        {k.isExtra && (
                          <p className="text-[11px] mt-1.5 tabular" style={{ color: gold }}>
                            {k.crossesGoal
                              ? (lang === "ar"
                                  ? `أكمل المبلغ المطلوب بـ ${fmt(k.completingPortion)} ${currency}، وزاد بمقدار ${fmt(k.extraPortion)} ${currency}`
                                  : `Completed the goal with ${fmt(k.completingPortion)} ${currency}, and added ${fmt(k.extraPortion)} ${currency} extra`)
                              : (lang === "ar"
                                  ? `مساهمة كاملة بعد اكتمال المبلغ المطلوب مسبقًا`
                                  : `Full contribution added after the goal was already reached`)}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}
          </>
        )}

        {tab === "requests" && (
          <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
            <h2 className="text-sm font-semibold mb-3" style={{ color: textMuted }}>{t.pendingRequests}</h2>
            {activeCase.pending.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-6">
                <UserCheck size={28} style={{ color: textMuted, opacity: 0.4 }} />
                <p className="text-sm text-center" style={{ color: textMuted }}>{t.noRequests}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {activeCase.pending.map((p, pIdx) => {
                  const pName = lang === "en" ? p.nameEn || p.name : p.name;
                  return (
                    <div key={p.id} className="flex items-center justify-between rounded-xl px-3 py-2.5" style={{ background: inputBg }}>
                      <div className="flex items-center gap-2">
                        <div className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-bold" style={{ background: AVATAR_BG[(activeCase.members.length + pIdx) % AVATAR_BG.length] }}>{pName.charAt(0)}</div>
                        <span className="text-sm font-semibold">{pName} {t.wantsToJoin}</span>
                      </div>
                      <div className="flex gap-1.5">
                        <button onClick={() => approveRequest(p)} className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: dark ? "#10241C" : "#DCF5E3", color: "#1F7A33" }}><Check size={15} /></button>
                        <button onClick={() => rejectRequest(p)} className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: dark ? "#2A1712" : "#FCE4D6", color: "#C24A1B" }}><X size={15} /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {tab === "shopping" && (activeCase.caseType === "trip" || activeCase.caseType === "gift") && (
          <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-sm font-semibold flex items-center" style={{ color: textMuted }}>
                {t.shoppingListTitle}
                <HelpTip id="shopping-help" activeId={activeTooltip?.id} onToggle={toggleTooltip} text={t.shoppingListHelp} />
              </h2>
              <button onClick={() => openShareWith("shopping")} className="flex items-center gap-1 text-xs font-semibold" style={{ color: brand }}><Share2 size={13} /> {t.share_}</button>
            </div>
            <div className="space-y-2 mb-3 mt-2">
              {activeCase.shoppingList.map((it) => (
                <div key={it.id} className="flex items-center gap-2 rounded-xl px-3 py-2" style={{ background: inputBg }}>
                  <button onClick={() => toggleShoppingItem(it.id)} className="w-5 h-5 rounded-md flex items-center justify-center shrink-0"
                    style={{ background: it.done ? brand : "transparent", border: `1.5px solid ${it.done ? brand : border}` }}>
                    {it.done && <Check size={12} color="white" />}
                  </button>
                  <span className={`flex-1 text-sm ${it.done ? "line-through opacity-50" : ""}`}>{lang === "en" ? (it.textEn || it.text) : it.text}</span>
                  <button onClick={() => removeShoppingItem(it.id)} className="opacity-50 hover:opacity-100"><X size={14} /></button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input value={newItemText} onChange={(e) => setNewItemText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addShoppingItem()} placeholder={t.addItem}
                className="flex-1 rounded-lg px-3 py-2 text-sm outline-none" style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }} />
              <button onClick={addShoppingItem} className="rounded-lg px-3 text-white text-sm font-semibold" style={{ background: brand }}>{t.add}</button>
            </div>
          </section>
        )}

        {tab === "activity" && (
          <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
            <h2 className="text-sm font-semibold mb-3" style={{ color: textMuted }}>{t.activityLog}</h2>
            <div className="space-y-3">
              {activeCase.activity.map((a) => (
                <div key={a.id} className="flex items-start gap-3">
                  <div className="w-2 h-2 rounded-full mt-1.5 shrink-0" style={{ background: brand }} />
                  <div className="flex-1"><p className="text-sm">{lang === "en" ? (a.textEn || a.text) : a.text}</p><p className="text-[11px]" style={{ color: textMuted }}>{timeAgo(a.ts, lang)}</p></div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="text-center py-6">
        <button onClick={() => setShowAboutModal(true)} className="text-[11px]" style={{ color: textMuted }}>
          {lang === "ar" ? "جميع الحقوق محفوظة لشركة Orjowan.com" : "All rights reserved to Orjowan.com"}
        </button>
      </footer>

      {/* نافذة إضافة مصروف — دافع واحد أو أكثر */}
      {showAddExpense && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.45)" }} onClick={resetExpenseForm}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: surface }} className="w-full max-w-md rounded-t-3xl p-5 pb-7 max-h-[90vh] overflow-y-auto">
            <div className="w-10 h-1.5 rounded-full mx-auto mb-4" style={{ background: border }} />
            <h3 className="display-font text-lg font-bold mb-4">{t.addExpense}</h3>

            <label className="text-xs font-semibold" style={{ color: textMuted }}>{t.whatWasBought}</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full mt-1 mb-3 rounded-xl px-3 py-2.5 text-sm outline-none" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }} />

            <label className="text-xs font-semibold" style={{ color: textMuted }}>{t.whoPaid}</label>
            <p className="text-[10px] mb-2" style={{ color: textMuted }}>{t.markedPaidOnBehalf}</p>
            <div className="space-y-2 mb-1">
              {payerRows.map((row, idx) => (
                <div key={idx} className="flex gap-2 items-center">
                  <select value={row.memberId} onChange={(e) => updatePayerRow(idx, "memberId", e.target.value)}
                    className="flex-1 rounded-lg px-2 py-2 text-sm outline-none" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }}>
                    {activeCase.members.map((m) => <option key={m.id} value={m.id}>{lang === "en" ? m.nameEn : m.name}</option>)}
                  </select>
                  <input value={row.amount} onChange={(e) => updatePayerRow(idx, "amount", e.target.value)} type="number" step="0.001" placeholder="0.000"
                    className="w-24 rounded-lg px-2 py-2 text-sm outline-none tabular" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }} />
                  {payerRows.length > 1 && <button onClick={() => removePayerRow(idx)} className="opacity-60 hover:opacity-100"><X size={16} /></button>}
                </div>
              ))}
            </div>
            <button onClick={addPayerRow} className="text-xs font-semibold mb-1" style={{ color: brand }}>{t.addPayer}</button>
            <p className="text-[11px] mb-3 tabular" style={{ color: textMuted }}>{t.remaining}: {fmt(totalAmountMinor)} {currency}</p>

            <label className="text-xs font-semibold" style={{ color: textMuted }}>{t.forWhom}</label>
            <div className="flex gap-2 mt-1 mb-3">
              <button onClick={() => setBenMode("all")} className="flex-1 rounded-xl py-2 text-sm font-semibold" style={benMode === "all" ? { background: brand, color: "white" } : { background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>{t.everyone}</button>
              <button onClick={() => setBenMode("specific")} className="flex-1 rounded-xl py-2 text-sm font-semibold" style={benMode === "specific" ? { background: brand, color: "white" } : { background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>{t.specific}</button>
            </div>
            {benMode === "specific" && (
              <div className="flex flex-wrap gap-2 mb-3">
                {activeCase.members.map((m) => {
                  const active = selectedBens.includes(m.id);
                  return <button key={m.id} onClick={() => setSelectedBens((prev) => active ? prev.filter((id) => id !== m.id) : [...prev, m.id])} className="rounded-full px-3 py-1.5 text-xs font-semibold" style={active ? { background: gold, color: "white" } : { background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>{lang === "en" ? m.nameEn : m.name}</button>;
                })}
              </div>
            )}
            <div className="flex gap-2 mt-4">
              <button onClick={addExpense} className="flex-1 rounded-xl py-3 text-sm font-bold text-white transition-transform active:scale-95" style={{ background: brand }}>{t.saveExpense}</button>
              <button onClick={resetExpenseForm} className="flex-1 rounded-xl py-3 text-sm font-semibold" style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>{t.cancel}</button>
            </div>
          </div>
        </div>
      )}

      {/* نافذة إضافة مساهمة (تبرع/هدية) */}
      {showAddContribution && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.45)" }} onClick={() => setShowAddContribution(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: surface }} className="w-full max-w-md rounded-t-3xl p-5 pb-7">
            <div className="w-10 h-1.5 rounded-full mx-auto mb-4" style={{ background: border }} />
            <h3 className="display-font text-lg font-bold mb-4">{lang === "ar" ? "أضف مساهمة" : "Add contribution"}</h3>

            <label className="text-xs font-semibold" style={{ color: textMuted }}>{lang === "ar" ? "من ساهم؟" : "Who contributed?"}</label>
            <div className="flex gap-2 mt-1 mb-3 overflow-x-auto">
              {activeCase.members.map((m) => (
                <button key={m.id} onClick={() => setContribMemberId(m.id)} className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold"
                  style={(contribMemberId ?? activeCase.members[0]?.id) === m.id ? { background: brand, color: "white" } : { background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
                  {lang === "en" ? m.nameEn : m.name}
                </button>
              ))}
            </div>

            <label className="text-xs font-semibold" style={{ color: textMuted }}>{lang === "ar" ? `المبلغ (${currency})` : `Amount (${currency})`}</label>
            <input value={contribAmount} onChange={(e) => setContribAmount(e.target.value)} type="number" step="0.001" placeholder="0.000"
              className="w-full mt-1 mb-3 rounded-xl px-3 py-2.5 text-sm outline-none tabular" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }} />

            <label className="text-xs font-semibold" style={{ color: textMuted }}>{lang === "ar" ? "ملاحظة (اختياري)" : "Note (optional)"}</label>
            <input value={contribNote} onChange={(e) => setContribNote(e.target.value)} className="w-full mt-1 mb-3 rounded-xl px-3 py-2.5 text-sm outline-none" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }} />

            <button onClick={() => setContribAnonymous((v) => !v)} className="w-full flex items-center gap-2 rounded-xl px-3 py-2.5 mb-3 text-right" style={{ background: inputBg, border: `1px solid ${border}` }}>
              <span className="w-5 h-5 rounded-md flex items-center justify-center shrink-0" style={{ background: contribAnonymous ? brand : "transparent", border: `1.5px solid ${contribAnonymous ? brand : border}` }}>
                {contribAnonymous && <Check size={12} color="white" />}
              </span>
              <span className="flex-1 text-xs">
                <span className="font-semibold block">{lang === "ar" ? "إخفاء اسمي عن باقي المشاركين" : "Hide my name from other participants"}</span>
                <span style={{ color: textMuted }}>{lang === "ar" ? "يظهر اسمك كـ«مجهول» للجميع، ويبقى معروفًا لصاحب الحالة فقط" : "You'll appear as 'Anonymous' to everyone; only the case owner can reveal it"}</span>
              </span>
            </button>

            <div className="flex gap-2 mt-4">
              <button onClick={addContribution} className="flex-1 rounded-xl py-3 text-sm font-bold text-white transition-transform active:scale-95" style={{ background: brand }}>{lang === "ar" ? "حفظ المساهمة" : "Save contribution"}</button>
              <button onClick={() => setShowAddContribution(false)} className="flex-1 rounded-xl py-3 text-sm font-semibold" style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>{t.cancel}</button>
            </div>
          </div>
        </div>
      )}

      {showShare && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.45)" }} onClick={() => setShowShare(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: surface }} className="w-full max-w-md rounded-t-3xl p-5 pb-7">
            <div className="w-10 h-1.5 rounded-full mx-auto mb-4" style={{ background: border }} />
            <h3 className="display-font text-lg font-bold mb-4">{t.share_}</h3>
            <div className="flex gap-2 mb-3 flex-wrap">
              {(activeCase.caseType === "trip"
                ? [["purchases", t.purchases], ["settlement", t.settlement], ["summary", t.summary], ["shopping", t.shoppingShare]]
                : activeCase.caseType === "jamiya"
                ? [["jamiya", lang === "ar" ? "جدول الجمعية" : "Circle schedule"]]
                : activeCase.caseType === "gift"
                ? [["contributions", lang === "ar" ? "المساهمون" : "Contributors"], ["shopping", t.shoppingShare]]
                : [["contributions", lang === "ar" ? "المساهمون" : "Contributors"]]
              ).map(([id, label]) => (
                <button key={id} onClick={() => setShareType(id)} className="rounded-xl py-2 px-3 text-xs font-semibold" style={shareType === id ? { background: brand, color: "white" } : { background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>{label}</button>
              ))}
            </div>
            <pre className="text-xs whitespace-pre-wrap rounded-xl p-3 mb-3 max-h-56 overflow-y-auto" style={{ background: inputBg, color: textPrimary, fontFamily: "inherit" }}>{shareTextFor(shareType)}</pre>
            <button onClick={copyShareText} className="w-full flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white" style={{ background: brand }}><Copy size={15} /> {copied ? t.copied : t.copyText}</button>
          </div>
        </div>
      )}

      {showNewCaseModal && <NewCaseModal t={t} lang={lang} dark={dark} surface={surface} border={border} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} brand={brand} gold={gold} currency={currency} onClose={() => setShowNewCaseModal(false)} onCreate={createNewCase} />}
      {showAboutModal && <AboutModal lang={lang} dark={dark} surface={surface} border={border} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} brand={brand} onClose={() => setShowAboutModal(false)} />}
      {/* قائمة خيارات الحالة (⋮) — تُعرض هنا خارج الهيدر عمدًا (والهيدر
          overflow-hidden لقصّ الدائرة الزخرفية)، بموضع محسوب من زر (⋮) نفسه،
          حتى لا تُقصّ آخر عناصرها (مساعدة/حذف) خارج حدود الشاشة كما كان يحدث. */}
      {showCaseMenu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setShowCaseMenu(false)} />
          <div className="fixed z-50 rounded-xl shadow-lg overflow-hidden" style={{ background: surface, border: `1px solid ${border}`, width: 220, left: caseMenuPos.x, top: caseMenuPos.y }}>
            {activeCase.status === "active" ? (
              <button onClick={closeCase} className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold text-right" style={{ color: textPrimary, borderBottom: `1px solid ${border}` }}>
                <Lock size={15} /> {lang === "ar" ? "إغلاق هذه الحالة" : "Close this case"}
              </button>
            ) : (
              <button onClick={reopenCase} className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold text-right" style={{ color: textPrimary, borderBottom: `1px solid ${border}` }}>
                <Unlock size={15} /> {lang === "ar" ? "إعادة فتح الحالة" : "Reopen this case"}
              </button>
            )}
            <button onClick={() => { setShowSettings(true); setShowCaseMenu(false); }} className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold text-right" style={{ color: textPrimary, borderBottom: `1px solid ${border}` }}>
              <SettingsIcon size={15} /> {lang === "ar" ? "الإعدادات" : "Settings"}
            </button>
            <button onClick={() => { setShowFaq(true); setShowCaseMenu(false); }} className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold text-right" style={{ color: textPrimary, borderBottom: `1px solid ${border}` }}>
              <HelpCircle size={15} /> {lang === "ar" ? "الأسئلة المتكررة" : "FAQ"}
            </button>
            <button onClick={() => { setShowHelpGuide(true); setShowCaseMenu(false); }} className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold text-right" style={{ color: textPrimary, borderBottom: `1px solid ${border}` }}>
              <BookOpen size={15} /> {lang === "ar" ? "مساعدة" : "Help"}
            </button>
            <button onClick={() => { setShowDeleteConfirm(true); setShowCaseMenu(false); }} className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold text-right" style={{ color: "#E8622C" }}>
              <Trash2 size={15} /> {lang === "ar" ? `حذف ${activeCase.type} نهائيًا` : `Permanently delete this ${activeCase.typeEn}`}
            </button>
          </div>
        </>
      )}

      {showSettings && <SettingsModal lang={lang} dir={dir} dark={dark} surface={surface} border={border} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} brand={brand} currency={currency} setCurrency={setCurrency} themeId={themeId} setThemeId={setThemeId} onClose={() => setShowSettings(false)} />}

      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.45)" }} onClick={() => setShowDeleteConfirm(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: surface }} className="w-full max-w-md rounded-t-3xl p-6 pb-8 text-center">
            <div className="w-10 h-1.5 rounded-full mx-auto mb-5" style={{ background: border }} />
            <div className="w-14 h-14 rounded-2xl mx-auto mb-4 flex items-center justify-center" style={{ background: dark ? "#2A1712" : "#FCE4D6" }}>
              <Trash2 size={26} style={{ color: "#C24A1B" }} />
            </div>
            <h3 className="display-font text-lg font-bold mb-2" style={{ color: textPrimary }}>
              {lang === "ar" ? `حذف "${activeCase.name}" نهائيًا؟` : `Permanently delete "${activeCase.name}"?`}
            </h3>
            <p className="text-sm leading-relaxed mb-6" style={{ color: textMuted }}>
              {lang === "ar"
                ? "هذا الإجراء لا يمكن التراجع عنه. ستُحذف كل المصروفات والمساهمات والسجلات المرتبطة بهذه الحالة نهائيًا لكل المشاركين."
                : "This action cannot be undone. All expenses, contributions, and activity linked to this case will be permanently deleted for every participant."}
            </p>
            <div className="flex gap-2">
              <button onClick={deleteActiveCase} className="flex-1 rounded-xl py-3 text-sm font-bold text-white" style={{ background: "#C24A1B" }}>
                {lang === "ar" ? "نعم، احذف نهائيًا" : "Yes, delete permanently"}
              </button>
              <button onClick={() => setShowDeleteConfirm(false)} className="flex-1 rounded-xl py-3 text-sm font-semibold" style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
                {t.cancel}
              </button>
            </div>
          </div>
        </div>
      )}
      {showHelpGuide && <HelpGuideModal lang={lang} dir={dir} surface={surface} border={border} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} brand={brand} onClose={() => setShowHelpGuide(false)} />}
      {showFaq && <FaqModal lang={lang} dir={dir} dark={dark} surface={surface} border={border} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} brand={brand} onClose={() => setShowFaq(false)} />}

      {/* تلميح المساعدة — يظهر قريبًا من الأيقونة المضغوطة (لا أسفل الشاشة)،
          محصورًا دائمًا داخل حدود شاشة التطبيق أفقيًا وعموديًا، ويختفي
          تلقائيًا عند الضغط في أي مكان آخر */}
      {activeTooltip && (
        <div className="fixed inset-0 z-[100]" onClick={() => setActiveTooltip(null)}>
          <div onClick={(e) => e.stopPropagation()} className="fixed rounded-xl p-3 text-xs leading-relaxed shadow-xl"
            style={{
              background: dark ? "#26332F" : "#122019",
              color: "white",
              width: TOOLTIP_WIDTH,
              left: activeTooltip.x,
              ...(activeTooltip.placement === "above" ? { bottom: activeTooltip.y } : { top: activeTooltip.y }),
            }}>
            {activeTooltip.text}
          </div>
        </div>
      )}
    </div>
  );
}

function HelpGuideModal({ lang, dir, surface, border, textPrimary, textMuted, inputBg, brand, onClose }) {
  const sections = getHelpSections(lang);
  return (
    <div dir={dir} className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.45)" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: surface }} className="w-full max-w-md rounded-t-3xl p-5 pb-7 max-h-[85vh] overflow-y-auto">
        <div className="w-10 h-1.5 rounded-full mx-auto mb-4" style={{ background: border }} />
        <div className="flex items-center gap-2 mb-4">
          <BookOpen size={20} style={{ color: brand }} />
          <h3 className="display-font text-lg font-bold" style={{ color: textPrimary }}>
            {lang === "ar" ? "دليل استخدام التطبيق" : "How to use the app"}
          </h3>
        </div>
        <div className="space-y-4">
          {sections.map((s, i) => (
            <div key={i} className="rounded-2xl p-4" style={{ background: inputBg }}>
              <p className="text-sm font-bold mb-1.5 flex items-center gap-2" style={{ color: textPrimary }}>
                <span>{s.emoji}</span> {s.title}
              </p>
              <p className="text-xs leading-relaxed" style={{ color: textMuted }}>{s.body}</p>
            </div>
          ))}
        </div>
        <button onClick={onClose} className="w-full rounded-xl py-3 text-sm font-semibold mt-5" style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
          {lang === "ar" ? "إغلاق" : "Close"}
        </button>
      </div>
    </div>
  );
}

function FaqModal({ lang, dir, dark, surface, border, textPrimary, textMuted, inputBg, brand, onClose }) {
  const items = getFaqItems(lang);
  const [openIndex, setOpenIndex] = useState(0);
  return (
    <div dir={dir} className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.45)" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: surface }} className="w-full max-w-md rounded-t-3xl p-5 pb-7 max-h-[85vh] overflow-y-auto">
        <div className="w-10 h-1.5 rounded-full mx-auto mb-4" style={{ background: border }} />
        <div className="flex items-center gap-2 mb-4">
          <HelpCircle size={20} style={{ color: brand }} />
          <h3 className="display-font text-lg font-bold" style={{ color: textPrimary }}>
            {lang === "ar" ? "الأسئلة المتكررة" : "Frequently Asked Questions"}
          </h3>
        </div>
        <div className="space-y-2">
          {items.map((item, i) => {
            const isOpen = openIndex === i;
            return (
              <div key={i} className="rounded-2xl overflow-hidden" style={{ background: inputBg }}>
                <button onClick={() => setOpenIndex(isOpen ? -1 : i)} className="w-full flex items-center justify-between gap-2 px-4 py-3.5 text-right">
                  <span className="text-sm font-semibold flex-1" style={{ color: textPrimary }}>{item.q}</span>
                  <ChevronDown size={16} className="shrink-0 transition-transform" style={{ color: textMuted, transform: isOpen ? "rotate(180deg)" : "none" }} />
                </button>
                {isOpen && (
                  <p className="px-4 pb-4 text-xs leading-relaxed" style={{ color: textMuted }}>{item.a}</p>
                )}
              </div>
            );
          })}
        </div>
        <button onClick={onClose} className="w-full rounded-xl py-3 text-sm font-semibold mt-5" style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
          {lang === "ar" ? "إغلاق" : "Close"}
        </button>
      </div>
    </div>
  );
}

function SettingsModal({
  lang, dir, dark, surface, border, textPrimary, textMuted, inputBg, brand,
  currency, setCurrency, themeId, setThemeId, onClose,
}) {
  return (
    <div dir={dir} className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.45)" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: surface }} className="w-full max-w-md rounded-t-3xl p-5 pb-7 max-h-[85vh] overflow-y-auto">
        <div className="w-10 h-1.5 rounded-full mx-auto mb-4" style={{ background: border }} />
        <div className="flex items-center gap-2 mb-4">
          <SettingsIcon size={20} style={{ color: brand }} />
          <h3 className="display-font text-lg font-bold" style={{ color: textPrimary }}>
            {lang === "ar" ? "الإعدادات" : "Settings"}
          </h3>
        </div>

        <div className="space-y-5">
          <div>
            <p className="text-xs font-semibold mb-2 flex items-center gap-1.5" style={{ color: textMuted }}>
              <DollarSign size={13} /> {lang === "ar" ? "العملة" : "Currency"}
            </p>
            {/* طلب مستخدم صريح: أي عملة بالعالم، لا حصر بقائمة ثابتة — حقل نصي حر بدل شبكة أزرار مقيَّدة */}
            <input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase().slice(0, 6))}
              placeholder={lang === "ar" ? "اكتب رمز أي عملة: JOD، USD، KWD، JPY..." : "Type any currency code: JOD, USD, KWD, JPY..."}
              className="w-full rounded-xl px-3 py-2.5 text-sm outline-none tabular font-bold" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }} />
            <p className="text-[11px] mt-2 mb-2 leading-relaxed" style={{ color: textMuted }}>
              {lang === "ar" ? "غير مقيَّد بقائمة معيَّنة — اكتب أي رمز عملة تريده وسيُطبَّق فورًا على كل مبلغ بالتطبيق. الأزرار أدناه اختصارات سريعة فقط:" : "Not limited to any preset list — type any currency code you want and it applies instantly to every amount in the app. The buttons below are just quick shortcuts:"}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_CURRENCIES.map((c) => (
                <button key={c.code} onClick={() => setCurrency(c.code)} className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={currency === c.code ? { background: brand, color: "white" } : { background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
                  {lang === "ar" ? c.ar : c.en}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold mb-2 flex items-center gap-1.5" style={{ color: textMuted }}>
              <Palette size={13} /> {lang === "ar" ? "ألوان التطبيق" : "App colors"}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {COLOR_THEMES.map((th) => (
                <button key={th.id} onClick={() => setThemeId(th.id)} className="rounded-xl px-3 py-2.5 text-xs font-semibold flex items-center gap-2 text-right"
                  style={themeId === th.id ? { background: inputBg, border: `2px solid ${th.brand}` } : { background: inputBg, border: `1px solid ${border}` }}>
                  <span className="flex gap-1 shrink-0">
                    <span className="w-4 h-4 rounded-full" style={{ background: th.brand }} />
                    <span className="w-4 h-4 rounded-full" style={{ background: th.gold }} />
                  </span>
                  <span style={{ color: textPrimary }}>{lang === "ar" ? th.ar : th.en}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <button onClick={onClose} className="w-full rounded-xl py-3 text-sm font-semibold text-white mt-5" style={{ background: brand }}>
          {lang === "ar" ? "تم" : "Done"}
        </button>
      </div>
    </div>
  );
}

function AboutModal({ lang, dark, surface, border, textPrimary, textMuted, inputBg, brand, onClose }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.45)" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: surface }} className="w-full max-w-md rounded-t-3xl p-6 pb-8 text-center">
        <div className="w-10 h-1.5 rounded-full mx-auto mb-5" style={{ background: border }} />
        <div className="w-14 h-14 rounded-2xl mx-auto mb-4 flex items-center justify-center" style={{ background: brand }}>
          <Coffee size={26} color="white" />
        </div>
        <h3 className="display-font text-lg font-bold mb-1" style={{ color: textPrimary }}>
          {lang === "ar" ? "عن ريّح راسك" : "About Reeh Rasak"}
        </h3>
        <p className="text-sm mt-3 leading-relaxed" style={{ color: textPrimary }}>
          {lang === "ar"
            ? "صمّم هذا التطبيق وطوّره أمجد حمودة، وهو متاح مجانًا بالكامل لكل من يحتاجه."
            : "This app was designed and developed by Amjad Hamouda, and is offered completely free to everyone who needs it."}
        </p>
        <p className="text-sm mt-3 leading-relaxed" style={{ color: textMuted }}>
          {lang === "ar"
            ? "إن أعجبك التطبيق ورغبت بدعمه، يسعدنا أن تدعمه بقيمة فنجان قهوة عبر الرقم التالي:"
            : "If you've enjoyed using it and would like to support its development, you're welcome to support him with the price of a cup of coffee via:"}
        </p>
        <div className="mt-3 rounded-xl py-3 px-4 inline-block tabular font-bold text-base" style={{ background: inputBg, color: brand, direction: "ltr" }}>
          00962795865220
        </div>
        <p className="text-xs mt-5" style={{ color: textMuted }}>
          {lang === "ar" ? "شكرًا لاستخدامك ريّح راسك 🌿" : "Thank you for using Reeh Rasak 🌿"}
        </p>
        <button onClick={onClose} className="w-full rounded-xl py-3 text-sm font-semibold mt-6" style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
          {lang === "ar" ? "إغلاق" : "Close"}
        </button>
      </div>
    </div>
  );
}

// خيارات نوع الحالة — يُختار منها عند الإنشاء. الأنواع القائمة على تقسيم
// مصروفات (كافيه/مطعم/قطة/كشتة) كلها تُبنى فوق نفس منطق caseType='trip'
// الأصلي (نفس محرك التسوية بالضبط)، فقط بتسمية مختلفة تناسب السياق —
// طلب مستخدم صريح بدل تسميتها كلها "رحلة" وهذا غير منطقي لبعض الحالات.
/**
 * منتقي سنوات أفقي "ريّلي" بتأثير عمق ثلاثي الأبعاد — طلب مستخدم صريح
 * مستوحى من منتقي الأشهر بصورة مرفقة. يبدأ من minYear ويمتد لعقود قادمة
 * (عمليًا "بلا نهاية" لأي استخدام واقعي، بدون تحميل ديناميكي معقّد).
 * - مطوي افتراضيًا: يعرض السنة المختارة كزر نصي فقط.
 * - بالضغط: يتوسّع لشريط أفقي قابل للسحب بالإصبع (scroll-snap)، السنة
 *   المتمركزة ترتفع وتكبر وتتلوّن (تأثير 3D/Perspective)، والباقي أصغر وأخفت
 *   كلما ابتعد عن المركز.
 * - الضغط على أي سنة يختارها فورًا ويطوي الشريط تلقائيًا.
 */
// صوت "تكة" ناعم جدًا عند التوقف عند قيمة جديدة أثناء التمرير — طلب مستخدم
// صريح ("أتوقع أن يكون جميل 😍"). يُبنى مرة واحدة فقط (singleton) لتفادي
// إنشاء AudioContext متعدد، وأي خطأ (متصفح يمنع الصوت التلقائي مثلًا) يُتجاهَل
// بصمت تمامًا — الصوت تحسين اختياري لا يجب أن يكسر أي شيء لو فشل.
let _reelTickSynth = null;
function playReelTick() {
  try {
    if (!_reelTickSynth) {
      Tone.start();
      _reelTickSynth = new Tone.Synth({
        oscillator: { type: "sine" },
        envelope: { attack: 0.001, decay: 0.045, sustain: 0, release: 0.05 },
        volume: -26,
      }).toDestination();
    }
    _reelTickSynth.triggerAttackRelease("C6", "64n");
  } catch {}
}

/**
 * منتقي "ريّلي" أفقي عام بتأثير عمق 3D — يُستخدم لكل من السنة والشهر (طلب
 * مستخدم صريح: "نفس الفكرة" لشهر البداية). يستقبل قائمة عناصر {value,label}
 * عامة بدل افتراض سنوات فقط، ليبقى قابلًا لإعادة الاستخدام لأي قائمة مستقبلية.
 */
function HorizontalReelPicker({ items, value, onChange, brand, textPrimary, textMuted, inputBg, border, itemWidth = 100 }) {
  const [expanded, setExpanded] = useState(false);
  const [centeredValue, setCenteredValue] = useState(value);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!expanded || !containerRef.current) return;
    setCenteredValue(value);
    const el = containerRef.current.querySelector(`[data-reel-value="${value}"]`);
    if (el) el.scrollIntoView({ inline: "center", block: "nearest", behavior: "auto" });
  }, [expanded]);

  function handleScroll() {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    let closest = centeredValue;
    let minDist = Infinity;
    containerRef.current.querySelectorAll("[data-reel-value]").forEach((el) => {
      const r = el.getBoundingClientRect();
      const dist = Math.abs(r.left + r.width / 2 - centerX);
      if (dist < minDist) { minDist = dist; closest = el.dataset.reelValue; }
    });
    if (String(closest) !== String(centeredValue)) {
      setCenteredValue(closest);
      playReelTick();
    }
  }

  function select(v) {
    onChange(v);
    setExpanded(false);
  }

  const selectedLabel = items.find((it) => String(it.value) === String(value))?.label ?? value;

  if (!expanded) {
    return (
      <button type="button" onClick={() => setExpanded(true)}
        className="w-full rounded-xl px-3 py-2.5 text-sm font-bold text-center tabular transition-transform active:scale-95"
        style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }}>
        {selectedLabel}
      </button>
    );
  }

  // "بروز" (peek) صغير ثابت يظهر من العنصرين المجاورين فقط (بدل عنصر كامل
  // ثالث)، بحيث لما تثبت على قيمة معيّنة يظهر جزء بسيط فقط (بحدود رقمين)
  // من السابق واللاحق — لا عنصر ثالث كامل. طلب مستخدم صريح: "قلل المسافة".
  const PEEK = 26;

  return (
    <div className="relative rounded-xl overflow-hidden" style={{ background: inputBg, border: `1px solid ${border}` }}>
      <div ref={containerRef} onScroll={handleScroll} className="flex overflow-x-auto no-scrollbar py-1.5 mx-auto"
        style={{ scrollSnapType: "x mandatory", paddingInline: `calc(50% - ${itemWidth / 2}px)`, maxWidth: itemWidth + PEEK * 2 }}>
        {items.map((it) => {
          const isCentered = String(it.value) === String(centeredValue);
          return (
            <button key={it.value} type="button" data-reel-value={it.value} onClick={() => select(it.value)}
              className="year-reel-item shrink-0 flex items-center justify-center tabular"
              style={{
                width: itemWidth, height: 38, scrollSnapAlign: "center",
                transform: isCentered ? "translateY(-4px) scale(1.15)" : "translateY(0) scale(0.9)",
                color: isCentered ? brand : textMuted,
                fontWeight: isCentered ? 800 : 600,
                fontSize: isCentered ? 17 : 14,
                opacity: isCentered ? 1 : 0.5,
              }}>
              {it.label}
            </button>
          );
        })}
      </div>
      {/* مؤشر مركزي بلا حدّ (طلب مستخدم صريح: "شيل الإطار الأخضر منه") — يبقى فقط التظليل الخفيف بلا خط حدود ظاهر */}
      <div className="pointer-events-none absolute inset-y-1 left-1/2 -translate-x-1/2 rounded-xl" style={{ width: itemWidth - 6, background: `${brand}16` }} />
    </div>
  );
}

function YearReelPicker({ value, onChange, brand, textPrimary, textMuted, inputBg, border, minYear = 2026, count = 80 }) {
  const items = useMemo(() => Array.from({ length: count }, (_, i) => ({ value: minYear + i, label: minYear + i })), [minYear, count]);
  return <HorizontalReelPicker items={items} value={value} onChange={onChange} brand={brand} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} border={border} itemWidth={100} />;
}

function MonthReelPicker({ value, onChange, lang, brand, textPrimary, textMuted, inputBg, border }) {
  const names = lang === "ar" ? MONTH_NAMES_AR : MONTH_NAMES_EN;
  const items = useMemo(() => names.map((mn, i) => ({ value: i + 1, label: mn })), [lang]);
  return <HorizontalReelPicker items={items} value={value} onChange={onChange} brand={brand} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} border={border} itemWidth={112} />;
}

function DayReelPicker({ value, onChange, brand, textPrimary, textMuted, inputBg, border, maxDay = 28 }) {
  const items = useMemo(() => Array.from({ length: maxDay }, (_, i) => ({ value: i + 1, label: i + 1 })), [maxDay]);
  return <HorizontalReelPicker items={items} value={value} onChange={onChange} brand={brand} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} border={border} itemWidth={64} />;
}

function DurationField({ lang, months, setMonths, inputBg, border, textPrimary, textMuted, label }) {
  const initialUnit = months >= 12 && months % 12 === 0 ? "years" : "months";
  const [unit, setUnit] = useState(initialUnit);
  // ⚠️ إصلاح خلل حرج: كانت القيمة "مُتحكَّم بها" مباشرة من months (الأب)،
  // فأي مسح للحقل (فارغ مؤقتًا أثناء الكتابة) كان يُترجَم فورًا لـ parseInt("")=NaN
  // ثم NaN||1=1، فتُفرَض "1" في كل ضغطة مفتاح — يمنع المستخدم فعليًا من
  // كتابة أي رقم جديد لأن الحقل "يقاوم" الكتابة. الحل: قيمة نصية محلية خام
  // (rawValue) تسمح بالفراغ مؤقتًا أثناء الكتابة، ولا تُرسَل لأعلى (setMonths)
  // إلا عند كونها رقمًا صحيحًا موجبًا فعليًا؛ ورسالة خطأ صريحة تظهر فقط لو
  // تُرك الحقل فارغًا أو صفرًا عند مغادرته (onBlur) — تمامًا كما طلب المستخدم.
  const [rawValue, setRawValue] = useState(String(unit === "years" ? Math.round(months / 12) : months));
  const [error, setError] = useState(null);

  function handleChange(v) {
    setRawValue(v);
    if (error) setError(null);
    const num = parseInt(v, 10);
    if (v.trim() !== "" && Number.isFinite(num) && num > 0) {
      setMonths(unit === "years" ? num * 12 : num);
    }
  }
  function handleBlur() {
    const num = parseInt(rawValue, 10);
    if (rawValue.trim() === "" || !Number.isFinite(num) || num <= 0) {
      setError(lang === "ar" ? "أدخل عددًا أكبر من صفر" : "Enter a number greater than zero");
    }
  }
  function handleUnitChange(u) {
    setUnit(u);
    const newDisplay = u === "years" ? Math.max(1, Math.round(months / 12)) : months;
    setRawValue(String(newDisplay));
    setError(null);
  }

  return (
    <div>
      <label className="text-xs font-semibold" style={{ color: textPrimary }}>{label}</label>
      <div className="flex gap-2 mt-1">
        <input type="number" min="1" value={rawValue} onChange={(e) => handleChange(e.target.value)} onBlur={handleBlur}
          className="flex-1 rounded-xl px-3 py-2.5 text-sm outline-none tabular" style={{ background: inputBg, border: `1px solid ${error ? "#E8622C" : border}`, color: textPrimary }} />
        <div className="flex rounded-xl overflow-hidden shrink-0" style={{ border: `1px solid ${border}` }}>
          <button type="button" onClick={() => handleUnitChange("months")} className="px-3 text-xs font-semibold" style={unit === "months" ? { background: textPrimary, color: inputBg } : { background: inputBg, color: textPrimary }}>
            {lang === "ar" ? "أشهر" : "Months"}
          </button>
          <button type="button" onClick={() => handleUnitChange("years")} className="px-3 text-xs font-semibold" style={unit === "years" ? { background: textPrimary, color: inputBg } : { background: inputBg, color: textPrimary }}>
            {lang === "ar" ? "سنوات" : "Years"}
          </button>
        </div>
      </div>
      {error && <p className="text-[11px] mt-1" style={{ color: "#E8622C" }}>{error}</p>}
    </div>
  );
}

const SHARE_PRESETS = [0.25, 0.5, 0.75, 1];

function JamiyaDashboard({ activeCase, lang, currency, dark, surface, border, textPrimary, textMuted, inputBg, brand, gold, nameOf, updateActiveCase, logActivity }) {
  const j = activeCase.jamiya;
  const settings = activeCase.jamiyaMemberSettings ?? {};
  const payments = activeCase.jamiyaPayments ?? {};
  const { totalShareUnits, monthlyPotMinor, durationMonths, schedule, getUnits } = computeJamiyaSchedule(j, activeCase.members, settings);
  const monthNames = lang === "ar" ? MONTH_NAMES_AR : MONTH_NAMES_EN;
  const endAbs = j.startMonth + durationMonths - 1;
  const endYear = j.startYear + Math.floor((endAbs - 1) / 12);
  const endMonth = ((endAbs - 1) % 12) + 1;

  // طلب مستخدم صريح: خيار ثانٍ أسهل لإعادة ترتيب المشاركين (بجانب الدوائر) —
  // سحب كونتينر كل مشارك عموديًا هنا يعيد ترتيبه بنفس الـ hook المشترك،
  // بمساحة لمس أكبر بكثير من الدائرة الصغيرة فيصير السحب أسهل وأوضح.
  const memberCardsContainerRef = useRef(null);
  const memberCardDrag = useDragReorder({
    containerRef: memberCardsContainerRef,
    axis: "y",
    onReorder: (id, targetId) => {
      updateActiveCase((c) => {
        const from = c.members.findIndex((m) => m.id === id);
        const to = c.members.findIndex((m) => m.id === targetId);
        if (from === -1 || to === -1 || from === to) return c;
        const next = [...c.members];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        return { ...c, members: next };
      });
    },
  });

  const [isOwnerView, setIsOwnerView] = useState(false);
  const [expandedMonth, setExpandedMonth] = useState(null);
  const [editingSettings, setEditingSettings] = useState(false);
  const [editShareValue, setEditShareValue] = useState(String(j.shareValueMinor / 1000));
  const [editPaymentDay, setEditPaymentDay] = useState(String(j.paymentDay));
  const [editStartMonth, setEditStartMonth] = useState(String(j.startMonth));
  const [editStartYear, setEditStartYear] = useState(String(j.startYear));

  function updateMemberSetting(memberId, field, value) {
    updateActiveCase((c) => ({
      ...c,
      jamiyaMemberSettings: { ...c.jamiyaMemberSettings, [memberId]: { ...(c.jamiyaMemberSettings?.[memberId] ?? { shareUnits: 1 }), [field]: value } },
    }));
  }

  function saveSettings() {
    const shareValueMinor = toMinor(editShareValue);
    if (shareValueMinor <= 0) return;
    updateActiveCase((c) => ({
      ...c,
      jamiya: {
        shareValueMinor,
        paymentDay: Math.min(28, Math.max(1, parseInt(editPaymentDay, 10) || 1)),
        startMonth: Math.min(12, Math.max(1, parseInt(editStartMonth, 10) || 1)),
        startYear: parseInt(editStartYear, 10) || new Date().getFullYear(),
      },
    }));
    logActivity("تم تعديل تفاصيل الجمعية", "Circle details were updated");
    setEditingSettings(false);
  }

  // تتبّع الدفعات الشهرية: كل عضو يسدد كل شهر بغض النظر عمّن يقبض ذلك الشهر.
  // العضو نفسه يقدر يعلّم "أنا دفعت" (يصير الحالة pending)، ومنشئ الجمعية
  // وحده يقدر يؤكد (يصير confirmed) — طلب مستخدم صريح لمنع ادّعاء دفع كاذب.
  function getStatus(monthIndex, memberId) {
    return payments[monthIndex]?.[memberId] ?? "unpaid";
  }
  function markSelfPaid(monthIndex, memberId) {
    const current = getStatus(monthIndex, memberId);
    const next = current === "unpaid" ? "pending" : "unpaid"; // يقدر يتراجع عن ادّعائه
    updateActiveCase((c) => ({
      ...c,
      jamiyaPayments: { ...c.jamiyaPayments, [monthIndex]: { ...(c.jamiyaPayments?.[monthIndex] ?? {}), [memberId]: next } },
    }));
  }
  function toggleConfirm(monthIndex, memberId) {
    const current = getStatus(monthIndex, memberId);
    const next = current === "confirmed" ? "pending" : "confirmed";
    updateActiveCase((c) => ({
      ...c,
      jamiyaPayments: { ...c.jamiyaPayments, [monthIndex]: { ...(c.jamiyaPayments?.[monthIndex] ?? {}), [memberId]: next } },
    }));
    if (next === "confirmed") {
      logActivity(`تم تأكيد دفعة ${nameOf(memberId)} لهذا الشهر`, `${nameOf(memberId)}'s payment for this month was confirmed`);
    }
  }

  return (
    <>
      <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold" style={{ color: textMuted }}>{lang === "ar" ? "بيانات الجمعية" : "Circle details"}</h2>
          <button onClick={() => setEditingSettings((v) => !v)} className="text-xs font-semibold" style={{ color: brand }}>
            {editingSettings ? (lang === "ar" ? "إلغاء" : "Cancel") : (lang === "ar" ? "تعديل" : "Edit")}
          </button>
        </div>

        {!editingSettings ? (
          <>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p style={{ color: textMuted }}>{lang === "ar" ? "قيمة السهم شهريًا" : "Share value / month"}</p>
                <p className="tabular font-bold mt-0.5" style={{ color: textPrimary }}>{fmt(j.shareValueMinor)} {currency}</p>
              </div>
              <div>
                <p style={{ color: textMuted }}>{lang === "ar" ? "إجمالي الأسهم" : "Total shares"}</p>
                <p className="tabular font-bold mt-0.5" style={{ color: textPrimary }}>{totalShareUnits}</p>
              </div>
              <div>
                <p style={{ color: textMuted }}>{lang === "ar" ? "الوعاء الشهري" : "Monthly pot"}</p>
                <p className="tabular font-bold mt-0.5" style={{ color: brand }}>{fmt(monthlyPotMinor)} {currency}</p>
              </div>
              <div>
                <p style={{ color: textMuted }}>{lang === "ar" ? "يوم السداد من كل شهر" : "Due day each month"}</p>
                <p className="tabular font-bold mt-0.5" style={{ color: textPrimary }}>
                  {lang === "ar" ? `اليوم ${j.paymentDay}` : `Day ${j.paymentDay}`}
                </p>
              </div>
              <div>
                <p style={{ color: textMuted }}>{lang === "ar" ? "تبدأ" : "Starts"}</p>
                <p className="font-bold mt-0.5" style={{ color: textPrimary }}>{monthNames[j.startMonth - 1]} {j.startYear}</p>
              </div>
              <div>
                <p style={{ color: textMuted }}>{lang === "ar" ? "تنتهي" : "Ends"}</p>
                <p className="font-bold mt-0.5" style={{ color: textPrimary }}>{monthNames[endMonth - 1]} {endYear}</p>
              </div>
            </div>
            <p className="text-[11px] mt-3 leading-relaxed" style={{ color: textMuted }}>
              {lang === "ar"
                ? `يعني: كل شهر، بحلول اليوم ${j.paymentDay}، يدفع كل مشارك قسطه لمنشئ الجمعية.`
                : `Meaning: every month, by day ${j.paymentDay}, every participant pays their due to the circle organizer.`}
              {" "}
              {lang === "ar"
                ? "يستمر الجميع بالدفع طوال مدة الجمعية كاملة، حتى لو استلم أحدهم دوره سابقًا."
                : "Everyone keeps paying for the full circle duration, even after receiving their own payout turn."}
            </p>
          </>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-semibold" style={{ color: textPrimary }}>{lang === "ar" ? `قيمة السهم شهريًا بـ${currency}` : `Monthly share value in ${currency}`}</label>
                <input value={editShareValue} onChange={(e) => setEditShareValue(e.target.value)} type="number" step="0.001"
                  className="w-full mt-1 rounded-xl px-3 py-2.5 text-sm outline-none tabular" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }} />
              </div>
              <div>
                <label className="text-xs font-semibold" style={{ color: textPrimary }}>{lang === "ar" ? "يوم السداد من الشهر (1-28)" : "Payment day of month (1-28)"}</label>
                <div className="mt-1">
                  <DayReelPicker value={parseInt(editPaymentDay, 10) || 1} onChange={(d) => setEditPaymentDay(String(d))}
                    brand={brand} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} border={border} />
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-semibold" style={{ color: textPrimary }}>{lang === "ar" ? "شهر البداية" : "Start month"}</label>
                <div className="mt-1">
                  <MonthReelPicker value={parseInt(editStartMonth, 10) || 1} onChange={(m) => setEditStartMonth(String(m))} lang={lang}
                    brand={brand} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} border={border} />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold" style={{ color: textPrimary }}>{lang === "ar" ? "سنة البداية" : "Start year"}</label>
                <div className="mt-1">
                  <YearReelPicker value={parseInt(editStartYear, 10) || CURRENT_YEAR_FOR_JAMIYA} onChange={(y) => setEditStartYear(String(y))}
                    brand={brand} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} border={border} minYear={CURRENT_YEAR_FOR_JAMIYA - 1} />
                </div>
              </div>
            </div>
            <p className="text-[11px]" style={{ color: textMuted }}>
              {lang === "ar" ? "مفيد لو انسحب مشارك أو انضم آخر جديد وتغيّرت تفاصيل الجمعية." : "Useful if a participant withdraws or a new one joins and the circle details need to change."}
            </p>
            <button onClick={saveSettings} className="w-full rounded-xl py-3 text-sm font-bold text-white transition-transform active:scale-95" style={{ background: brand }}>
              {lang === "ar" ? "حفظ التعديلات" : "Save changes"}
            </button>
          </div>
        )}
      </section>

      <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
        <h2 className="text-sm font-semibold mb-3" style={{ color: textMuted }}>{lang === "ar" ? "أسهم كل مشارك وترتيب الاستلام" : "Each participant's shares & payout order"}</h2>
        <p className="text-[11px] mb-2 flex items-center gap-1" style={{ color: textMuted }}><GripVertical size={11} /> {lang === "ar" ? "اضغط مطوّلًا واسحب أي بطاقة للأعلى أو الأسفل لتغيير ترتيبها" : "Press and hold, then drag any card up or down to reorder"}</p>
        <div ref={memberCardsContainerRef} className="space-y-3">
          {activeCase.members.map((m, idx) => {
            const units = getUnits(m.id);
            const isDraggingThis = memberCardDrag.draggingId === m.id;
            return (
              <div key={m.id} data-drag-id={m.id}
                onPointerDown={(e) => memberCardDrag.handlePointerDown(e, m.id)}
                onPointerMove={memberCardDrag.handlePointerMove}
                onPointerUp={(e) => memberCardDrag.handlePointerUp(e, m.id)}
                onPointerCancel={memberCardDrag.handlePointerCancel}
                onContextMenu={(e) => e.preventDefault()}
                style={{
                  background: inputBg,
                  touchAction: isDraggingThis ? "none" : "pan-y",
                  opacity: isDraggingThis ? 0.7 : 1,
                  outline: isDraggingThis ? `2px dashed ${gold}` : "none",
                  outlineOffset: "2px",
                  WebkitTouchCallout: "none",
                  WebkitUserSelect: "none",
                  userSelect: "none",
                }}
                className="rounded-xl p-3 cursor-grab active:cursor-grabbing" >
                <div className="flex items-center justify-between mb-2 pointer-events-none">
                  <span className="flex items-center gap-1.5">
                    <GripVertical size={14} style={{ color: textMuted }} />
                    <p className="text-sm font-semibold" style={{ color: textPrimary }}>{nameOf(m.id)}</p>
                  </span>
                  <span className="text-[10px] font-semibold rounded-full px-2 py-0.5" style={{ background: surface, color: brand, border: `1px solid ${border}` }}>
                    {lang === "ar" ? `دوره: الشهر ${idx + 1}` : `Turn: Month ${idx + 1}`}
                  </span>
                </div>

                <label className="text-[10px]" style={{ color: textMuted }}>{lang === "ar" ? "عدد الأسهم (يمكن نص أو ربع سهم)" : "Number of shares (half/quarter allowed)"}</label>
                <div className="flex gap-1.5 mt-1 mb-2 flex-wrap">
                  {SHARE_PRESETS.map((p) => (
                    <button key={p} onClick={() => updateMemberSetting(m.id, "shareUnits", p)} className="rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      style={units === p ? { background: brand, color: "white" } : { background: surface, color: textPrimary, border: `1px solid ${border}` }}>
                      {p === 1 ? (lang === "ar" ? "سهم كامل" : "1 share") : p === 0.5 ? (lang === "ar" ? "نص سهم" : "½ share") : p === 0.25 ? (lang === "ar" ? "ربع سهم" : "¼ share") : (lang === "ar" ? "¾ سهم" : "¾ share")}
                    </button>
                  ))}
                  <input type="number" step="0.25" min="0.25" value={units}
                    onChange={(e) => updateMemberSetting(m.id, "shareUnits", parseFloat(e.target.value) || 0.25)}
                    className="w-16 rounded-lg px-2 py-1 text-[11px] outline-none tabular" style={{ background: surface, border: `1px solid ${border}`, color: textPrimary }} />
                </div>

                <p className="text-[11px] tabular" style={{ color: textMuted }}>
                  {lang === "ar" ? "قسطه الشهري:" : "Monthly due:"} <b style={{ color: textPrimary }}>{fmt(Math.round(j.shareValueMinor * units))} {currency}</b>
                </p>
              </div>
            );
          })}
        </div>
        <p className="text-[11px] mt-3 leading-relaxed" style={{ color: textMuted }}>
          {lang === "ar"
            ? "خياران لتغيير الدور: اسحب هذه البطاقة نفسها للأعلى/الأسفل، أو اسحب دائرة نفس المشارك بتبويب «الحالة» — كلاهما يحدّث الترتيب فورًا."
            : "The turn is set automatically by the participant order above in the 'Case' tab — drag any participant's circle there to change their turn in the circle instantly."}
        </p>
      </section>

      <section style={{ background: surface, borderColor: border }} className="rounded-2xl border p-4 shadow-sm">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-sm font-semibold" style={{ color: textMuted }}>{lang === "ar" ? "جدول الاستلام والمدفوعات" : "Payout & payments schedule"}</h2>
        </div>
        <button onClick={() => setIsOwnerView((v) => !v)} className="flex items-center gap-1.5 text-[11px] font-semibold mb-3" style={{ color: brand }}>
          {isOwnerView ? <EyeOff size={12} /> : <Eye size={12} />}
          {lang === "ar"
            ? isOwnerView ? "أنت منشئ الجمعية — إخفاء صلاحية التأكيد" : "أنت منشئ الجمعية؟ فعّل لتأكيد دفعات المشاركين"
            : isOwnerView ? "You're the organizer — hide confirm ability" : "Are you the organizer? Enable to confirm participants' payments"}
        </button>

        <div className="space-y-1.5 max-h-[28rem] overflow-y-auto">
          {schedule.map((row) => {
            const isExpanded = expandedMonth === row.monthIndex;
            return (
              <div key={row.monthIndex} className="rounded-lg overflow-hidden" style={{ background: inputBg }}>
                <button onClick={() => setExpandedMonth(isExpanded ? null : row.monthIndex)} className="w-full flex items-center justify-between px-3 py-2 text-xs">
                  <span style={{ color: textMuted }} className="w-24 shrink-0 text-right">{monthNames[row.month - 1]} {row.year}</span>
                  <span className="flex-1 font-semibold text-center" style={{ color: row.recipientId ? textPrimary : textMuted }}>
                    {row.recipientId ? nameOf(row.recipientId) : (lang === "ar" ? "غير محدَّد" : "Unassigned")}
                  </span>
                  <span className="tabular font-bold shrink-0 flex items-center gap-1" style={{ color: brand }}>
                    {fmt(row.amountMinor)} {currency}
                    <ChevronDown size={13} style={{ transform: isExpanded ? "rotate(180deg)" : "none" }} />
                  </span>
                </button>
                {isExpanded && (
                  <div className="px-3 pb-3 space-y-1.5">
                    {activeCase.members.map((m) => {
                      const status = getStatus(row.monthIndex, m.id);
                      return (
                        <div key={m.id} className="flex items-center justify-between rounded-lg px-2.5 py-1.5" style={{ background: surface }}>
                          <span className="text-xs font-medium" style={{ color: textPrimary }}>{nameOf(m.id)}</span>
                          <div className="flex items-center gap-2">
                            {status === "confirmed" ? (
                              <span className="flex items-center gap-1 text-[11px] font-bold" style={{ color: "#2F9E44" }}>
                                <Check size={12} /> {lang === "ar" ? "مؤكَّد الدفع" : "Payment confirmed"}
                              </span>
                            ) : status === "pending" ? (
                              <span className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: gold }}>
                                {lang === "ar" ? "بانتظار تأكيد المنشئ" : "Awaiting organizer confirmation"}
                              </span>
                            ) : (
                              <span className="text-[11px]" style={{ color: textMuted }}>{lang === "ar" ? "لم يُسدَّد بعد" : "Not paid yet"}</span>
                            )}
                            {status !== "confirmed" && (
                              <button onClick={() => markSelfPaid(row.monthIndex, m.id)} className="text-[10px] font-bold rounded-full px-2 py-1" style={status === "pending" ? { background: dark ? "#3a2f10" : "#FEF3C7", color: gold } : { background: brand, color: "white" }}>
                                {status === "pending" ? (lang === "ar" ? "تراجع" : "Undo") : (lang === "ar" ? "أنا دفعت" : "I paid")}
                              </button>
                            )}
                            {isOwnerView && status !== "unpaid" && (
                              <button onClick={() => toggleConfirm(row.monthIndex, m.id)} className="w-6 h-6 rounded-full flex items-center justify-center" style={status === "confirmed" ? { background: dark ? "#10241C" : "#DCF5E3", color: "#1F7A33" } : { background: dark ? "#10241C" : "#DCF5E3", color: "#1F7A33" }}>
                                <Check size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}


// خيارات نوع الحالة — يُختار منها عند الإنشاء. الأنواع القائمة على تقسيم
// مصروفات (كافيه/مطعم/قطة/كشتة) كلها تُبنى فوق نفس منطق caseType='trip'
// الأصلي (نفس محرك التسوية بالضبط)، فقط بتسمية مختلفة تناسب السياق —
// طلب مستخدم صريح بدل تسميتها كلها "رحلة" وهذا غير منطقي لبعض الحالات.
const TYPE_OPTIONS = [
  { id: "trip", caseType: "trip", ar: "رحلة جماعية", en: "Group Trip" },
  { id: "cafe", caseType: "trip", ar: "حساب الكافيه", en: "Cafe Bill" },
  { id: "restaurant", caseType: "trip", ar: "حساب المطعم", en: "Restaurant Bill" },
  { id: "qatta", caseType: "trip", ar: "القطة", en: "The Qatta (Hangout)" },
  { id: "kashta", caseType: "trip", ar: "الكشتة", en: "The Kashta (Outing)" },
  { id: "donation", caseType: "donation", ar: "تبرع جماعي", en: "Group Donation" },
  { id: "gift", caseType: "gift", ar: "هدية جماعية", en: "Group Gift" },
  { id: "jamiya", caseType: "jamiya", ar: "الجمعية", en: "Savings Circle (Jam'iya)" },
];
const TRIP_LIKE_IDS = ["trip", "cafe", "restaurant", "qatta", "kashta"];

function NewCaseModal({ t, lang, dark, surface, border, textPrimary, textMuted, inputBg, brand, gold, currency, onClose, onCreate }) {
  const [step, setStep] = useState("type"); // type | details
  const [typeId, setTypeId] = useState("trip");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  // حقول الجمعية فقط — لاحظ: لا يوجد حقل "مدة" مستقل هنا عمدًا (راجع تعليق computeJamiyaSchedule)
  const [shareValue, setShareValue] = useState("");
  const [paymentDay, setPaymentDay] = useState("1");
  const [startMonth, setStartMonth] = useState(String(new Date().getMonth() + 1));
  const [startYear, setStartYear] = useState(String(new Date().getFullYear()));

  const selected = TYPE_OPTIONS.find((o) => o.id === typeId);
  const typeLabel = lang === "ar" ? selected.ar : selected.en;

  function pickType(id) {
    setTypeId(id);
    setStep("details");
  }
  function submit() {
    if (!name.trim()) return;
    if (selected.caseType === "jamiya") {
      const shareValueMinor = toMinor(shareValue);
      if (shareValueMinor <= 0) return;
      onCreate({
        type: "jamiya",
        name: name.trim(),
        goalAmountMinor: null,
        jamiya: {
          shareValueMinor,
          paymentDay: Math.min(28, Math.max(1, parseInt(paymentDay, 10) || 1)),
          startMonth: Math.min(12, Math.max(1, parseInt(startMonth, 10) || 1)),
          startYear: parseInt(startYear, 10) || new Date().getFullYear(),
        },
      });
      return;
    }
    onCreate({ type: selected.caseType, typeLabelAr: selected.ar, typeLabelEn: selected.en, name: name.trim(), goalAmountMinor: goal ? toMinor(goal) : null });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.45)" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: surface }} className="w-full max-w-md rounded-t-3xl p-5 pb-7 max-h-[85vh] overflow-y-auto relative">
        <div className="w-10 h-1.5 rounded-full mx-auto mb-4" style={{ background: border }} />
        <button onClick={onClose} className="absolute top-4 left-4 w-8 h-8 rounded-full flex items-center justify-center" style={{ background: inputBg, color: textPrimary }} aria-label={lang === "ar" ? "إلغاء" : "Cancel"}>
          <X size={16} />
        </button>

        {step === "type" && (
          <>
            <h3 className="display-font text-lg font-bold mb-4">{lang === "ar" ? "حالة جديدة" : "New Case"}</h3>

            <p className="text-[11px] font-semibold mb-1.5" style={{ color: brand }}>{lang === "ar" ? "تقسيم مصروفات" : "Split expenses"}</p>
            <div className="grid grid-cols-2 gap-2 mb-4">
              {TYPE_OPTIONS.filter((o) => TRIP_LIKE_IDS.includes(o.id)).map((o) => (
                <button key={o.id} onClick={() => pickType(o.id)} className="text-right rounded-xl px-3 py-3 text-xs font-bold"
                  style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
                  {lang === "ar" ? o.ar : o.en}
                </button>
              ))}
            </div>

            <p className="text-[11px] font-semibold mb-1.5" style={{ color: brand }}>{lang === "ar" ? "جمع مبلغ نحو هدف" : "Collect money toward a goal"}</p>
            <div className="space-y-2 mb-4">
              {TYPE_OPTIONS.filter((o) => o.id === "donation" || o.id === "gift").map((o) => (
                <button key={o.id} onClick={() => pickType(o.id)} className="w-full text-right rounded-xl px-4 py-3.5 text-sm font-bold"
                  style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
                  {lang === "ar" ? o.ar : o.en}
                </button>
              ))}
            </div>

            <p className="text-[11px] font-semibold mb-1.5" style={{ color: brand }}>{lang === "ar" ? "ادخار دوري" : "Recurring savings"}</p>
            <button onClick={() => pickType("jamiya")} className="w-full text-right rounded-xl px-4 py-3.5 text-sm font-bold"
              style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
              {lang === "ar" ? "الجمعية" : "Savings Circle (Jam'iya)"}
            </button>
          </>
        )}

        {step === "details" && selected.caseType !== "jamiya" && (
          <>
            <h3 className="display-font text-lg font-bold mb-4">{typeLabel}</h3>
            <label className="text-xs font-semibold" style={{ color: textPrimary }}>
              {lang === "ar" ? "الاسم" : "Name"}
            </label>
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus
              placeholder={selected.caseType === "trip" ? (lang === "ar" ? "مثال: رحلة العقبة" : "e.g. Aqaba Trip") : selected.caseType === "donation" ? (lang === "ar" ? "مثال: تبرع لعائلة محتاجة" : "e.g. Fundraiser for a family in need") : (lang === "ar" ? "مثال: هدية تخرج لسارة" : "e.g. Graduation gift for Sarah")}
              className="w-full mt-1 mb-3 rounded-xl px-3 py-2.5 text-sm outline-none" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }} />

            {selected.caseType !== "trip" && (
              <>
                <label className="text-xs font-semibold" style={{ color: textPrimary }}>
                  {lang === "ar" ? `المبلغ المستهدف بـ${currency} (اختياري)` : `Goal amount in ${currency} (optional)`}
                </label>
                <input value={goal} onChange={(e) => setGoal(e.target.value)} type="number" step="0.001" placeholder="0.000"
                  className="w-full mt-1 mb-3 rounded-xl px-3 py-2.5 text-sm outline-none tabular" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }} />
              </>
            )}

            <div className="flex gap-2 mt-4">
              <button onClick={submit} className="flex-1 rounded-xl py-3 text-sm font-bold text-white transition-transform active:scale-95" style={{ background: brand }}>
                {lang === "ar" ? "إنشاء" : "Create"}
              </button>
              <button onClick={() => setStep("type")} className="flex-1 rounded-xl py-3 text-sm font-semibold" style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
                {lang === "ar" ? "رجوع" : "Back"}
              </button>
            </div>
          </>
        )}

        {step === "details" && selected.caseType === "jamiya" && (
          <>
            <h3 className="display-font text-lg font-bold mb-1">{typeLabel}</h3>
            <p className="text-xs mb-4" style={{ color: textPrimary, opacity: 0.6 }}>
              {lang === "ar" ? "تضيف المشاركين وترتيب استلامهم بعد الإنشاء مباشرة." : "You'll add participants and their payout order right after creating it."}
            </p>

            <label className="text-xs font-semibold" style={{ color: textPrimary }}>{lang === "ar" ? "اسم الجمعية" : "Circle name"}</label>
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder={lang === "ar" ? "مثال: جمعية العائلة" : "e.g. Family Savings Circle"}
              className="w-full mt-1 mb-3 rounded-xl px-3 py-2.5 text-sm outline-none" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }} />

            <div className="grid grid-cols-2 gap-2 mb-3">
              <div>
                <label className="text-xs font-semibold" style={{ color: textPrimary }}>{lang === "ar" ? `قيمة السهم الشهرية بـ${currency}` : `Monthly share value in ${currency}`}</label>
                <input value={shareValue} onChange={(e) => setShareValue(e.target.value)} type="number" step="0.001" placeholder="50.000"
                  className="w-full mt-1 rounded-xl px-3 py-2.5 text-sm outline-none tabular" style={{ background: inputBg, border: `1px solid ${border}`, color: textPrimary }} />
              </div>
              <div>
                <label className="text-xs font-semibold" style={{ color: textPrimary }}>{lang === "ar" ? "يوم السداد (1-28)" : "Payment day (1-28)"}</label>
                <div className="mt-1">
                  <DayReelPicker value={parseInt(paymentDay, 10) || 1} onChange={(d) => setPaymentDay(String(d))}
                    brand={brand} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} border={border} />
                </div>
              </div>
            </div>
            <p className="text-[11px] -mt-2 mb-3" style={{ color: textPrimary, opacity: 0.55 }}>
              {lang === "ar" ? "يعني: كل عضو يدفع قسطه الشهري بحلول يوم السداد من كل شهر." : "Meaning: every member pays their monthly due by the payment day, every month."}
            </p>

            <div className="mb-3 rounded-xl p-3" style={{ background: inputBg }}>
              <p className="text-xs font-semibold" style={{ color: textPrimary }}>
                {lang === "ar" ? "ℹ️ مدة الجمعية تُحسب تلقائيًا" : "ℹ️ Circle duration is calculated automatically"}
              </p>
              <p className="text-[11px] mt-1 leading-relaxed" style={{ color: textPrimary, opacity: 0.65 }}>
                {lang === "ar"
                  ? "كل مشارك تضيفه لاحقًا = شهر استلام واحد بترتيب انضمامه (تقدر تعيد ترتيبهم بالسحب لاحقًا). مثال: 5 مشاركين = جمعية 5 أشهر."
                  : "Each participant you add later = one payout month, in join order (you can drag to reorder them later). Example: 5 participants = a 5-month circle."}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 mb-4">
              <div>
                <label className="text-xs font-semibold" style={{ color: textPrimary }}>{lang === "ar" ? "شهر البداية" : "Start month"}</label>
                <div className="mt-1">
                  <MonthReelPicker value={parseInt(startMonth, 10) || 1} onChange={(m) => setStartMonth(String(m))} lang={lang}
                    brand={brand} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} border={border} />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold" style={{ color: textPrimary }}>{lang === "ar" ? "سنة البداية" : "Start year"}</label>
                <div className="mt-1">
                  <YearReelPicker value={parseInt(startYear, 10) || CURRENT_YEAR_FOR_JAMIYA} onChange={(y) => setStartYear(String(y))}
                    brand={brand} textPrimary={textPrimary} textMuted={textMuted} inputBg={inputBg} minYear={CURRENT_YEAR_FOR_JAMIYA - 1} />
                </div>
              </div>
            </div>

            <div className="flex gap-2 mt-2">
              <button onClick={submit} className="flex-1 rounded-xl py-3 text-sm font-bold text-white transition-transform active:scale-95" style={{ background: brand }}>
                {lang === "ar" ? "إنشاء" : "Create"}
              </button>
              <button onClick={() => setStep("type")} className="flex-1 rounded-xl py-3 text-sm font-semibold" style={{ background: inputBg, color: textPrimary, border: `1px solid ${border}` }}>
                {lang === "ar" ? "رجوع" : "Back"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

