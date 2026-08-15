import { createBrowserClient } from "@supabase/ssr";

/**
 * عميل Supabase لجهة العميل (Browser). يُستخدم داخل React Client Components.
 * يعتمد على NEXT_PUBLIC_SUPABASE_URL و NEXT_PUBLIC_SUPABASE_ANON_KEY من .env.
 */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
