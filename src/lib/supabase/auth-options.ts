export const authCookieOptions = { path: "/", sameSite: "lax" as const };

export function authStorageKey(url: string) {
  return `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
}
