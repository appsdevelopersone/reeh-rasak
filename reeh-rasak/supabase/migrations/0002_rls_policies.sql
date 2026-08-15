-- ريّح راسك — Migration 0002: سياسات Row Level Security (T-02)
-- المبدأ: كل سياسة تُشتق من انتماء case_id لعضوية approved للمستخدم الحالي،
-- أو من كون المستخدم owner للحالة. مطابق لـ SPECKIT قسم 3 (C2).

alter table cases enable row level security;
alter table case_members enable row level security;
alter table expenses enable row level security;
alter table expense_payers enable row level security;
alter table expense_beneficiaries enable row level security;
alter table activity_log enable row level security;

-- ============ cases ============
create policy "read cases you belong to or own"
on cases for select
using (
  owner_id = auth.uid()
  or exists (
    select 1 from case_members cm
    where cm.case_id = cases.id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

create policy "owner updates own case"
on cases for update
using (owner_id = auth.uid());

create policy "any authenticated user can create a case"
on cases for insert
with check (owner_id = auth.uid());

-- ============ case_members ============
create policy "read members of cases you belong to"
on case_members for select
using (
  exists (
    select 1 from cases c
    where c.id = case_members.case_id and c.owner_id = auth.uid()
  )
  or user_id = auth.uid()
  or exists (
    select 1 from case_members me
    where me.case_id = case_members.case_id
      and me.user_id = auth.uid()
      and me.status = 'approved'
  )
);

create policy "user requests to join (insert own pending row)"
on case_members for insert
with check (user_id = auth.uid());

create policy "owner approves/rejects/removes, member edits own display name"
on case_members for update
using (
  exists (
    select 1 from cases c
    where c.id = case_members.case_id and c.owner_id = auth.uid()
  )
  or user_id = auth.uid()
);

-- ============ expenses ============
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

create policy "approved member creates expense"
on expenses for insert
with check (
  exists (
    select 1 from case_members cm
    where cm.id = expenses.created_by
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
      and cm.case_id = expenses.case_id
  )
);

create policy "member edits own expense, owner edits any"
on expenses for update
using (
  exists (
    select 1 from case_members cm
    where cm.id = expenses.created_by and cm.user_id = auth.uid()
  )
  or exists (
    select 1 from cases c
    where c.id = expenses.case_id and c.owner_id = auth.uid()
  )
);

-- ============ expense_payers / expense_beneficiaries ============
create policy "read payers of visible expenses"
on expense_payers for select
using (
  exists (
    select 1 from expenses e
    join case_members cm on cm.case_id = e.case_id
    where e.id = expense_payers.expense_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

create policy "read beneficiaries of visible expenses"
on expense_beneficiaries for select
using (
  exists (
    select 1 from expenses e
    join case_members cm on cm.case_id = e.case_id
    where e.id = expense_beneficiaries.expense_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

-- ============ activity_log (Append-Only — C3) ============
create policy "read activity of own cases"
on activity_log for select
using (
  exists (
    select 1 from case_members cm
    where cm.case_id = activity_log.case_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

create policy "approved member appends activity"
on activity_log for insert
with check (
  exists (
    select 1 from case_members cm
    where cm.case_id = activity_log.case_id
      and cm.user_id = auth.uid()
      and cm.status = 'approved'
  )
);

-- ملاحظة: عمدًا لا توجد سياسة DELETE أو UPDATE على activity_log — الجدول
-- Append-Only بشكل صارم (C3)، أي محاولة تعديل/حذف تُرفض تلقائيًا بغياب سياسة.
