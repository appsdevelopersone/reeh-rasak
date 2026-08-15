import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { toMinorUnits } from "@/lib/money";

/**
 * GET /api/cases/:id/contributions — لحالات caseType='donation'|'gift' فقط.
 * يُرجِع كل المساهمات غير المحذوفة + الإجمالي + الهدف (إن وُجد) + النسبة.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: caseRow } = await supabase.from("cases").select("case_type, goal_amount_minor, currency").eq("id", id).single();
  if (!caseRow) return NextResponse.json({ error: "الحالة غير موجودة" }, { status: 404 });

  const { data: contributions, error } = await supabase
    .from("contributions")
    .select("id, member_id, amount_minor, note, created_at, case_members(display_name_in_case, users(display_name))")
    .eq("case_id", id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: "تعذّر جلب المساهمات" }, { status: 500 });

  const totalCollectedMinor = (contributions ?? []).reduce((s, c: any) => s + c.amount_minor, 0);

  return NextResponse.json({
    caseType: caseRow.case_type,
    goalAmountMinor: caseRow.goal_amount_minor,
    totalCollectedMinor,
    progressPercent: caseRow.goal_amount_minor
      ? Math.min(100, Math.round((totalCollectedMinor / caseRow.goal_amount_minor) * 100))
      : null,
    contributions: (contributions ?? []).map((c: any) => ({
      id: c.id,
      memberId: c.member_id,
      memberName: c.case_members?.display_name_in_case ?? c.case_members?.users?.display_name ?? "",
      amountMinor: c.amount_minor,
      note: c.note,
      createdAt: c.created_at,
    })),
  });
}

/**
 * POST /api/cases/:id/contributions — Header: Idempotency-Key (إلزامي، نفس منطق C7 في expenses)
 * Body: { amount, note? }
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "غير مصرَّح" }, { status: 401 });

  const idempotencyKey = req.headers.get("Idempotency-Key");
  if (!idempotencyKey) return NextResponse.json({ error: "Idempotency-Key مطلوب" }, { status: 400 });

  const { data: caseRow } = await supabase.from("cases").select("case_type, currency, status").eq("id", id).single();
  if (!caseRow) return NextResponse.json({ error: "الحالة غير موجودة" }, { status: 404 });
  if (caseRow.case_type === "trip") {
    return NextResponse.json({ error: "هذه الحالة من نوع رحلة، استخدم /expenses بدلًا من /contributions" }, { status: 400 });
  }
  if (caseRow.status === "closed") return NextResponse.json({ error: "الحالة مغلقة" }, { status: 409 });

  const { data: myMember } = await supabase
    .from("case_members")
    .select("id")
    .eq("case_id", id)
    .eq("user_id", user.id)
    .eq("status", "approved")
    .single();
  if (!myMember) return NextResponse.json({ error: "يجب أن تكون عضوًا معتمَدًا" }, { status: 403 });

  const body = await req.json().catch(() => null);
  const amountMinor = toMinorUnits(body?.amount, caseRow.currency);
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    return NextResponse.json({ error: "المبلغ يجب أن يكون رقمًا موجبًا" }, { status: 400 });
  }
  const note = typeof body?.note === "string" ? body.note.trim() || null : null;

  const { data: contribution, error } = await supabase
    .from("contributions")
    .insert({ case_id: id, member_id: myMember.id, amount_minor: amountMinor, note, idempotency_key: idempotencyKey })
    .select("id")
    .single();

  if (error) {
    if ((error as any).code === "23505") {
      const { data: existing } = await supabase
        .from("contributions")
        .select("id")
        .eq("case_id", id)
        .eq("member_id", myMember.id)
        .eq("idempotency_key", idempotencyKey)
        .single();
      return NextResponse.json({ contributionId: existing?.id }, { status: 409 });
    }
    return NextResponse.json({ error: "تعذّر تسجيل المساهمة" }, { status: 500 });
  }

  await supabase.from("activity_log").insert({
    case_id: id,
    actor_id: user.id,
    action_type: "contribution_added",
    target_type: "contribution",
    target_id: contribution.id,
    new_value: { amountMinor },
  });

  return NextResponse.json({ contributionId: contribution.id }, { status: 201 });
}
