// Uses the real installed Supabase SSR/Auth clients with a local mock Auth API.
// Only synthetic codes/tokens are used. No GitHub account or live DB is touched.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, dirname, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = resolve(".");
const out = resolve(".tmp/oauth-tests");
const files = [
  "src/lib/auth-errors.ts",
  "src/lib/auth-origin.ts",
  "src/lib/supabase/auth-options.ts",
  "src/lib/supabase/config.ts",
  "src/lib/supabase/route.ts",
  "src/app/auth/github/route.ts",
  "src/app/auth/callback/route.ts",
  "src/proxy.ts",
];
const compiled = (file) =>
  pathToFileURL(
    resolve(out, relative(root, resolve(file)).replace(/\.ts$/, ".mjs")),
  ).href;
for (const file of files) {
  const source = await readFile(file, "utf8");
  let { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  outputText = outputText.replace(
    /from (["'])([^"']+)\1/g,
    (_match, _quote, specifier) => {
      let target;
      if (specifier.startsWith("@/"))
        target = compiled(`src/${specifier.slice(2)}.ts`);
      else if (specifier.startsWith("."))
        target = compiled(resolve(dirname(file), `${specifier}.ts`));
      else
        target = pathToFileURL(
          require.resolve(
            specifier === "next/server" ? "next/server.js" : specifier,
          ),
        ).href;
      return `from ${JSON.stringify(target)}`;
    },
  );
  const target = resolve(out, file.replace(/\.ts$/, ".mjs"));
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, outputText);
}

const userId = "40000000-0000-4000-8000-000000000001";
let tokenMode = "success",
  profileMode = "complete",
  challenge = "",
  tokenRequests = 0,
  profileRepairs = 0;
const tokenMarker = "synthetic-code-never-log-this";
const secretMarker = "synthetic-provider-secret-never-log-this";
const logs = [];
const originalWarn = console.warn;
const envKeys = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_SITE_URL",
  "VERCEL",
  "VERCEL_URL",
  "VERCEL_PROJECT_PRODUCTION_URL",
];
const originalEnv = Object.fromEntries(
  envKeys.map((key) => [key, process.env[key]]),
);
const mock = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("X-Supabase-Api-Version", "2024-01-01");
  if (req.url.startsWith("/auth/v1/token")) {
    tokenRequests++;
    const input = JSON.parse(body);
    assert.equal(input.auth_code, tokenMarker);
    assert.equal(
      createHash("sha256").update(input.code_verifier).digest("base64url"),
      challenge,
    );
    if (tokenMode === "bad_verifier") {
      res.statusCode = 400;
      res.end(JSON.stringify({ code: "bad_code_verifier", msg: secretMarker }));
      return;
    }
    const jwt = `${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })).toString("base64url")}.synthetic-signature`;
    res.end(
      JSON.stringify({
        access_token: jwt,
        refresh_token: "synthetic-refresh-token",
        token_type: "bearer",
        expires_in: 3600,
        user: {
          id: userId,
          aud: "authenticated",
          role: "authenticated",
          app_metadata: { provider: "github" },
          user_metadata: {},
          created_at: "2026-12-01T00:00:00Z",
        },
      }),
    );
    return;
  }
  if (req.url.startsWith("/rest/v1/profiles")) {
    if (req.method === "POST") {
      profileRepairs++;
      assert.equal(JSON.parse(body).id, userId);
      res.statusCode = 201;
      res.end("[]");
      return;
    }
    if (profileMode === "error") {
      res.statusCode = 500;
      res.end(JSON.stringify({ code: "XX000", message: secretMarker }));
      return;
    }
    res.end(
      JSON.stringify(
        profileMode === "missing" ? [] : [{ id: userId, onboarded: true }],
      ),
    );
    return;
  }
  res.statusCode = 404;
  res.end("{}");
});
await new Promise((resolve) => mock.listen(0, "127.0.0.1", resolve));
let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`PASS ${name}`);
}
try {
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${mock.address().port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY =
    "synthetic-public-test-key";
  for (const key of envKeys.slice(2)) delete process.env[key];
  console.warn = (...args) => logs.push(args.map(String).join(" "));
  const { NextRequest } = await import("next/server.js");
  const start = await import(compiled("src/app/auth/github/route.ts"));
  const callback = await import(compiled("src/app/auth/callback/route.ts"));
  const helpers = await import(compiled("src/lib/auth-errors.ts"));
  const { authOrigin } = await import(compiled("src/lib/auth-origin.ts"));
  const { proxy } = await import(compiled("src/proxy.ts"));
  const makeStart = (origin) =>
    new NextRequest(`${origin}/auth/github`, {
      method: "POST",
      headers: { origin },
    });
  async function begin(origin = "http://localhost:3000") {
    const response = await start.POST(makeStart(origin));
    assert.equal(response.status, 303);
    const location = new URL(response.headers.get("location"));
    challenge = location.searchParams.get("code_challenge");
    assert.ok(challenge);
    return {
      response,
      location,
      cookies: response.cookies
        .getAll()
        .map(({ name, value }) => `${name}=${value}`)
        .join("; "),
    };
  }
  const exchange = (cookies) =>
    callback.GET(
      new NextRequest(
        `http://localhost:3000/auth/callback?code=${tokenMarker}`,
        { headers: { cookie: cookies } },
      ),
    );
  await check(
    "OAuth initiation writes a root-path SameSite=Lax PKCE cookie before redirect",
    async () => {
      const { response, location } = await begin();
      assert.equal(
        location.searchParams.get("redirect_to"),
        "http://localhost:3000/auth/callback",
      );
      assert.ok(
        response.cookies
          .getAll()
          .some(
            (cookie) =>
              cookie.name.endsWith("-code-verifier") && !!cookie.value,
          ),
      );
      assert.match(response.headers.get("set-cookie"), /Path=\//i);
      assert.match(response.headers.get("set-cookie"), /SameSite=lax/i);
      assert.match(response.headers.get("cache-control"), /no-store/);
    },
  );
  await check(
    "actual PKCE verifier exchanges successfully and session cookies reach redirect",
    async () => {
      const { cookies } = await begin();
      const response = await exchange(cookies);
      assert.equal(new URL(response.headers.get("location")).pathname, "/");
      assert.ok(
        response.cookies
          .getAll()
          .some(
            (cookie) =>
              cookie.name.startsWith("sb-127-auth-token") &&
              !cookie.name.includes("code-verifier") &&
              !!cookie.value,
          ),
      );
      assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    },
  );
  await check(
    "missing verifier does not contact Auth or report an email error",
    async () => {
      const before = tokenRequests;
      const response = await exchange("");
      assert.equal(tokenRequests, before);
      assert.equal(
        new URL(response.headers.get("location")).searchParams.get("error"),
        "oauth_pkce",
      );
    },
  );
  await check(
    "provider database errors stay distinct from email confirmation",
    async () => {
      const response = await callback.GET(
        new NextRequest(
          `http://localhost:3000/auth/callback?error=server_error&error_code=unexpected_failure&error_description=Database%20error%20saving%20new%20user%20${secretMarker}`,
        ),
      );
      assert.equal(
        new URL(response.headers.get("location")).searchParams.get("error"),
        "oauth_database",
      );
      assert.ok(
        !helpers.authErrorMessage("oauth_database").includes("confirmation"),
      );
    },
  );
  await check(
    "exchange errors are safely classified with no raw exception logging",
    async () => {
      tokenMode = "bad_verifier";
      const { cookies } = await begin();
      const response = await exchange(cookies);
      tokenMode = "success";
      assert.equal(
        new URL(response.headers.get("location")).searchParams.get("error"),
        "oauth_pkce",
      );
    },
  );
  await check(
    "new OAuth user missing a profile gets only their own draft repaired",
    async () => {
      profileMode = "missing";
      const { cookies } = await begin();
      const response = await exchange(cookies);
      profileMode = "complete";
      assert.equal(
        new URL(response.headers.get("location")).pathname,
        "/onboarding",
      );
      assert.equal(profileRepairs, 1);
    },
  );
  await check(
    "profile read failure preserves the authenticated session for onboarding",
    async () => {
      profileMode = "error";
      const { cookies } = await begin();
      const response = await exchange(cookies);
      profileMode = "complete";
      assert.equal(
        new URL(response.headers.get("location")).pathname,
        "/onboarding",
      );
      assert.ok(
        response.cookies
          .getAll()
          .some(
            (cookie) =>
              !cookie.name.includes("code-verifier") && !!cookie.value,
          ),
      );
    },
  );
  await check(
    "production redirects are HTTPS, cookies secure, and forwarded hosts allowlisted",
    async () => {
      const { response, location } = await begin(
        "https://breaktheice-aii.vercel.app",
      );
      assert.equal(
        location.searchParams.get("redirect_to"),
        "https://breaktheice-aii.vercel.app/auth/callback",
      );
      assert.match(response.headers.get("set-cookie"), /Secure/i);
      assert.equal(
        authOrigin({
          url: "https://untrusted.invalid/auth/callback",
          headers: new Headers({ "x-forwarded-host": "attacker.invalid" }),
        }),
        "https://breaktheice-aii.vercel.app",
      );
      const denied = await start.POST(
        new NextRequest("http://localhost:3000/auth/github", {
          method: "POST",
          headers: { origin: "https://attacker.invalid" },
        }),
      );
      assert.equal(
        new URL(denied.headers.get("location")).searchParams.get("error"),
        "oauth_origin",
      );
    },
  );
  await check(
    "fragment reports accept only categories and never log descriptions",
    async () => {
      const response = await callback.POST(
        new NextRequest("http://localhost:3000/auth/callback", {
          method: "POST",
          headers: { origin: "http://localhost:3000" },
          body: JSON.stringify({
            failure: "oauth_database",
            code: secretMarker,
            error_description: secretMarker,
          }),
        }),
      );
      assert.equal(response.status, 204);
    },
  );
  await check("proxy leaves in-flight OAuth callbacks untouched", async () => {
    const before = tokenRequests;
    await proxy(
      new NextRequest(
        `http://localhost:3000/auth/callback?code=${tokenMarker}`,
      ),
    );
    assert.equal(tokenRequests, before);
  });
  await check(
    "diagnostics exclude synthetic codes, tokens, cookies and provider descriptions",
    async () => {
      assert.ok(logs.length > 0);
      const output = logs.join("\n");
      for (const secret of [
        tokenMarker,
        secretMarker,
        "synthetic-refresh-token",
        "synthetic-signature",
      ])
        assert.ok(!output.includes(secret));
    },
  );
  console.log(`\n${passed} OAuth regression checks passed.`);
} finally {
  console.warn = originalWarn;
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
  await new Promise((resolve) => mock.close(resolve));
}
