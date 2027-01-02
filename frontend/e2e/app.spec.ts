import { expect, type Page } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { API_ORIGIN as API, test, waitForAuthSettled } from "./fixtures";
import { destination, link, makeSession, mockApi } from "./mock-api";

const resolverPort = Number(process.env.PLAYWRIGHT_RESOLVER_PORT || 4174);

async function home(page: Page, authenticated = false) {
  await page.goto("/");
  await waitForAuthSettled(page, { authenticated });
}

async function dashboard(page: Page) {
  await page.goto("/dashboard");
  await waitForAuthSettled(page, { authenticated: true });
}

function dashboardTab(page: Page, name: string) {
  return page.getByRole("navigation", { name: "Dashboard" }).getByRole("button", { name, exact: true });
}

async function signIn(page: Page) {
  await home(page);
  await page.getByRole("button", { name: "Log in" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await dialog.getByLabel("Email").fill("ada@example.com");
  await dialog.getByLabel("Password").fill("password123");
  await dialog.getByRole("button", { name: "Sign in" }).click();
  await waitForAuthSettled(page, { authenticated: true });
  // Let the initial recent-links request finish before expiring the token.
  await expect(page.locator("#analytics").getByText(/\/abc123$/)).toBeVisible();
}

async function track(page: Page) {
  await page.getByRole("tab", { name: "Track & Manage" }).click();
  await page.getByPlaceholder("Paste a short link or code").fill("abc123");
  await page.getByRole("button", { name: "Track", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Track & Manage" });
  await expect(panel.getByRole("link", { name: /\/abc123$/ })).toBeVisible();
  await expect(panel.locator("dl")).toContainText(/Clicks.*42.*Unique visits.*30/);
}

function apiResponse(page: Page, method: string, path: string) {
  return page.waitForResponse(response =>
    response.request().method() === method && response.url() === API + path);
}

test("home HTML and JS bundles keep the resolver origin private", async ({ page, request, network, baseURL }) => {
  mockApi(network);
  await home(page);
  await expect(page.getByRole("heading", { name: /Long URLs\./ })).toBeVisible();
  function check(text: string, label: string) {
    for (const value of ["localhost:3002", "127.0.0.1:3002", "SHORTLY_RESOLVER_ORIGIN", `127.0.0.1:${resolverPort}`]) {
      expect(text.includes(value), `${label} contains ${value}`).toBe(false);
    }
  }
  check(await page.content(), "home");
  const scripts = await page.locator("script[src]").evaluateAll(nodes => nodes.map(node => (node as HTMLScriptElement).src));
  expect(scripts.length).toBeGreaterThan(0);
  for (const url of scripts) {
    expect(new URL(url).origin).toBe(baseURL);
    const response = await request.get(url, { maxRedirects: 0 });
    expect(response.ok()).toBe(true);
    check(await response.text(), url);
  }
});

test("reactive 401 refresh replays the protected lookup, rotates JWT and signs out", async ({ page, network }) => {
  const state = mockApi(network);
  await signIn(page);
  state.expiredTokens.add("token-initial");
  state.refreshSession = makeSession({ accessToken: "token-rotated-401", expiresIn: 3600 }, { displayName: "Ada Rotated" });
  const start = state.authHeaders.length;
  await track(page);
  const requests = state.authHeaders.slice(start).filter(call => [
    "/api/v1/links", "/api/v1/auth/refresh", "/api/v1/links/11/analytics",
  ].includes(call.path));
  expect(requests).toMatchObject([
    { method: "GET", path: "/api/v1/links", authorization: "Bearer token-initial", status: 401 },
    { method: "POST", path: "/api/v1/auth/refresh", status: 200 },
    { method: "GET", path: "/api/v1/links", authorization: "Bearer token-rotated-401", status: 200 },
    { method: "GET", path: "/api/v1/links/11/analytics", authorization: "Bearer token-rotated-401", status: 200 },
  ]);
  expect(requests[2].search).toBe(requests[0].search);
  await page.getByRole("button", { name: "Account menu for Ada Rotated" }).click();
  const logout = apiResponse(page, "POST", "/api/v1/auth/logout");
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const logoutResp = await logout;
  expect(logoutResp.status()).toBe(204);
  expect((await logoutResp.request().sizes()).responseBodySize).toBe(0);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("proactive JWT refresh rotates the session before the next lookup", async ({ page, network }) => {
  const state = mockApi(network, { session: makeSession({ accessToken: "token-expiring", expiresIn: 31 }) });
  state.refreshSession = makeSession({ accessToken: "token-proactive-refreshed" }, { displayName: "Ada Proactive" });
  await signIn(page);
  await expect.poll(() => state.refreshCalls, { timeout: 5000 }).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole("button", { name: /Account menu for Ada Proactive/i })).toBeVisible({ timeout: 5000 });
  const start = state.authHeaders.length;
  await track(page);
  expect(state.authHeaders.slice(start)).toContainEqual(expect.objectContaining({
    method: "GET", path: "/api/v1/links", authorization: "Bearer token-proactive-refreshed", status: 200,
  }));
});

test("signup resends the verification code and signs in with all six digits", async ({ page, network }) => {
  const email = "new@example.com";
  mockApi(network, { session: makeSession({}, { email, displayName: "New User" }) });
  await home(page);
  await page.getByRole("button", { name: "Sign up" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByLabel(/Your name/i).fill("New User");
  await dialog.getByLabel("Password").fill("password123");
  await dialog.getByRole("button", { name: "Create account" }).click();
  const resend = dialog.getByRole("button", { name: "Resend code" });
  await expect(resend).toBeVisible();
  const response = apiResponse(page, "POST", "/api/v1/auth/verify-email/resend");
  await resend.click();
  expect((await response).status()).toBe(204);
  expect((await (await response).request().sizes()).responseBodySize).toBe(0);
  await expect(dialog.getByText("A fresh code has been sent.")).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await dialog.getByRole("textbox", { name: `Digit ${i + 1} of 6` }).fill(String(i + 1));
  }
  const verify = apiResponse(page, "POST", "/api/v1/auth/verify-email");
  await dialog.getByRole("button", { name: "Verify & sign in" }).click();
  expect((await verify).request().postDataJSON()).toEqual({ email, code: "123456" });
  await expect(page.getByRole("button", { name: "Account menu for New User" })).toBeVisible();
});

test("alias uniqueness and expiry in Recent links, Expiring soon and My Links", async ({ page, network }) => {
  const state = mockApi(network, { authenticated: true });
  state.plan.entitlements.customAliases = true;
  await home(page, true);
  const input = page.getByPlaceholder("Paste your long URL here…");
  await input.fill("https://example.com/landing");
  await page.getByText("Advanced options").click();
  await page.getByLabel(/Custom alias/i).fill("my-alias");
  const expiry = await page.evaluate(() => {
    const time = new Date(Date.now() + 3 * 86_400_000);
    time.setSeconds(0, 0);
    return {
      local: new Date(time.getTime() - time.getTimezoneOffset() * 60000).toISOString().slice(0, 16),
      display: time.toLocaleString(),
    };
  });
  await page.locator('input[name="expiry"]').fill(expiry.local);
  await page.getByRole("button", { name: "Shorten", exact: true }).click();
  await expect(page.getByText("Your short link is ready")).toBeVisible();
  const shortLink = page.locator("#shorten").getByRole("link", { name: /\/my-alias$/ });
  await expect(shortLink).toHaveAttribute("href", API + "/my-alias");
  await expect(shortLink).toHaveAttribute("target", "_blank");
  const recent = page.locator("section#analytics li").filter({ hasText: "my-alias" });
  await expect(recent).toContainText(expiry.display);
  await expect(recent).not.toContainText("Never");

  await home(page, true);
  await input.fill("https://example.com/other");
  await page.getByText("Advanced options").click();
  await page.getByLabel(/Custom alias/i).fill("my-alias");
  await page.getByRole("button", { name: "Shorten", exact: true }).click();
  await expect(page.getByText("That alias is already taken.")).toBeVisible();

  await dashboard(page);
  await page.getByRole("button", { name: /Show analytics/ }).click();
  const soon = page.locator('section[aria-labelledby="expiring-heading"] li').filter({ hasText: "my-alias" });
  await expect(soon).toContainText(/\d+d left|Expires in \d+[hm]/);
  await dashboardTab(page, "My Links").click();
  const row = page.getByRole("listitem").filter({ hasText: "my-alias" });
  await expect(row).toContainText(`Expires ${expiry.display}`);
  await expect(row).not.toContainText("Never expires");
});

test("QR modal loads authenticated PNG and closes", async ({ page, network }) => {
  const state = mockApi(network, { authenticated: true });
  await home(page, true);
  await page.getByPlaceholder("Paste your long URL here…").fill("https://example.com/qr");
  await page.getByRole("button", { name: "Shorten", exact: true }).click();
  await expect(page.getByText("Your short link is ready")).toBeVisible();
  await page.locator("#shorten").getByRole("button", { name: /Show QR code for/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Scan to open")).toBeVisible();
  const image = dialog.getByRole("img", { name: /QR code for/ });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  expect(state.authHeaders).toContainEqual(expect.objectContaining({
    method: "GET", path: "/api/v1/links/99/qr", authorization: "Bearer token-initial", status: 200,
  }));
  await expect(dialog.getByRole("button", { name: "Copy link" })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Download PNG" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
});

test("dashboard ranges update chart bars and advanced analytics enforces the plan", async ({ page, network }) => {
  const state = mockApi(network, { authenticated: true, rangeTotals: { 7: 14, 90: 108 } });
  // Simulate stale entitlement data. Only an entitled client asks for breakdowns.
  state.plan.entitlements.advancedAnalytics = true;
  await dashboard(page);
  await expect(page.getByRole("progressbar", { name: "2 of 50 links used" })).toBeVisible();
  await expect(page.getByText("Active links", { exact: true }).first()).toBeVisible();
  const toggle = page.getByRole("button", { name: /Show analytics|Hide analytics/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const chart = page.locator('#chart-card svg[role="img"]');
  await expect(chart).toHaveAttribute("aria-label", /42 clicks/);
  await expect(chart.locator("rect").first()).toBeVisible();
  const picker = page.getByRole("group", { name: "Reporting window" });
  for (const [days, clicks] of [[7, 14], [90, 108]]) {
    const button = picker.getByRole("button", { name: `${days}d`, exact: true });
    const response = apiResponse(page, "GET", `/api/v1/links/11/analytics?days=${days}`);
    await button.click();
    expect((await response).status()).toBe(200);
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(chart).toHaveAttribute("aria-label", new RegExp(`^${clicks} clicks`));
  }

  const advanced = apiResponse(page, "GET", "/api/v1/links/11/analytics/advanced?days=90");
  await dashboardTab(page, "Analytics").click();
  await expect(page.getByRole("combobox", { name: "Link for analytics" })).toHaveValue("11");
  expect((await advanced).status()).toBe(403);
  await expect(page.locator("#link-analytics").getByRole("alert")).toContainText("Advanced analytics requires the paid plan.");

  state.plan.entitlements.advancedAnalytics = false;
  await dashboard(page);
  await dashboardTab(page, "Analytics").click();
  const gate = page.locator('section[aria-labelledby="advanced-heading"]');
  await expect(gate).toContainText("unavailable on your current plan");
  await expect(gate.getByRole("button", { name: "Choose your tier" })).toBeVisible();
});

test("empty dashboard shows zero links used", async ({ page, network }) => {
  mockApi(network, { authenticated: true, links: [] });
  await dashboard(page);
  await expect(page.getByText("No links yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "0 of 50 links used" })).toBeVisible();
});

test("deleting from My Links reloads exhausted quota and shows the last remaining link", async ({ page, network }) => {
  const state = mockApi(network, {
    authenticated: true,
    links: Array.from({ length: 50 }, (_, i) => link(i + 1, `lim${i + 1}`)),
    usage: { used: 50, limit: 50, unlimited: false, remaining: 0 },
  });
  await dashboard(page);
  await expect(page.getByRole("progressbar", { name: "50 of 50 links used" })).toBeVisible();
  await expect(page.getByText("Link limit reached. Upgrade to create more links.", { exact: true })).toBeVisible();
  await dashboardTab(page, "My Links").click();
  await page.getByRole("button", { name: "Actions for lim1", exact: true }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const start = state.authHeaders.length;
  const deleted = apiResponse(page, "DELETE", "/api/v1/links/1");
  await page.getByRole("button", { name: "Delete link", exact: true }).click();
  const delResp = await deleted;
  expect(delResp.status()).toBe(204);
  expect((await delResp.request().sizes()).responseBodySize).toBe(0);
  await expect(page.getByRole("progressbar", { name: "49 of 50 links used" })).toBeVisible();
  await expect(page.getByText("1 link remaining.", { exact: true })).toBeVisible();
  expect(state.authHeaders.slice(start).filter(call =>
    call.method === "DELETE" || call.path === "/api/v1/account/usage")).toMatchObject([
    { method: "DELETE", path: "/api/v1/links/1", status: 204 },
    { method: "GET", path: "/api/v1/account/usage", status: 200 },
  ]);
});

test("password gate rejects a bad password then follows the verified access redirect", async ({ page, network }) => {
  const state = mockApi(network, { allowedDestinations: { [destination]: "Destination reached" } });
  await page.goto("/verify?code=abc123");
  await waitForAuthSettled(page, { authenticated: false });
  const password = page.getByLabel("Password for /abc123");
  const submit = page.getByRole("button", { name: "Continue" });
  await password.fill("wrongpass");
  const denied = apiResponse(page, "POST", "/api/v1/links/abc123/verify");
  await submit.click();
  expect((await denied).status()).toBe(401);
  await expect(page.locator("form").getByRole("alert")).toHaveText("Incorrect link password. Try again.");
  await expect(page).toHaveURL("/verify?code=abc123");
  await password.fill("secret123");
  await submit.click();
  await expect(page).toHaveURL(destination);
  await expect(page.getByRole("heading", { name: "Destination reached" })).toBeVisible();
  expect(state.authHeaders).toContainEqual(expect.objectContaining({
    method: "GET", path: "/abc123", search: "?access=link-access", status: 302,
  }));
});

test("Next.js short-code route forwards redirects, password gates and unavailable links", async ({ page, network, request }) => {
  const target = "https://example.com/route-dest";
  mockApi(network, { allowedDestinations: { [target]: "Route destination reached" } });
  const resolver = createServer((req, res) => {
    switch (req.url) {
      case "/active-code": return res.writeHead(302, { location: target }).end();
      case "/locked-code": return res.writeHead(401).end();
      case "/expired-code": return res.writeHead(410).end("This short link has expired");
      case "/missing-code": return res.writeHead(404).end();
      default: return res.writeHead(500).end();
    }
  });
  resolver.listen(resolverPort, "127.0.0.1");
  await once(resolver, "listening").catch(cause => {
    throw new Error(`Could not bind test resolver to 127.0.0.1:${resolverPort}`, { cause });
  });
  try {
    const get = (path: string) => request.get(path, { maxRedirects: 0 });
    const active = await get("/active-code");
    expect(active.status()).toBe(302);
    expect(active.headers()).toMatchObject({ location: target, "cache-control": "no-store" });
    await page.goto("/active-code");
    await expect(page).toHaveURL(target);
    await expect(page.getByRole("heading", { name: "Route destination reached" })).toBeVisible();

    const locked = await get("/locked-code");
    expect(locked.status()).toBe(303);
    expect(locked.headers().location).toBe("/verify?code=locked-code");
    await page.goto("/locked-code");
    await expect(page).toHaveURL("/verify?code=locked-code");
    await waitForAuthSettled(page, { authenticated: false });

    const expired = await get("/expired-code");
    expect(expired.status()).toBe(410);
    expect(expired.headers()["x-robots-tag"]).toBe("noindex");
    expect(await expired.text()).toContain("<h1>Link expired</h1>");
    const missing = await get("/missing-code");
    expect(missing.status()).toBe(404);
    expect(await missing.text()).toContain("<h1>Link not found</h1>");
  } finally {
    resolver.close();
    await once(resolver, "close");
  }
});
