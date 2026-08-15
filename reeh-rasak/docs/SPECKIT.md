# Spec-Kit: تطبيق «ريّح راسك»
### حزمة مواصفات تنفيذية كاملة — جاهزة للتنفيذ عبر نماذج ذكاء اصطناعي رخيصة (Cheap LLMs)

**صاحب المشروع:** أمجد حمودة
**الاسم التجاري:** ريّح راسك
**نوع الوثيقة:** Spec-Kit (Constitution → Specify → Plan → Tasks → Tests)
**الهدف من هذه الوثيقة:** تمكين أي مبرمج أو نموذج ذكاء اصطناعي (حتى النماذج الرخيصة أو المحدودة القدرة الاستدلالية) من تنفيذ المشروع كاملًا **بدون الحاجة لأي قرار غامض**. كل قسم مكتوب بشكل حاسم (لا اجتهاد، لا تخمين).

> **قاعدة الاستخدام مع النماذج الرخيصة:** لا تُعطِ النموذج الملف كاملًا دفعة واحدة. أعطِه *قسمًا واحدًا فقط* في كل مرة (راجع قسم "٩. طريقة التغذية للنماذج الرخيصة" في النهاية) مع رابط الملف الحالي في المستودع، واطلب منه تنفيذ "Task ID" واحد فقط، ثم راجع الناتج قبل الانتقال للتالي.

---

## الفهرس

0. البنية العامة للمستودع (Repo Layout)
1. الدستور (Constitution) — القواعد التي لا يجوز لأي نموذج مخالفتها
2. المواصفة الوظيفية (Specification) — كل ميزة كـ User Story + Acceptance Criteria
3. نموذج البيانات (Data Model / ERD) + مخطط SQL كامل
4. منطق الحساب المالي (Settlement Engine) — Pseudocode دقيق قابل للترجمة المباشرة لكود
5. عقود الـ API (API Contracts) — كل Endpoint بمدخلاته ومخرجاته
6. المخطط التقني (Technical Plan) — الحزم التقنية، البنية، المتغيرات البيئية
7. تقسيم المهام (Tasks) — قائمة تنفيذية مرقمة قابلة للتنفيذ مهمة تلو الأخرى
8. خطة الاختبار (Test Plan) — حالات اختبار حاسمة للتسوية المالية
9. طريقة التغذية للنماذج الرخيصة (Execution Protocol)

---

## 0. البنية العامة للمستودع (Repo Layout)

```
reeh-rasak/
├── apps/
│   └── web/                      # Next.js 14+ (App Router) — PWA
│       ├── app/
│       │   ├── (auth)/
│       │   ├── (dashboard)/
│       │   ├── case/[code]/
│       │   ├── api/               # Route Handlers (أو استدعاء backend منفصل)
│       │   └── layout.tsx
│       ├── components/
│       ├── lib/
│       │   ├── settlement/        # محرك التسوية (معزول تمامًا، بدون UI)
│       │   ├── money/             # التعامل مع الأرقام المالية (Decimal)
│       │   └── i18n/
│       ├── public/
│       │   ├── manifest.json
│       │   └── icons/
│       └── messages/              # ar.json / en.json
├── packages/
│   └── settlement-engine/         # منطق حساب التسوية كحزمة مستقلة قابلة للاختبار
│       ├── src/
│       │   ├── calculateShares.ts
│       │   ├── calculateBalances.ts
│       │   ├── simplifyDebts.ts
│       │   └── types.ts
│       └── tests/
├── supabase/                      # أو backend/ إذا استُخدم NestJS بدلًا من Supabase
│   ├── migrations/
│   └── functions/
├── docs/
│   └── SPECKIT.md                 # هذا الملف نفسه
└── README.md
```

**قرار معماري ثابت (غير قابل للنقاش من قبل النموذج المنفذ):**
محرك التسوية (`settlement-engine`) يجب أن يكون **دالة نقية (pure functions)** بدون أي اتصال بقاعدة بيانات أو واجهة، تستقبل مصفوفة مصروفات ومشاركين وتُرجع نتيجة حساب. هذا يسمح باختباره بشكل مستقل تمامًا، وهذا هو أهم جزء في المشروع من ناحية الصحة (Correctness).

---

## 1. الدستور (Constitution)

هذه قواعد **صارمة** يجب أن يلتزم بها أي تنفيذ، ولا يجوز لأي Task لاحق مخالفتها. أي نموذج ذكاء اصطناعي ينفذ جزءًا من المشروع يجب أن يراجع هذا القسم أولًا.

### C1 — الدقة المالية
- ممنوع استخدام `number`/`float` العادي في JavaScript لأي عملية حسابية مالية (قسمة، جمع نسب، توزيع).
- يجب تخزين كل المبالغ كأعداد صحيحة (Integer) بوحدة "أصغر جزء من العملة" (fils / cents)، أي: `45.750 دينار` تُخزَّن كـ `45750`.
- عند القسمة غير المتساوية (مثال: 100 دينار على 3 أشخاص)، يجب توزيع الكسر المتبقي (الـ Remainder) على أول N أشخاص بترتيب ثابت (حسب `participant_id` تصاعديًا) بحيث يكون مجموع الحصص = المبلغ الأصلي تمامًا (لا فقدان ولا زيادة ولو بجزء من مليم).
- كل عملية حسابية للتسوية يجب أن تمر عبر `packages/settlement-engine` فقط. ممنوع تكرار منطق الحساب في الواجهة.

### C2 — العزل بين الحالات (Case Isolation)
- كل استعلام لقاعدة البيانات يخص مصروفات/مشاركين/نشاط يجب أن يكون مقيّدًا بـ `case_id`. يُفعَّل Row Level Security (RLS) على مستوى القاعدة وليس فقط على مستوى التطبيق.
- لا يجوز لأي مستخدم قراءة بيانات حالة لم يُقبَل فيها كعضو (`member_status = 'approved'`) أو ليس صاحبها.

### C3 — لا حذف فعلي للبيانات المالية
- المصروفات لا تُحذف فعليًا (`hard delete`) من القاعدة؛ بل تُعلَّم بـ `deleted_at` (Soft Delete) وتبقى في سجل النشاط.
- سجل النشاط (`activity_log`) هو Append-Only: ممنوع تعديل أو حذف أي سطر فيه.

### C4 — الصلاحيات
- نوعان فقط من الأدوار داخل الحالة: `owner` و `member`. لا أدوار إضافية إلا إذا صرّح المستخدم بذلك لاحقًا (خارج نطاق هذه النسخة).
- `member` يستطيع تعديل/حذف مصروفاته هو فقط (`expense.paid_by = current_user OR expense.created_by = current_user`، حسب القرار في القسم ٢-٨).
- `owner` يملك صلاحية كاملة على الحالة والمصروفات والمشاركين.

### C5 — اللغة والاتجاه
- كل نص ثابت في الواجهة يُقرأ من ملفات ترجمة (`ar.json`, `en.json`) — ممنوع نص Hardcoded داخل المكوّنات.
- `dir="rtl"` عند العربية، `dir="ltr"` عند الإنجليزية، تُحدَّد على مستوى `<html>` في `layout.tsx`.

### C6 — عدم الاعتماد على اللون فقط
- أي عنصر يستخدم لونًا للدلالة على حالة مالية (له/عليه) يجب أن يرافقه نص واضح دائمًا (مثال: "له ٣٥٫٥٠ د.أ") — هذا إلزامي في كل مكوّن UI يعرض أرصدة.

### C7 — منع التكرار (Idempotency)
- كل عملية إنشاء (مصروف، حالة، طلب انضمام) يجب أن ترسل `idempotency_key` (UUID يُنشأ في الواجهة عند بدء العملية) من العميل، ويُرفض الطلب إذا كان المفتاح مُستخدَمًا من قبل لنفس المستخدم خلال آخر ٢٤ ساعة.

### C8 — عدم كسر الميزات الحالية
- أي Task جديد يُنفَّذ يجب ألا يُعدّل أو يحذف كودًا خاصًا بميزة منجزة سابقًا إلا إذا كان ذلك مطلوبًا صراحة في نص المهمة.

---

## 2. المواصفة الوظيفية (Specification)

كل ميزة مكتوبة بصيغة: **كمستخدم [كذا] أريد [كذا] لكي [كذا]** + **معايير قبول (Acceptance Criteria)** بصيغة Given/When/Then. رقم الميزة (FR-xx) يُستخدم لاحقًا في قسم Tasks للربط.

### FR-01: إنشاء هوية المستخدم الأساسية
**كمستخدم جديد** أريد إدخال اسمي عند أول استخدام **لكي** يتعرف عليّ التطبيق تلقائيًا في كل حالة أدخلها لاحقًا.

- Given مستخدم يفتح التطبيق لأول مرة (لا يوجد `user_id` محفوظ محليًا/في الجلسة)
- When يُطلب منه إدخال اسمه الأساسي (`display_name`)
- Then يُنشأ سجل `users` جديد، ويُحفظ معرّفه في الجلسة/الجهاز، ولا يُطلب منه إدخال الاسم مرة أخرى.

**قيود:**
- الاسم الأساسي: نص من ٢ إلى ٥٠ حرفًا، لا يقبل حقلًا فارغًا.
- لا يوجد بريد إلكتروني أو كلمة مرور إلزامية في هذه المرحلة (انظر FR-24 لاستعادة الحساب).

### FR-02: إنشاء حالة جديدة
**كمستخدم** أريد إنشاء حالة مصروفات جديدة بأي اسم أختاره **لكي** أدير مصروفات أي غرض (رحلة، شراء، سكن...).

- Given مستخدم مسجَّل (لديه `user_id`)
- When يملأ نموذج إنشاء حالة: `name` (إلزامي)، `currency` (إلزامي، افتراضي JOD)، `description` (اختياري)، `privacy_settings`
- Then يُنشأ سجل `cases` جديد، يصبح صاحبه (`owner_id = user_id`)، ويُولَّد `share_code` عشوائي فريد مكوَّن من ٦ خانات (أحرف كبيرة + أرقام، باستثناء الأحرف المتشابهة بصريًا: `0,O,1,I,L`).
- Then يُضاف صاحب الحالة تلقائيًا كمشارك (`case_members`) بحالة `approved`.

**قاعدة توليد الرمز:** يجب التحقق من عدم تكرار `share_code` عبر كل الحالات النشطة قبل الحفظ (unique constraint في القاعدة + إعادة محاولة عند التعارض).

### FR-03: الانضمام إلى حالة عبر الرمز
**كمستخدم** أريد إدخال رمز مشاركة **لكي** أطلب الانضمام لحالة دون إعادة كتابة اسمي.

- Given مستخدم لديه `user_id` ويدخل `share_code` صحيحًا
- When يضغط "انضمام"
- Then يُنشأ سجل `case_members` بحالة `pending`، ويظهر اسمه الأساسي تلقائيًا كاقتراح لاسمه في هذه الحالة (قابل للتعديل — انظر FR-05).
- Given `share_code` غير موجود
- Then تظهر رسالة خطأ واضحة "الرمز غير صحيح" (بدون تفاصيل تقنية).
- Given المستخدم عضو مسبقًا في هذه الحالة (بأي حالة عضوية)
- Then لا يُنشأ طلب جديد؛ يُعرض عليه وضعه الحالي (pending / approved / rejected).

### FR-04: موافقة صاحب الحالة على الانضمام
**كصاحب حالة** أريد رؤية طلبات الانضمام والموافقة أو الرفض **لكي** أتحكم بمن يدخل حالتي.

- Given صاحب حالة لديه طلبات `pending`
- Then تظهر له قائمة الطلبات مع اسم كل طالب.
- When يضغط "موافقة"
- Then تتحول حالة العضوية إلى `approved`، ويُسجَّل الحدث في `activity_log`، ويصبح بإمكان العضو رؤية/إضافة مصروفات (حسب إعدادات الخصوصية).
- When يضغط "رفض"
- Then تتحول الحالة إلى `rejected`، ولا يستطيع العضو رؤية بيانات الحالة، لكنه يستطيع محاولة الانضمام مرة أخرى لاحقًا (يُعاد الطلب إلى `pending` عند إعادة إدخال الرمز).

### FR-05: اسم مخصص داخل الحالة
**كعضو** أريد اختيار اسم مختلف داخل حالة معينة فقط **لكي** يعرفني الآخرون بلقب مناسب لتلك الحالة دون تغيير اسمي الأساسي.

- Given عضو داخل حالة (`case_members` سجل موجود له)
- When يُعدّل `display_name_in_case`
- Then يظهر هذا الاسم فقط داخل نطاق هذه الحالة (المصروفات، التسوية، النشاط)، بينما `users.display_name` (الأساسي) يبقى دون تغيير ويظهر في كل الحالات الأخرى.
- **قاعدة تخزين:** `case_members.display_name_in_case` يكون `NULL` افتراضيًا (يعني: استخدم `users.display_name`)، ويُملأ فقط عند التخصيص الصريح.

### FR-06: قائمة المشاركين وملخصهم المالي
**كعضو** أريد رؤية كل المشاركين وحالتهم المالية **لكي** أفهم الوضع دون حسابات يدوية.

لكل مشارك (`approved` فقط) تُعرض:
- الاسم (المخصص للحالة أو الأساسي).
- الصورة (إن وجدت — رابط `avatar_url`، اختياري في هذه النسخة الأولى، يمكن تأجيله).
- إجمالي ما دفعه (`total_paid`).
- حصته الحالية (`current_share`).
- رصيده (`balance = total_paid - current_share`؛ موجب = "له"، سالب = "عليه"، صفر = متوازن).
- حالة العضوية (approved/pending) — تظهر فقط لصاحب الحالة.

### FR-07: إضافة مصروف
**كعضو** أريد تسجيل مصروف بخطوات قليلة **لكي** أوثّق ما دفعته بسرعة.

نموذج الإدخال:
| الحقل | إلزامي | النوع | ملاحظات |
|---|---|---|---|
| `title` (ماذا تم شراؤه) | نعم | نص، ١-١٠٠ حرف | حر بدون قائمة مغلقة (راجع FR-08) |
| `amount` | نعم | رقم موجب > 0 | يُدخَل كعدد عشري ويُحوَّل داخليًا لأصغر وحدة (fils) |
| `paid_by` | نعم | مرجع لعضو واحد أو أكثر | الحالة الافتراضية: الشخص الذي يُدخل العملية |
| `beneficiaries` | نعم | "الجميع" (افتراضي) أو قائمة أعضاء محددين | راجع FR-09 و FR-10 |
| `notes` | لا | نص حر | |

- When يُحفظ المصروف
- Then يُنشأ سجل `expenses` مرتبط بـ `case_id`، `created_by = current_user`، `created_at = now()`.
- Then تُعاد حساب كل الأرصدة والتسوية فورًا (راجع القسم ٤) وتُبثّ التحديثات لكل المشاركين المتصلين (Realtime).
- **يجب إرسال `idempotency_key` مع كل طلب (راجع C7).**

### FR-08: أنواع المصروفات حرة النص
لا توجد قائمة تصنيفات مغلقة إلزامية. حقل `title` نص حر بالكامل. (حقل `category` اختياري يُضاف لاحقًا كميزة إضافية Nice-to-have، **خارج النطاق الإلزامي للنسخة الأولى**).

### FR-09: توزيع المصروف على "الجميع" (Default)
- Given مصروف بمستفيدين = "الجميع"
- Then المستفيدون = كل الأعضاء بحالة `approved` **وقت حساب التسوية** (⚠️ عُدِّل بتاريخ 2026-08-10: كانت تُخزَّن كقائمة صريحة `expense_beneficiaries` ثابتة وقت الإنشاء؛ الآن تُحسب ديناميكيًا في كل مرة، فتشمل من ينضم لاحقًا حتى لو كان المصروف قديمًا — راجع FR-15 المُحدَّثة للتفاصيل والسبب).

### FR-10: توزيع المصروف على أشخاص محددين
- Given المستخدم اختار "أشخاص محددون"
- Then يُطلب منه تحديد ٢ أعضاء على الأقل (لا يجوز مستفيد واحد فقط لمصروف "مشترك" — إن كان لشخص واحد فقط فهذا ليس مصروفًا مشتركًا وليس له تأثير على التسوية، لكن يُسمح تقنيًا بحفظه لأغراض التوثيق فقط دون توزيع).
- Then يُنشأ سجل `expense_beneficiaries` واحد لكل مستفيد محدَّد، بحصة متساوية افتراضيًا (توزيع غير متساوٍ للحصص = **خارج النطاق الإلزامي للنسخة الأولى**؛ يُذكر كـ Future Enhancement في القسم ٧).

### FR-11: دعم دافع متعدد لنفس المصروف
- يُسمح بأن يكون `paid_by` أكثر من شخص لنفس المصروف (مثال: أحمد ومحمد دفعا الفندق معًا 90/90). في هذه الحالة يُنشأ سجل `expense_payers` (`expense_id`, `member_id`, `amount_paid`) بدلًا من حقل واحد، ومجموع `amount_paid` يجب أن يساوي `expenses.amount` تمامًا (تحقق في الخادم قبل الحفظ).

### FR-12: التسوية الفورية (Live Settlement)
راجع القسم ٤ (منطق الحساب) للخوارزمية الدقيقة. المطلوب وظيفيًا:
- أي إضافة/تعديل/حذف مصروف يُعيد حساب: `total_expenses`, `share` لكل عضو، `total_paid` لكل عضو، `balance` لكل عضو، وخطة الدفع (Settlement Plan).
- التحديث يظهر لكل المشاركين المتصلين خلال ثوانٍ (Realtime Subscription)، بدون Refresh يدوي.

### FR-13: نظام الألوان المتدرج للأرصدة
- تُحسب نسبة `|balance| / average_share` (أو نسبة إلى أعلى رصيد مطلق في الحالة) لتحديد درجة اللون من 4 درجات:
  - `0` (متوازن، فرق < 1% من متوسط الحصة): لون محايد (رمادي).
  - درجة خفيفة: `0–33%` من أعلى فرق في الحالة.
  - درجة متوسطة: `34–66%`.
  - درجة قوية: `67–100%`.
- لونان أساسيان فقط: أخضر (له) بدرجاته، وأحمر/برتقالي (عليه) بدرجاته — يجب اختبارهما بمحاكي عمى الألوان (Color Blindness Simulator) للتأكد من التمييز، ويُرافق كل قيمة نص صريح دائمًا (C6).

### FR-14: خطة أفضل تسوية (Debt Simplification)
راجع القسم ٤ للخوارزمية. النتيجة تُعرض كقائمة: "فلان يدفع X لفلان"، وتنتهي بـ "التسوية مكتملة" فقط عندما تكون كل الأرصدة = صفر ضمن هامش التقريب المسموح (0 fils بالضبط، لا هامش تقريب لأن الحسابات integer-based).

### FR-15: إعادة الحساب عند التغييرات اللاحقة
- عند تعديل/حذف مصروف: تُعاد حساب التسوية بالكامل من الصفر (Full Recompute)، وليس Patch جزئي — هذا يضمن الصحة دائمًا (Correctness over micro-optimization).
- **⚠️ قرار مُعدَّل بتاريخ 2026-08-10 (يُلغي الجملة الأصلية أدناه) — بناءً على قرار صريح من صاحب المشروع بعد الإبلاغ عن سلوك غير متوقَّع بالتسوية:**
  عند انضمام عضو جديد (`approved`)، **يشمله تلقائيًا كل مصروف بوضع `beneficiary_mode = 'all'`، حتى المصروفات القديمة التي أُنشئت قبل انضمامه.** "الجميع" تعني دائمًا "كل الأعضاء المعتمَدين حاليًا وقت حساب التسوية"، لا "من كان عضوًا وقت إنشاء المصروف". التنفيذ: لا تُخزَّن قائمة مستفيدين مجمَّدة لمصروفات `'all'` إطلاقًا؛ تُحسب ديناميكيًا في كل استدعاء تسوية (راجع `apps/web/lib/settlement/getCaseSettlement.ts` و`supabase/migrations/0004_dynamic_all_beneficiaries.sql`).
  أما مصروف بوضع `'specific'` فيبقى **كما كان تمامًا** — مجمَّدًا على القائمة الصريحة التي اختارها منشئه وقت الإنشاء، لأنه اختيار متعمَّد ولا معنى لإعادة حسابه تلقائيًا عند انضمام عضو جديد لم يُقصَد أصلًا إشراكه في ذلك المصروف بالذات.
  ~~الجملة الأصلية الملغاة: "لا تتأثر المصروفات القديمة (لأن المستفيدين مخزَّنون صراحة وقت الإنشاء — FR-09)، فقط المصروفات الجديدة تشمله."~~
- عند خروج/إزالة عضو له رصيد غير صفري: **قرار حاسم:** يُمنع حذف العضو فعليًا؛ بدلاً من ذلك تتغير حالته إلى `removed` وتبقى مصروفاته وحصصه التاريخية كما هي في السجل، لكنه لا يظهر في قوائم "إضافة مصروف جديد" كمستفيد افتراضي ضمن "الجميع" بعد تاريخ إزالته (ولا في حساب مصروفات "الجميع" الديناميكي بعد إزالته أيضًا، بما أنه لم يعد `approved`).

### FR-16: سجل المصروفات
عرض قائمة كل المصروفات (غير المحذوفة) مرتبة تنازليًا حسب التاريخ، وكل بند يعرض: العنوان، المبلغ، الدافع (أو الدافعون)، المستفيدون، التاريخ/الوقت، من أدخلها، وقت آخر تعديل (إن وُجد).

### FR-17: صلاحيات صاحب الحالة والعضو
- Owner: قبول/رفض أعضاء، تعديل بيانات الحالة، إزالة أعضاء، تعديل/حذف أي مصروف، إغلاق/إعادة فتح الحالة، إدارة الإعدادات.
- Member: إضافة مصروفاته، تعديل/حذف **مصروفاته فقط** (حيث `expense.created_by = member.id`)، مشاهدة كل المصروفات/الحسابات/التسوية (ما لم تمنعه إعدادات الخصوصية قبل الموافقة على انضمامه).
- **قرار حاسم بخصوص "من دفع" مقابل "من أدخل":** صلاحية التعديل تُبنى على `created_by` (من أدخل العملية في النظام)، وليس على `paid_by` (فقد يُدخل شخص مصروفًا نيابة عن شخص آخر دفعه فعليًا). هذا القرار يُحسم هنا نهائيًا لتفادي غموض لاحق.

### FR-18: سجل النشاط (Audit Log)
كل حدث من الأحداث التالية يُسجَّل بشكل Append-Only في `activity_log`: إنشاء حالة، طلب انضمام، قبول/رفض عضو، إضافة/تعديل/حذف مصروف (مع القيمة السابقة والجديدة لأي تعديل)، إغلاق/إعادة فتح حالة، إزالة عضو.
صيغة كل سطر: `actor_id`, `action_type`, `target_type`, `target_id`, `old_value (jsonb, nullable)`, `new_value (jsonb, nullable)`, `created_at`.

### FR-19: كشف المشتريات النهائي
شاشة/تصدير يعرض: اسم الحالة، قائمة كل المصروفات (العنوان، المبلغ، الدافع)، والإجمالي الكلي. يُبنى من نفس بيانات FR-16 مع تنسيق للعرض والمشاركة.

### FR-20: مشاركة كشف المشتريات / التسوية / الملخص الشامل
ثلاثة أزرار منفصلة، كل منها يولّد نصًا منسّقًا (Plain Text) ويستدعي `navigator.share()` (Web Share API) إن كان مدعومًا، وإلا يعرض زر "نسخ النص" كبديل.
- **مشاركة كشف المشتريات**: قائمة المصروفات + الإجمالي (نص كما في المثال ١٩ بالوثيقة الأصلية).
- **مشاركة التسوية**: اسم الحالة، الإجمالي، عدد المشاركين، حصة الشخص، خطة الدفع (من له/عليه)، وسطر "التسوية مكتملة" إن انطبق.
- **مشاركة ملخص الحالة**: دمج الاثنين + بيانات المشاركين والحصص.

### FR-21: إغلاق الحالة وإعادة فتحها
- Owner فقط يستطيع "إنهاء الحالة" → `status = 'closed'`. لا حذف للبيانات. لا يُمنع إضافة مصروفات فنيًا من قاعدة البيانات، لكن الواجهة تمنع الإضافة/التعديل ما لم يُعِد Owner فتحها (`status = 'active'`).

### FR-22: الحالات السابقة والبحث
قائمة حالات المستخدم مقسّمة (نشطة / مغلقة)، مع بحث بالاسم، التاريخ، المشاركين، والحالة (مفتوحة/مغلقة).

### FR-23: نظام مساعدة سياقي
أيقونة "؟" بجانب كل عنصر معقّد (المستفيدون، له/عليه) تفتح Tooltip/Popover بنص مختصر (النصوص محددة في الوثيقة الأصلية القسم ٢٦، تُنقل كما هي إلى ملفات الترجمة `help.json`)، بالإضافة إلى صفحة "كيف أستخدم ريّح راسك؟" منفصلة تجمع كل الأسئلة.

### FR-24: استعادة الحساب عند تغيير الجهاز
**قرار حاسم للنسخة الأولى:** الهوية تُربط برقم هاتف عبر OTP (SMS) كحد أدنى آمن وبسيط (لا تعقيد كلمات مرور)، ويُستخدم كوسيلة استعادة عند تغيير الجهاز. (إن تعذّر تفعيل SMS Provider في مرحلة الـ MVP، البديل المؤقت: رابط استعادة عبر بريد إلكتروني اختياري — يجب اختيار واحد فقط قبل بدء التنفيذ، راجع Task T-02).

### FR-25: العملات
القيم المدعومة في النسخة الأولى: `JOD` (افتراضي)، `USD`، `EUR`، `SAR`. تُحدَّد وقت إنشاء الحالة ولا تتغير بعد أول مصروف (راجع القسم ٤٩ من الوثيقة الأصلية) — القرار الحاسم: **العملة تُقفَل تلقائيًا (read-only) بمجرد وجود مصروف واحد على الأقل في الحالة**.

### FR-26: منع تكرار الطلبات (Idempotency) — تفصيل تنفيذي
راجع C7. تُنفَّذ عبر جدول `idempotency_keys (key UUID PRIMARY KEY, user_id, endpoint, created_at)` أو عبر unique constraint مركّب على الخادم.

### FR-27: PWA وقابلية التثبيت
`manifest.json` كامل (اسم، أيقونات بأحجام متعددة، `display: standalone`، ألوان الثيم)، وService Worker أساسي (Cache-first للأصول الثابتة، Network-first للبيانات) — لا يتطلب متجر تطبيقات.

---

## 3. نموذج البيانات (Data Model)

### ERD نصي (العلاقات)

```
users (1) ──< (N) cases            [owner_id]
users (1) ──< (N) case_members     [user_id]
cases (1) ──< (N) case_members     [case_id]
cases (1) ──< (N) expenses         [case_id]
expenses (1) ──< (N) expense_payers        [expense_id]
expenses (1) ──< (N) expense_beneficiaries [expense_id]
case_members (1) ──< (N) expense_payers        [member_id]
case_members (1) ──< (N) expense_beneficiaries [member_id]
cases (1) ──< (N) activity_log     [case_id]
users (1) ──< (N) activity_log     [actor_id]
```

### مخطط SQL كامل (PostgreSQL / Supabase-compatible)

```sql
-- ============ users ============
create table users (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(display_name) between 2 and 50),
  phone text unique,               -- لاستعادة الحساب (FR-24)
  avatar_url text,
  locale text not null default 'ar' check (locale in ('ar','en')),
  created_at timestamptz not null default now()
);

-- ============ cases ============
create table cases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users(id),
  name text not null check (char_length(name) between 1 and 100),
  description text,
  currency text not null default 'JOD' check (currency in ('JOD','USD','EUR','SAR')),
  share_code text not null unique check (char_length(share_code) = 6),
  status text not null default 'active' check (status in ('active','closed')),
  privacy_settings jsonb not null default '{"require_approval": true, "members_can_view_before_approval": false}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_cases_share_code on cases(share_code);
create index idx_cases_owner on cases(owner_id);

-- ============ case_members ============
create table case_members (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id) on delete cascade,
  user_id uuid not null references users(id),
  display_name_in_case text,          -- NULL = استخدم users.display_name (FR-05)
  status text not null default 'pending' check (status in ('pending','approved','rejected','removed')),
  role text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  unique (case_id, user_id)
);
create index idx_members_case on case_members(case_id);
create index idx_members_status on case_members(case_id, status);

-- ============ expenses ============
create table expenses (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  amount_minor bigint not null check (amount_minor > 0),  -- بأصغر وحدة عملة (fils/cents)
  beneficiary_mode text not null check (beneficiary_mode in ('all','specific')),
  notes text,
  created_by uuid not null references case_members(id),
  idempotency_key uuid not null,
  deleted_at timestamptz,             -- Soft delete (C3)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (case_id, created_by, idempotency_key)
);
create index idx_expenses_case on expenses(case_id) where deleted_at is null;

-- ============ expense_payers ============
-- دافع واحد أو أكثر لكل مصروف (FR-11)
create table expense_payers (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references expenses(id) on delete cascade,
  member_id uuid not null references case_members(id),
  amount_paid_minor bigint not null check (amount_paid_minor > 0),
  unique (expense_id, member_id)
);
-- CHECK لاحق على مستوى التطبيق: SUM(amount_paid_minor) لكل expense_id = expenses.amount_minor

-- ============ expense_beneficiaries ============
-- مستفيدون مخزَّنون صراحة وقت الإنشاء (FR-09, FR-15)
create table expense_beneficiaries (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references expenses(id) on delete cascade,
  member_id uuid not null references case_members(id),
  share_minor bigint not null check (share_minor >= 0),  -- حصة هذا المستفيد من هذا المصروف تحديدًا
  unique (expense_id, member_id)
);

-- ============ activity_log ============
create table activity_log (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id) on delete cascade,
  actor_id uuid not null references users(id),
  action_type text not null,   -- 'case_created' | 'member_join_requested' | 'member_approved' | ...
  target_type text not null,   -- 'case' | 'member' | 'expense'
  target_id uuid,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);
create index idx_activity_case on activity_log(case_id, created_at desc);

-- ============ idempotency_keys ============
create table idempotency_keys (
  key uuid primary key,
  user_id uuid not null references users(id),
  endpoint text not null,
  created_at timestamptz not null default now()
);
```

**ملاحظة إلزامية:** كل الحقول المالية `..._minor` تُخزَّن كـ `bigint` (integer)، ولا تُخزَّن أبدًا كـ `numeric`/`float`. التحويل من/إلى القيمة المعروضة (`45.750`) يتم فقط في طبقة العرض (`lib/money`).

### سياسات RLS (مثال جوهري يجب تطبيقه على كل الجداول ذات الصلة)

```sql
alter table expenses enable row level security;

create policy "read own case expenses"
on expenses for select
using (
  exists (
    select 1 from case_members cm
    where cm.case_id = expenses.case_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

create policy "member edits own expense, owner edits any"
on expenses for update
using (
  exists (
    select 1 from case_members cm
    where cm.id = expenses.created_by and cm.user_id = auth.uid()
  )
  or
  exists (
    select 1 from cases c
    where c.id = expenses.case_id and c.owner_id = auth.uid()
  )
);
```

(نفس المبدأ يُكرَّر على `case_members`, `expense_payers`, `expense_beneficiaries`, `activity_log` — كل سياسة تُشتق من انتماء `case_id` لعضوية معتمدة للمستخدم الحالي.)

---

## 4. منطق الحساب المالي (Settlement Engine) — Pseudocode دقيق

> هذا القسم هو **الأهم في كامل المشروع**. يُترجم حرفيًا إلى TypeScript في `packages/settlement-engine`. أي انحراف عنه يعتبر خطأ حرجًا (Critical Bug).

### 4.1 المدخلات

```typescript
type Member = { id: string; name: string };

type Expense = {
  id: string;
  amountMinor: number;              // integer فقط
  payers: { memberId: string; amountPaidMinor: number }[]; // sum = amountMinor
  beneficiaries: { memberId: string }[];  // بدون shareMinor بعد — يُحسب أدناه
};

type SettlementInput = {
  members: Member[];       // approved فقط، مرتبين حسب id تصاعديًا لضمان ثبات توزيع الباقي (Remainder)
  expenses: Expense[];     // غير المحذوفة فقط (deleted_at IS NULL)
};
```

### 4.2 خطوة ١: حساب حصة كل مستفيد لكل مصروف (توزيع الكسر بدقة)

```
function distributeShareEqually(amountMinor: int, beneficiaryIds: string[]): Map<memberId, shareMinor>
  n = beneficiaryIds.length
  base = floor(amountMinor / n)
  remainder = amountMinor - (base * n)     // 0 <= remainder < n

  // رتّب beneficiaryIds تصاعديًا حسب memberId لضمان ثبات النتيجة عبر كل الاستدعاءات
  sortedIds = sort(beneficiaryIds)

  result = {}
  for i, id in enumerate(sortedIds):
    result[id] = base + (1 if i < remainder else 0)
    // أول `remainder` أشخاص (بالترتيب الثابت) يحصلون على fils إضافي واحد

  // تحقق إلزامي (Assertion):
  assert sum(result.values()) == amountMinor
  return result
```

**مثال:** مصروف 100 (أي 100 fils أو ما يعادلها) على 3 مستفيدين → base=33، remainder=1 → [34, 33, 33] بالترتيب الثابت. المجموع = 100 بالضبط.

### 4.3 خطوة ٢: حساب `total_paid` و `total_share` لكل عضو

```
function calculateBalances(input: SettlementInput): Map<memberId, {paid, share, balance}>
  paidMap = zero-initialized map لكل member.id
  shareMap = zero-initialized map لكل member.id

  for expense in input.expenses:
    for payer in expense.payers:
      paidMap[payer.memberId] += payer.amountPaidMinor

    beneficiaryIds = expense.beneficiaries.map(b => b.memberId)
    shares = distributeShareEqually(expense.amountMinor, beneficiaryIds)
    for memberId, shareMinor in shares:
      shareMap[memberId] += shareMinor

  balances = {}
  for member in input.members:
    paid = paidMap[member.id] or 0
    share = shareMap[member.id] or 0
    balances[member.id] = {
      paid: paid,
      share: share,
      balance: paid - share    // موجب = له، سالب = عليه
    }

  // تحقق إلزامي: مجموع كل الأرصدة يجب أن يساوي صفرًا تمامًا
  assert sum(balances[*].balance) == 0
  return balances
```

### 4.4 خطوة ٣: تبسيط الديون (Debt Simplification) — أقل عدد عمليات دفع

هذه هي مسألة "Minimum Cash Flow" الكلاسيكية، تُحل بخوارزمية جشعة (Greedy) بسيطة وفعالة، وهي مقبولة تمامًا لحجم المستخدمين المتوقّع (لا حاجة لخوارزميات NP-hard المعقّدة للحل الأمثل المطلق):

```
function simplifyDebts(balances: Map<memberId, balance>): {from: memberId, to: memberId, amountMinor: int}[]

  creditors = [ (id, balance) for id,balance in balances if balance > 0 ]   // "لهم"
  debtors   = [ (id, -balance) for id,balance in balances if balance < 0 ]  // "عليهم" (بالقيمة المطلقة)

  // رتّب تنازليًا حسب القيمة، وعند التساوي رتّب حسب memberId تصاعديًا (ثبات النتيجة)
  sort creditors by (amount desc, id asc)
  sort debtors by (amount desc, id asc)

  transactions = []
  i = 0, j = 0
  while i < debtors.length and j < creditors.length:
    debtor = debtors[i]
    creditor = creditors[j]
    settleAmount = min(debtor.amount, creditor.amount)

    if settleAmount > 0:
      transactions.push({ from: debtor.id, to: creditor.id, amountMinor: settleAmount })

    debtor.amount -= settleAmount
    creditor.amount -= settleAmount

    if debtor.amount == 0: i += 1
    if creditor.amount == 0: j += 1

  // تحقق إلزامي: بعد تطبيق كل transactions، رصيد كل عضو يجب أن يعود صفرًا
  return transactions
```

**حالة "التسوية مكتملة":** تُعرض فقط عندما `transactions.length == 0` (أي كل الأرصدة أصلًا صفر).

### 4.5 قاعدة إعادة الحساب

- **يُعاد استدعاء `calculateBalances` و `simplifyDebts` بالكامل (Full Recompute)** بعد أي إضافة/تعديل/حذف مصروف. لا يوجد Patch تراكمي. هذا يضمّن الصحة دون الحاجة لمنطق تزامن معقّد (C1، FR-15).
- عند حذف مصروف (Soft Delete): يُستثنى من `input.expenses` في إعادة الحساب (فلترة `deleted_at IS NULL`) لكنه يبقى في السجل وفي `activity_log`.

### 4.6 اختبارات وحدة إلزامية على المحرك (راجع القسم ٨ للتفاصيل الكاملة)

يجب أن يمرّ المحرك بهذه الحالات كحد أدنى قبل اعتماده:
1. شخص واحد دفع كل شيء عن الجميع (N أشخاص) → الباقون عليهم بالتساوي، هو له الباقي.
2. مبلغ لا يقبل القسمة على عدد المستفيدين (مثال 100 على 3) → التحقق من توزيع remainder بدقة (raised في 4.2).
3. مصروفات متعددة لمستفيدين مختلفين جزئيًا (بعضها "الجميع" وبعضها "أشخاص محددون").
4. دافع متعدد لنفس المصروف (FR-11).
5. إضافة/تعديل/حذف مصروف بعد ظهور تسوية سابقة → التسوية الجديدة صحيحة بالكامل من الصفر.
6. حالة "التسوية مكتملة" (كل الأرصدة صفر) لا تُظهر أي معاملات.

---

## 5. عقود الـ API (API Contracts)

> يمكن تنفيذ هذه كـ Next.js Route Handlers أو NestJS Controllers أو Supabase Edge Functions — القرار التقني في القسم ٦. الشكل هنا مستقل عن التقنية (REST-style، JSON).

### 5.1 المصادقة/الهوية

```
POST /api/users
Body: { displayName: string }
Response 201: { userId: string, displayName: string }
```

```
POST /api/auth/request-otp
Body: { phone: string }
Response 200: { sent: true }

POST /api/auth/verify-otp
Body: { phone: string, code: string }
Response 200: { userId: string, sessionToken: string }
```

### 5.2 الحالات

```
POST /api/cases
Headers: Authorization
Body: { name: string, currency: 'JOD'|'USD'|'EUR'|'SAR', description?: string, privacySettings?: object }
Response 201: { caseId: string, shareCode: string }

GET /api/cases/:id
Response 200: { id, name, description, currency, shareCode, status, ownerId, createdAt }

PATCH /api/cases/:id      // owner only
Body: { name?, description?, currency? }   // currency فقط إذا لا توجد مصروفات (FR-25)
Response 200: { ...updated fields }

POST /api/cases/:id/close     // owner only
Response 200: { status: 'closed' }

POST /api/cases/:id/reopen    // owner only
Response 200: { status: 'active' }

GET /api/cases?status=active|closed&search=...   // حالات المستخدم الحالي
Response 200: { cases: [...] }
```

### 5.3 الانضمام والأعضاء

```
POST /api/cases/join
Body: { shareCode: string }
Response 200: { caseId: string, memberStatus: 'pending'|'approved'|'rejected' }

GET /api/cases/:id/members?status=pending|approved
Response 200: { members: [{ id, userId, displayName, status, totalPaid, currentShare, balance }] }

PATCH /api/cases/:id/members/:memberId/approve   // owner only
Response 200: { status: 'approved' }

PATCH /api/cases/:id/members/:memberId/reject    // owner only
Response 200: { status: 'rejected' }

PATCH /api/cases/:id/members/:memberId/remove    // owner only
Response 200: { status: 'removed' }

PATCH /api/cases/:id/members/me
Body: { displayNameInCase: string }
Response 200: { displayNameInCase: string }
```

### 5.4 المصروفات

```
POST /api/cases/:id/expenses
Headers: Idempotency-Key: <uuid>
Body: {
  title: string,
  amount: number,                 // بالوحدة الكبرى (مثال 45.750)، يُحوَّل لـ amountMinor في الخادم
  payers: [{ memberId: string, amountPaid: number }],   // إن كان دافع واحد: عنصر واحد بكامل amount
  beneficiaryMode: 'all' | 'specific',
  beneficiaryMemberIds?: string[],  // إلزامي إذا specific
  notes?: string
}
Response 201: { expenseId: string }
Errors: 409 إذا Idempotency-Key مكرر (يُعاد نفس response الأصلي بدل إنشاء سجل جديد)

PATCH /api/cases/:id/expenses/:expenseId   // owner أو created_by فقط
Body: (نفس حقول POST، جزئيًا)
Response 200: { expenseId: string }
// يُسجَّل old_value/new_value في activity_log

DELETE /api/cases/:id/expenses/:expenseId   // owner أو created_by فقط (Soft delete)
Response 200: { deleted: true }

GET /api/cases/:id/expenses?includeDeleted=false
Response 200: { expenses: [...] }
```

### 5.5 التسوية والتقارير

```
GET /api/cases/:id/settlement
Response 200: {
  totalExpenses: number,
  memberBalances: [{ memberId, name, totalPaid, currentShare, balance }],
  transactions: [{ from: memberId, to: memberId, amount: number }],
  isSettled: boolean
}
```
> ملاحظة: هذا Endpoint **للقراءة فقط**؛ لا يُنشئ سجلات "دفع فعلي" — التطبيق لا يحوّل أموالًا حقيقيًا، فقط يحسب من يجب أن يدفع لمن (خارج النطاق: بوابات دفع حقيقية).

```
GET /api/cases/:id/report
Response 200: { totalPaid, totalExpenses, memberCount, averageShare, perMemberBreakdown: [...], settlement: {...} }

GET /api/cases/:id/activity?limit=50&before=<timestamp>
Response 200: { activities: [...] }

GET /api/cases/:id/share-text?type=purchases|settlement|summary&lang=ar|en
Response 200: { text: string }   // نص جاهز لـ navigator.share()
```

### 5.6 قناة الوقت الحقيقي (Realtime)

```
Channel: case:{caseId}
Events: expense.created | expense.updated | expense.deleted
        member.joined | member.approved | member.rejected | member.removed
Payload: { type, caseId, payload: {...}, settlementSnapshot: {...} }
```
(إن استُخدم Supabase: يُستخدم `supabase.channel()` + Postgres Changes مباشرة بدل بناء نظام بث مخصّص.)

---

## 6. المخطط التقني (Technical Plan)

### 6.1 الحزمة التقنية المُقرَّرة (Decision — لا اجتهاد)

| الطبقة | الاختيار | السبب |
|---|---|---|
| Frontend | **Next.js 14+ (App Router) + TypeScript + Tailwind CSS** | PWA سهل، Server Components تقلل التكلفة، دعم واسع لدى نماذج الذكاء الاصطناعي (أكثر تقنية مُدرَّبة عليها) |
| إدارة الحالة الفورية | **Supabase (Postgres + Auth + Realtime + Row Level Security)** | يغطي القاعدة + المزامنة الفورية + RLS في منصة واحدة بتكلفة منخفضة/مجانية للبداية، ويقلل الحاجة لبناء Backend منفصل — مناسب جدًا لتنفيذ بنماذج رخيصة لأن الكود المطلوب أقل |
| المصادقة | **Supabase Auth (Phone OTP)** | يغطي FR-24 مباشرة بدون بناء نظام SMS مخصص |
| الحسابات المالية | **حزمة TypeScript مستقلة `packages/settlement-engine`** (بدون أي مكتبة خارجية — منطق integer عادي؛ لا حاجة لـ decimal.js لأننا نعمل بأعداد صحيحة من الأساس) | استقلالية + قابلية اختبار (C1) |
| الترجمة (i18n) | **next-intl** أو ملفات JSON بسيطة + hook مخصص (`useTranslations`) | بساطة كافية لحجم المشروع |
| PWA | **next-pwa** أو Service Worker يدوي بسيط | تغطي FR-27 |
| الاستضافة | **Vercel** (Frontend) + **Supabase Cloud** (Backend) | صفر إعداد خوادم، مناسب لفريق بدون خبرة DevOps عميقة |
| الاختبارات | **Vitest** لاختبارات الوحدة (خصوصًا `settlement-engine`)، **Playwright** لاختبارات E2E الأساسية | |

> **بديل إذا رغب المالك ببنية أكثر تحكمًا (NestJS + PostgreSQL مباشر بدل Supabase):** المخطط أعلاه يبقى صالحًا؛ فقط تُستبدل طبقة "Supabase Auth/Realtime/RLS" بـ NestJS + Socket.io/WebSockets + Guards يدوية للصلاحيات. هذا القرار يجب أن يُتخذ **قبل بدء Task T-01** ولا يُغيَّر لاحقًا في منتصف التنفيذ.

### 6.2 المتغيرات البيئية (`.env`)

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=        # للعمليات الخادمية الحساسة فقط (لا تُعرَّض للعميل)
NEXT_PUBLIC_APP_NAME="ريّح راسك"
NEXT_PUBLIC_DEFAULT_LOCALE=ar
SMS_OTP_PROVIDER_API_KEY=          # حسب مزوّد OTP المُختار
```

### 6.3 معايير الكود (تُفرَض على كل Task)

- TypeScript صارم (`strict: true`)، ممنوع `any` إلا بتبرير معلَّق بتعليق `// justified: ...`.
- كل دالة في `settlement-engine` يجب أن تحمل تعليق JSDoc بمدخلاتها/مخرجاتها.
- تسمية الملفات: `kebab-case`. تسمية المكوّنات: `PascalCase`. تسمية الدوال: `camelCase`.
- كل Route Handler يتحقق من الصلاحية (Auth + RLS) قبل أي عملية كتابة.

---

## 7. تقسيم المهام (Tasks)

> كل Task مصمَّم ليكون **قابلًا للتنفيذ بشكل مستقل تقريبًا** بواسطة نموذج ذكاء اصطناعي رخيص، بحجم سياق صغير. رقم Task مرتبط بـ FR ذات الصلة. **يجب تنفيذها بالترتيب** (كل مرحلة تعتمد على سابقتها).

### المرحلة صفر — التأسيس
- **T-00**: تهيئة المستودع بالبنية الموضحة في القسم ٠ (Next.js + TS + Tailwind + Supabase client + Vitest). مخرج القبول: `npm run dev` يعمل، صفحة رئيسية فارغة تظهر.
- **T-01**: تنفيذ مخطط SQL الكامل من القسم ٣ كملفات Migration في `supabase/migrations/`. مخرج القبول: كل الجداول تُنشأ بدون خطأ، القيود (`check`, `unique`, `foreign key`) تعمل.
- **T-02**: تفعيل RLS وسياسات القسم ٣ على كل الجداول (`cases`, `case_members`, `expenses`, `expense_payers`, `expense_beneficiaries`, `activity_log`). مخرج القبول: مستخدم غير عضو لا يستطيع `SELECT` من حالة ليست له (اختبار يدوي عبر Supabase SQL Editor بمحاكاة `auth.uid()`).
- **T-03**: إعداد i18n (`ar.json`, `en.json` أوليين بمفاتيح: common, home, case, expense, settlement) + تبديل `dir` حسب اللغة.

### المرحلة ١ — محرك التسوية (الأولوية القصوى، مستقل عن الواجهة بالكامل)
- **T-10**: تنفيذ `distributeShareEqually` (القسم ٤.٢) + اختبارات Vitest تغطي: قسمة متساوية تمامًا، قسمة بباقٍ، مستفيد واحد، عدد كبير من المستفيدين (١٠٠+).
- **T-11**: تنفيذ `calculateBalances` (القسم ٤.٣) + اختبارات: يغطي كل حالات الاختبار الست في القسم ٤.٦ (١-٦).
- **T-12**: تنفيذ `simplifyDebts` (القسم ٤.٤) + اختبارات: تحقق أن كل transaction ينهي رصيد طرف واحد على الأقل إلى صفر، وأن تطبيق كل المعاملات يُصفّر كل الأرصدة، وأن عدد المعاملات لا يتجاوز `عدد الأعضاء - 1`.
- **T-13**: كتابة دالة تجميعية واحدة `computeSettlement(input): SettlementResult` تجمع T-10/T-11/T-12، هي الدالة الوحيدة التي تستدعيها الواجهة/الخادم لاحقًا. **لا تُفتح دوال T-10/T-11/T-12 مباشرة خارج الحزمة.**

### المرحلة ٢ — الهوية والحالات الأساسية
- **T-20** (FR-01): شاشة إدخال الاسم الأساسي + إنشاء `users` عبر Supabase Auth (Anonymous/OTP حسب القرار في T-02/6.1) + حفظ الجلسة.
- **T-21** (FR-02): شاشة/API إنشاء حالة جديدة + توليد `share_code` فريد (مع إعادة محاولة عند تعارض unique).
- **T-22** (FR-03, FR-04): تدفق الانضمام بالرمز + شاشة طلبات الانضمام لصاحب الحالة + قبول/رفض.
- **T-23** (FR-05): تعديل الاسم داخل الحالة.
- **T-24** (FR-06): شاشة قائمة المشاركين مع الأرصدة (تستدعي `computeSettlement` عبر `/api/cases/:id/settlement`).

### المرحلة ٣ — المصروفات
- **T-30** (FR-07, FR-11): نموذج إضافة مصروف كامل (دافع/دافعون متعددون، مستفيدون) + `POST /api/cases/:id/expenses` مع Idempotency-Key.
- **T-31** (FR-09, FR-10): منطق تحديد المستفيدين (الجميع/محددون) وحفظ `expense_beneficiaries` صراحة وقت الإنشاء.
- **T-32** (FR-16): شاشة سجل المصروفات.
- **T-33**: تعديل/حذف مصروف (Soft Delete) + التحقق من الصلاحية (owner أو created_by).
- **T-34** (FR-12): ربط أي تغيير في المصروفات باستدعاء فوري لـ `computeSettlement` + Realtime broadcast لكل المتصلين بالحالة.

### المرحلة ٤ — واجهة التسوية والألوان
- **T-40** (FR-13): مكوّن عرض الرصيد بالتدرج اللوني (٤ درجات) + نص صريح دائمًا (C6) + اختبار Contrast/Color-blindness.
- **T-41** (FR-14): مكوّن عرض خطة الدفع (من يدفع لمن) + حالة "التسوية مكتملة".
- **T-42**: لوحة الحالة الرئيسية (Dashboard) تجمع: اسم الحالة، عدد المشاركين، إجمالي المصروفات، رصيد المستخدم الحالي، زر إضافة مصروف، آخر المصروفات، ملخص الحساب — كما في القسم ٥٣ من الوثيقة الأصلية.

### المرحلة ٥ — السجل، التصدير، المشاركة
- **T-50** (FR-18): تسجيل كل الأحداث في `activity_log` عبر كل الـ APIs السابقة (تعديل رجعي على T-21 إلى T-33 لإضافة استدعاء تسجيل الحدث).
- **T-51**: شاشة عرض سجل النشاط.
- **T-52** (FR-19, FR-20): توليد نصوص المشاركة الثلاثة (كشف مشتريات / تسوية / ملخص شامل) + دمج `navigator.share()` مع بديل نسخ نصي.
- **T-53** (FR-50, FR-51): شاشة التقرير الكامل + زر طباعة (`window.print()` مع CSS مخصص للطباعة كافٍ لهذه المرحلة، بدون حاجة لتوليد PDF من الخادم).

### المرحلة ٦ — إدارة الحالة، الإغلاق، الحالات السابقة
- **T-60** (FR-21): إغلاق/إعادة فتح الحالة.
- **T-61** (FR-22): شاشة "حالاتي" (نشطة/سابقة) + بحث.
- **T-62** (FR-15 جزء الإزالة): إزالة عضو (`status = removed`) مع الحفاظ على بياناته التاريخية.

### المرحلة ٧ — الجودة والتلميع
- **T-70** (FR-23): نظام المساعدة السياقية (Tooltips + صفحة مركز المساعدة).
- **T-71** (C7, FR-26): تفعيل Idempotency على كل عمليات الإنشاء المتبقية (طلب انضمام، إنشاء حالة).
- **T-72** (FR-27): إعداد PWA كامل (manifest + service worker + أيقونات).
- **T-73**: الوضع الداكن/الفاتح/التلقائي عبر كل الشاشات.
- **T-74**: مراجعة إمكانية الوصول (Accessibility Pass): تباين الألوان، أحجام النصوص، `aria-label` على كل زر أيقونة، إمكانية التنقل بلوحة المفاتيح.
- **T-75**: اختبارات E2E بـ Playwright لسيناريو كامل: إنشاء حالة → دعوة → انضمام → موافقة → إضافة ٣ مصروفات مختلفة الأنماط → التحقق من التسوية النهائية مطابقة لحساب يدوي محدَّد مسبقًا.

---

## 8. خطة الاختبار (Test Plan)

### 8.1 اختبارات وحدة إلزامية لمحرك التسوية (Vitest) — أمثلة بأرقام حقيقية

**اختبار ١ — القسمة غير المتساوية:**
```
Input: expense(amount=10000 fils, beneficiaries=[A,B,C])
Expected: shares = {A: 3334, B: 3333, C: 3333}  // الترتيب الأبجدي لمعرّفات A<B<C
Assert: sum(shares) === 10000
```

**اختبار ٢ — دافع واحد عن الجميع:**
```
Members: [A, B, C, D]  (4 أشخاص)
Expense: amount=12000, payer=A(12000), beneficiaries=[A,B,C,D]
Expected balances:
  A: paid=12000, share=3000, balance=+9000
  B: paid=0, share=3000, balance=-3000
  C: paid=0, share=3000, balance=-3000
  D: paid=0, share=3000, balance=-3000
Expected transactions: B→A:3000, C→A:3000, D→A:3000 (أو ما يعادلها بأقل عدد عمليات)
```

**اختبار ٣ — مصروفات مختلطة (بعضها للجميع وبعضها لأشخاص محددين):**
```
Members: [A, B, C]
Expense1: amount=9000, payer=A, beneficiaries=all[A,B,C] → shares: A=3000,B=3000,C=3000
Expense2: amount=6000, payer=B, beneficiaries=specific[A,B] → shares: A=3000,B=3000
Totals:
  A: paid=9000, share=6000, balance=+3000
  B: paid=6000, share=6000, balance=0
  C: paid=0, share=3000, balance=-3000
Expected transactions: C→A:3000
```

**اختبار ٤ — دافع متعدد لنفس المصروف:**
```
Expense: amount=18000, payers=[A:9000, B:9000], beneficiaries=all[A,B,C]
Shares: A=6000, B=6000, C=6000
Balances: A=+3000, B=+3000, C=-6000
Transactions: C→A:3000, C→B:3000
```

**اختبار ٥ — إعادة الحساب بعد حذف مصروف:**
```
ابدأ بحالة اختبار ٢، ثم احذف الجزء الذي أضافه D (soft delete)
Expected: يُعاد الحساب على [A,B,C] فقط دون D، والنتيجة الجديدة صحيحة بالكامل (recompute من الصفر وليس تعديل تراكمي)
```

**اختبار ٦ — التسوية المكتملة:**
```
Members: [A,B], كل مصروفاتهم متساوية تمامًا (كل واحد دفع share الخاص به بالضبط)
Expected: balances كلها = 0, transactions = [], isSettled = true
```

### 8.2 اختبارات تكامل (Integration)
- إنشاء حالة → التحقق من عزل RLS: مستخدم آخر (غير عضو) يحاول `GET /api/cases/:id/expenses` → يجب أن يُرجع 403/فارغ.
- طلب انضمام مكرر لنفس المستخدم لنفس الحالة → لا يُنشئ سجلًا مكررًا.
- إرسال نفس `Idempotency-Key` مرتين لإضافة مصروف → سجل واحد فقط يُنشأ.
- تعديل مصروف بواسطة عضو ليس صاحبه وليس Owner → يُرفض (403).

### 8.3 اختبارات E2E (Playwright) — السيناريو الأساسي الكامل
1. مستخدم "أحمد" يُنشئ حسابه ثم حالة "رحلة العقبة" بعملة JOD.
2. مستخدم "محمد" (متصفح/جلسة أخرى) ينضم بالرمز.
3. أحمد يوافق على انضمام محمد.
4. أحمد يضيف مصروف "غداء" 45.000 عن الجميع.
5. محمد يضيف مصروف "بنزين" 20.000 عن الجميع.
6. التحقق: الأرصدة المعروضة لكل من أحمد ومحمد (في نافذتين منفصلتين) تتحدّث فوريًا وتطابق الحساب اليدوي المتوقّع.
7. أحمد يشارك "كشف المشتريات" → يُتحقق من محتوى النص المولَّد.
8. أحمد يُغلق الحالة → التحقق من منع إضافة مصروف جديد.

### 8.4 اختبارات إمكانية الوصول والعرض
- فحص تباين الألوان (WCAG AA) لكل درجات اللون المالي (FR-13) في الوضعين الفاتح/الداكن.
- محاكاة عمى الألوان (Deuteranopia/Protanopia) للتأكد أن النص المرافق (C6) يكفي لفهم الحالة دون اللون.
- اختبار على أحجام شاشات: 360px (هاتف صغير)، 768px (لوحي)، 1440px (كمبيوتر).

---

## 9. طريقة التغذية للنماذج الرخيصة (Execution Protocol)

هذا القسم موجّه لمن سيدير عملية التنفيذ (أنت، أمجد)، وليس جزءًا من الكود.

1. **لا تُعطِ أي نموذج الملف كاملًا.** انسخ فقط: (أ) قسم "الدستور" كاملًا (ثابت في كل مرة)، (ب) الـ FR ذو الصلة بالمهمة، (ج) نص Task المطلوب، (د) أي كود سابق ذو صلة مباشرة (مثال: عند تنفيذ T-11 أعطِه ناتج T-10).
2. **مهمة واحدة بالضبط في كل محادثة جديدة** مع النموذج. لا تجمع مهمتين في نفس الطلب حتى لو بدتا مرتبطتين.
3. **بعد كل Task، شغّل الاختبارات ذات الصلة من القسم ٨ قبل الانتقال للـ Task التالي.** لا تثق بأي كود مالي (خصوصًا المرحلة ١) دون تشغيل الاختبارات فعليًا.
4. **رتّب المراحل كما وردت (٠ → ١ → ٢ ...).** المرحلة ١ (محرك التسوية) يجب أن تكتمل وتُختبر بالكامل ومستقلة عن أي واجهة قبل البدء بالمرحلة ٢.
5. عند الشك أو الغموض في أي مهمة، ارجع لهذا الملف أولًا؛ إذا لم يُحسم القرار هنا، اتخذ القرار أنت (المالك) وأضِفه كملاحظة في هذا الملف قبل تمريره للنموذج، لتفادي تكرار نفس السؤال مع كل نموذج جديد.
6. عند تبديل النموذج المُستخدَم في منتصف الطريق (من نموذج لآخر أرخص/أغلى)، مرّر له نفس المدخلات (الدستور + FR + Task + الكود السابق) — الوثيقة مصمَّمة لتكون مستقلة عن هوية النموذج المنفَّذ.

---

## ملحق أ — نقاط قرار لم تُحسم في الوثيقة الأصلية وتم حسمها هنا صراحة

| النقطة | القرار المتخذ | السبب |
|---|---|---|
| صلاحية تعديل المصروف: الدافع أم من أدخله؟ | `created_by` (من أدخل العملية) | تفادي غموض عندما يُدخل شخص مصروفًا نيابة عن آخر |
| توزيع حصص غير متساوية بين مستفيدين محددين | خارج نطاق النسخة الأولى (حصص متساوية فقط) | تبسيط النطاق؛ يُضاف لاحقًا كـ Enhancement |
| تصنيفات المصروفات (Categories) | خارج نطاق النسخة الأولى، `title` نص حر فقط | تبسيط النطاق حسب طلب الوثيقة الأصلية (بند ٩) |
| طريقة استعادة الحساب | OTP عبر رقم الهاتف | أبسط وأكثر ملاءمة للسوق الأردني من كلمات المرور |
| قفل تغيير العملة | تلقائيًا بعد أول مصروف | يمنع تضارب حسابات بعملات مختلفة (بند ٣٩، ٤٩) |
| الحزمة التقنية | Next.js + Supabase | أقل تعقيد بنية تحتية، مناسب لتنفيذ بنماذج رخيصة |
| صورة المشارك (Avatar) | مؤجَّلة (رابط اختياري فقط، لا رفع صور في MVP) | تقليل نطاق المرحلة الأولى |

---

*نهاية الوثيقة — Spec-Kit v1.0 — تطبيق «ريّح راسك» — صاحب المشروع: أمجد حمودة*
