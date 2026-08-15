-- ريّح راسك — Migration 0005: أنواع حالات جديدة (تبرع / هدية جماعية)
-- طلب مستخدم صريح: "لا تقول قريبًا، بل نفّذ كل المتطلبات وأنهِ التطبيق
-- بشكل كامل" — هذا التنفيذ الكامل لأنواع الحالات غير "رحلة".
--
-- الفرق الجوهري: تبرع/هدية جماعية لا ينطبق عليهما مفهوم "من يدين لمن"
-- (لا Settlement، لا Payers/Beneficiaries لكل مساهمة) — فقط "مَن ساهم
-- بكم" مقابل هدف اختياري. لذلك لا تُستخدم جداول expenses/expense_payers/
-- expense_beneficiaries لهذا النوع إطلاقًا؛ بل جدول contributions مستقل
-- وأبسط بكثير.

alter table cases
  add column case_type text not null default 'trip' check (case_type in ('trip', 'donation', 'gift'));

alter table cases
  add column goal_amount_minor bigint check (goal_amount_minor is null or goal_amount_minor > 0);

create table contributions (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id) on delete cascade,
  member_id uuid not null references case_members(id),
  amount_minor bigint not null check (amount_minor > 0),
  note text,
  idempotency_key uuid not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (case_id, member_id, idempotency_key)
);
create index idx_contributions_case on contributions(case_id) where deleted_at is null;

alter table contributions enable row level security;

create policy "read contributions of own cases"
on contributions for select
using (
  exists (
    select 1 from case_members cm
    where cm.case_id = contributions.case_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

create policy "approved member logs a contribution"
on contributions for insert
with check (
  exists (
    select 1 from case_members cm
    where cm.id = contributions.member_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
      and cm.case_id = contributions.case_id
  )
);

create policy "contributor or owner edits/removes a contribution"
on contributions for update
using (
  exists (select 1 from case_members cm where cm.id = contributions.member_id and cm.user_id = auth.uid())
  or exists (select 1 from cases c where c.id = contributions.case_id and c.owner_id = auth.uid())
);

-- ملاحظة تنفيذ: لا يوجد جدول تسوية لهذا النوع — total_collected و
-- progress_percent تُحسب مباشرة بجمع contributions.amount_minor غير
-- المحذوفة، مقارنة بـ cases.goal_amount_minor (إن وُجد). لا حاجة لأي
-- خوارزمية توزيع (settlement-engine لا يُستدعى إطلاقًا لهذا النوع).
