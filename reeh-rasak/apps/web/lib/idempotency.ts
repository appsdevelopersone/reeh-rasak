import { SupabaseClient } from "@supabase/supabase-js";

/**
 * تنفيذ قاعدة C7 (منع التكرار): يرفض الطلب إذا كان idempotency_key مُستخدَمًا
 * من قبل لنفس المستخدم خلال آخر 24 ساعة، وإلا يسجّله ويسمح بالمتابعة.
 *
 * الاستخدام المتوقَّع في كل Route Handler إنشاء:
 *   const dup = await checkAndRegisterIdempotencyKey(supabase, userId, key, "expenses.create");
 *   if (dup) return NextResponse.json(dup.cachedResponse ?? { error: "مكرر" }, { status: 409 });
 */
export async function checkAndRegisterIdempotencyKey(
  supabase: SupabaseClient,
  userId: string,
  key: string,
  endpoint: string
): Promise<{ isDuplicate: boolean }> {
  const { data: existing } = await supabase
    .from("idempotency_keys")
    .select("key")
    .eq("key", key)
    .eq("user_id", userId)
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    .maybeSingle();

  if (existing) {
    return { isDuplicate: true };
  }

  await supabase.from("idempotency_keys").insert({ key, user_id: userId, endpoint });
  return { isDuplicate: false };
}
