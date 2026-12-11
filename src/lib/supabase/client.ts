"use client";

import { createBrowserClient } from "@supabase/ssr";
import { supabaseConfig } from "./config";
import type { Database } from "@/lib/types";
import { authCookieOptions } from "./auth-options";

export function createClient() {
  const config = supabaseConfig();
  if (!config)
    throw new Error(
      "Add the Supabase URL and publishable key to .env.local first.",
    );
  return createBrowserClient<Database>(config.url, config.key, {
    cookieOptions: {
      ...authCookieOptions,
      secure:
        typeof window !== "undefined" && window.location.protocol === "https:",
    },
    auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: false },
  });
}
