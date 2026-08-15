-- ريّح راسك — Migration 0001: المخطط الأساسي الكامل (T-01)
-- مطابق حرفيًا لـ SPECKIT-ريح-راسك.md قسم 3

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
-- مستفيدون: تُخزَّن هنا فقط لوضع 'specific' (اختيار مجمَّد متعمَّد).
-- وضع 'all' لا يُخزَّن له شيء هنا — يُحسب ديناميكيًا من الأعضاء الحاليين
-- في كل مرة (قرار مُعدَّل بتاريخ 2026-08-10، راجع FR-15 وMigration 0004)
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

-- ملاحظة إلزامية: كل الحقول المالية *_minor تُخزَّن كـ bigint (integer)،
-- ولا تُخزَّن أبدًا كـ numeric/float. التحويل من/إلى القيمة المعروضة
-- (مثال 45.750) يتم فقط في طبقة العرض apps/web/lib/money.
