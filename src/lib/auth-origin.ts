const productionOrigin = "https://breaktheice-aii.vercel.app";

export function authOrigin(request: { url: string; headers: Headers }): string {
  let canonical = new URL(productionOrigin);
  try {
    const configured = new URL(
      process.env.NEXT_PUBLIC_SITE_URL || productionOrigin,
    );
    if (
      configured.protocol === "https:" &&
      !configured.username &&
      !configured.password
    )
      canonical = configured;
  } catch {
    /* Keep the known production origin for malformed configuration. */
  }
  const incoming = new URL(request.url);
  if (
    !process.env.VERCEL &&
    ["localhost", "127.0.0.1", "[::1]"].includes(incoming.hostname)
  )
    return incoming.origin;
  const allowedHosts = new Set(
    [
      canonical.host,
      new URL(productionOrigin).host,
      process.env.VERCEL_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ].filter(Boolean),
  );
  const forwarded = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    .trim();
  if (forwarded && allowedHosts.has(forwarded)) return `https://${forwarded}`;
  if (allowedHosts.has(incoming.host)) return `https://${incoming.host}`;
  return canonical.origin;
}
