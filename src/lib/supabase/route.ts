import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { type NextRequest, type NextResponse } from "next/server";
import { supabaseConfig } from "./config";
import { authCookieOptions, authStorageKey } from "./auth-options";
import type { Database } from "@/lib/types";

export function createRouteClient(request: NextRequest, origin: string) {
  const config = supabaseConfig();
  if (!config) throw new Error("AUTH_CONFIG_MISSING");
  const jar = new Map(
    request.cookies.getAll().map((cookie) => [cookie.name, cookie.value]),
  );
  const writes = new Map<
    string,
    { name: string; value: string; options: CookieOptions }
  >();
  const cacheHeaders = new Map<string, string>();
  const storageKey = authStorageKey(config.url);
  const supabase = createServerClient<Database>(config.url, config.key, {
    cookieOptions: {
      ...authCookieOptions,
      secure: origin.startsWith("https:"),
    },
    auth: { flowType: "pkce", detectSessionInUrl: false },
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll(cookies, headers) {
        cookies.forEach((cookie) => {
          jar.set(cookie.name, cookie.value);
          writes.set(cookie.name, cookie);
        });
        Object.entries(headers).forEach(([name, value]) => {
          if (
            ["cache-control", "expires", "pragma"].includes(name.toLowerCase())
          )
            cacheHeaders.set(name, value);
        });
      },
    },
  });
  return {
    supabase,
    hasVerifier: () =>
      [...jar].some(
        ([name, value]) =>
          (name === `${storageKey}-code-verifier` ||
            name.startsWith(`${storageKey}-code-verifier.`)) &&
          !!value,
      ),
    cookieWriteCount: () => writes.size,
    apply(response: NextResponse) {
      // Strict: unlike a Server Component cookie writer, failures here must
      // surface. The exact redirect returned to the browser gets every write.
      writes.forEach(({ name, value, options }) =>
        response.cookies.set(name, value, options),
      );
      cacheHeaders.forEach((value, name) => response.headers.set(name, value));
      response.headers.set("Cache-Control", "private, no-store, max-age=0");
      response.headers.set("Referrer-Policy", "no-referrer");
      return response;
    },
  };
}
