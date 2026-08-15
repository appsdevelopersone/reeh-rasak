-- ريّح راسك — Migration 0003: قائمة التسوق المرجعية لكل حالة
-- ميزة جديدة أُضيفت بناءً على طلب المستخدم (غير موجودة في SPECKIT الأصلي):
-- قائمة عناصر مرجعية (checklist) لما يجب شراؤه لهذه الحالة، منفصلة تمامًا
-- عن المصروفات الفعلية (expenses) ولا تدخل في حساب التسوية إطلاقًا.

create table shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 200),
  done boolean not null default false,
  created_by uuid not null references case_members(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_shopping_items_case on shopping_list_items(case_id);

alter table shopping_list_items enable row level security;

create policy "read shopping list of own cases"
on shopping_list_items for select
using (
  exists (
    select 1 from case_members cm
    where cm.case_id = shopping_list_items.case_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

create policy "approved member manages shopping list"
on shopping_list_items for insert
with check (
  exists (
    select 1 from case_members cm
    where cm.case_id = shopping_list_items.case_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

create policy "approved member updates shopping list items"
on shopping_list_items for update
using (
  exists (
    select 1 from case_members cm
    where cm.case_id = shopping_list_items.case_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

create policy "approved member deletes shopping list items"
on shopping_list_items for delete
using (
  exists (
    select 1 from case_members cm
    where cm.case_id = shopping_list_items.case_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

-- ملاحظة تصميم مهمة (قرار مفتوح، راجع PROGRESS.md):
-- طلب المستخدم الأعمق كان إعادة استخدام هذه القائمة كـ"قالب" في حالة مستقبلية
-- مشابهة (مثال: "رحلة العقبة القادمة" ترث تلقائيًا عناصر قائمة رحلة العقبة
-- السابقة). هذا الجدول حاليًا مصمَّم كقائمة مملوكة لحالة واحدة فقط (case_id
-- إلزامي)، وليس فيه أي آلية وراثة/نسخ عبر حالات متعددة بعد — يحتاج قرار
-- تصميم إضافي (هل الربط بالاسم؟ بنوع الحالة؟ باختيار المستخدم يدويًا من
-- حالة سابقة؟) قبل بناء ميزة "القالب" الفعلية.
