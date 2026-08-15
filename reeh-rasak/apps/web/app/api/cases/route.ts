import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { generateShareCode } from "@/lib/share-code";

const SUPPORTED_CURRENCIES = ["JOD", "USD", "EUR", "SAR"];
const SUPPORTED_CASE_TYPES = ["trip", "donation", "gift"];

/**
 * POST /api/cases — FR-02: إنشاء حالة جديدة
 * Body: { name, currency?, description?, privacySettings?, caseType?, goalAmount? }
 * caseType: 'trip' (افتراضي) | 'donation' | 'gift'. goalAmount (قيمة معروضة، اختياري) لا يُقبل إلا لـ donation/gift.
 * Response 201: { caseId, shareCode }
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const currency = SUPPORTED_CURRENCIES.includes(body?.currency) ? body.currency : "JOD";
  const description = typeof body?.description === "string" ? body.description : null;
  const privacySettings = body?.privacySettings ?? undefined;
  const caseType = SUPPORTED_CASE_TYPES.includes(body?.caseType) ? body.caseType : "trip";

  if (name.length < 1 || name.length > 100) {
    return NextResponse.json({ error: "اسم الحالة مطلوب (١-١٠٠ حرف)" }, { status: 400 });
  }

  let goalAmountMinor: number | null = null;
  if ((caseType === "donation" || caseType === "gift") && body?.goalAmount) {
    // ملاحظة: يُستدعى toMinorUnits هنا بنفس منطق طبقة العرض المالي (lib/money)
    const { toMinorUnits } = await import("@/lib/money");
    const minor = toMinorUnits(body.goalAmount, currency);
    if (Number.isFinite(minor) && minor > 0) goalAmountMinor = minor;
  }

  // توليد رمز فريد مع إعادة محاولة عند تعارض unique constraint
  let insertedCase: { id: string; share_code: string } | null = null;
  for (let attempt = 0; attempt < 5 && !insertedCase; attempt++) {
    const shareCode = generateShareCode();
    const { data, error } = await supabase
      .from("cases")
      .insert({
        owner_id: user.id,
        name,
        description,
        currency,
        share_code: shareCode,
        case_type: caseType,
        goal_amount_minor: goalAmountMinor,
        ...(privacySettings ? { privacy_settings: privacySettings } : {}),
      })
      .select("id, share_code")
      .single();

    if (!error && data) {
      insertedCase = data;
    } else if (error?.code !== "23505") {
      // خطأ غير متعلق بتعارض الرمز الفريد
      return NextResponse.json({ error: "تعذّر إنشاء الحالة" }, { status: 500 });
    }
  }

  if (!insertedCase) {
    return NextResponse.json({ error: "تعذّر توليد رمز فريد، حاول مرة أخرى" }, { status: 500 });
  }

  // إضافة صاحب الحالة تلقائيًا كمشارك owner بحالة approved
  const { error: memberError } = await supabase.from("case_members").insert({
    case_id: insertedCase.id,
    user_id: user.id,
    status: "approved",
    role: "owner",
    joined_at: new Date().toISOString(),
  });
  if (memberError) {
    return NextResponse.json({ error: "تعذّر إضافة صاحب الحالة كمشارك" }, { status: 500 });
  }

  await supabase.from("activity_log").insert({
    case_id: insertedCase.id,
    actor_id: user.id,
    action_type: "case_created",
    target_type: "case",
    target_id: insertedCase.id,
  });

  return NextResponse.json({ caseId: insertedCase.id, shareCode: insertedCase.share_code }, { status: 201 });
}

/**
 * GET /api/cases?status=active|closed&search=... — حالات المستخدم الحالي (FR-22)
 */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const search = searchParams.get("search");

  let query = supabase
    .from("cases")
    .select("id, name, description, currency, status, share_code, created_at, case_members!inner(user_id, status)")
    .eq("case_members.user_id", user.id)
    .in("case_members.status", ["approved", "pending"]);

  if (status === "active" || status === "closed") {
    query = query.eq("status", status);
  }
  if (search) {
    query = query.ilike("name", `%${search}%`);
  }

  const { data, error } = await query.order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "تعذّر جلب الحالات" }, { status: 500 });

  return NextResponse.json({ cases: data ?? [] });
}
