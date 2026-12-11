import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseConfig } from "./config";
import type { Database } from "@/lib/types";
import { authCookieOptions } from "./auth-options";

export async function createClient() {
  const config = supabaseConfig();
  if (!config) throw new Error("Supabase is not configured. See README.md.");
  const store = await cookies();
  return createServerClient<Database>(config.url, config.key, {
    cookieOptions: { ...authCookieOptions, secure: !!process.env.VERCEL },
    cookies: {
      getAll: () => store.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            store.set(name, value, options),
          );
        } catch {
          // Server Components cannot write cookies. src/proxy.ts refreshes them.
          // OAuth handlers use the strict response-bound writer in route.ts.
        }
      },
    },
  });
}
