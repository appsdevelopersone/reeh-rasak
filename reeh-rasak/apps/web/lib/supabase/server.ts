import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * عميل Supabase لجهة الخادم (Route Handlers / Server Components).
 * يُمرِّر جلسة المستخدم عبر الكوكيز حتى تُطبَّق سياسات RLS بصورة صحيحة
 * (auth.uid() يعتمد على الجلسة الممرَّرة، راجع C2 في SPECKIT).
 */
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          cookieStore.set({ name, value, ...options });
        },
        remove(name: string, options: CookieOptions) {
          cookieStore.set({ name, value: "", ...options });
        },
      },
    }
  );
}

/**
 * عميل بصلاحية Service Role — للعمليات الخادمية الحساسة فقط
 * (مثال: التحقق من idempotency_keys عبر الجداول، عمليات لا تخص مستخدمًا واحدًا).
 * ⚠️ ممنوع استخدامه في أي كود يصل إليه المتصفح مباشرة (C2).
 */
export function createServiceRoleClient() {
  const { createClient: createSupabaseClient } = require("@supabase/supabase-js");
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}
