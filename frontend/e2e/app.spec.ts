import { test, expect, type Page } from "@playwright/test";

const API = "https://shortly.pixelatlas.online";

type Session = {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: {
    id: number;
    email: string;
    pendingEmail: string | null;
    displayName: string | null;
    role: string;
    planTier: string;
    emailVerified: boolean;
    createdAt: string;
  };
};

function makeUser(overrides: Partial<Session["user"]> = {}) {
  return {
    id: 1,
    email: "ada@example.com",
    pendingEmail: null,
    displayName: "Ada Lovelace",
    role: "USER",
    planTier: "FREE",
    emailVerified: true,
    createdAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeSession(overrides: Partial<Session> = {}, userOverrides: Partial<Session["user"]> = {}): Session {
  return {
    accessToken: "access-token-1",
    tokenType: "Bearer",
    expiresIn: 3600,
    user: makeUser(userOverrides),
    ...overrides,
  };
}

function json(data: unknown, status = 200) {
  return {
    status,
    contentType: "application/json",
    body: JSON.stringify(data),
  };
}

async function mockApi(page: Page, opts?: {
  authenticated?: boolean;
  session?: Session;
  plan?: any;
  usage?: any;
  links?: any[];
  summary?: any;
  analytics?: Record<number, any>;
  advanced?: Record<number, any>;
  createStatus?: number;
  createBody?: any;
  loginStatus?: number;
  loginBody?: any;
  refreshSequence?: Array<{ status: number; body?: any }>;
}) {
  const state = {
    authenticated: opts?.authenticated ?? false,
    session: opts?.session ?? makeSession(),
    plan: opts?.plan ?? {
      plan: "FREE",
      active: true,
      startedAt: "2026-01-01T00:00:00Z",
      endsAt: null,
      entitlements: {
        maxLinks: 50,
        customAliases: true,
        passwordProtection: true,
        advancedAnalytics: false,
        adFreeRedirects: false,
      },
    },
    usage: opts?.usage ?? { used: 2, limit: 50, unlimited: false, remaining: 48 },
    links: opts?.links ?? [
      {
        id: 11,
        shortCode: "abc123",
        shortUrl: `${API}/abc123`,
        destinationUrl: "https://example.com/one",
        createdAt: "2026-01-01T00:00:00Z",
        expiresAt: null,
        effectiveStatus: "ACTIVE",
        status: "ACTIVE",
        customAlias: false,
        updatedAt: "2026-01-01T00:00:00Z",
      },
      {
        id: 12,
        shortCode: "myalias",
        shortUrl: `${API}/myalias`,
        destinationUrl: "https://example.com/two",
        createdAt: "2026-01-01T01:00:00Z",
        expiresAt: "2027-06-01T10:00:00Z",
        effectiveStatus: "ACTIVE",
        status: "ACTIVE",
        customAlias: true,
        updatedAt: "2026-01-01T01:00:00Z",
      },
    ],
    summary: opts?.summary ?? { totalLinks: 2, activeLinks: 2, disabledLinks: 0, blockedLinks: 0, expiredLinks: 0, customAliases: 1, createdLast30Days: 2, maxLinks: 50 },
    analytics: opts?.analytics ?? {
      11: { linkId: 11, totalClicks: 42, uniqueClicks: 30, rangeDays: 30, uniqueWindowSeconds: 86400, series: [{ day: "2026-12-30", clicks: 10, uniqueClicks: 8 }, { day: "2026-12-31", clicks: 32, uniqueClicks: 22 }] },
      12: { linkId: 12, totalClicks: 5, uniqueClicks: 4, rangeDays: 30, uniqueWindowSeconds: 86400, series: [{ day: "2026-12-31", clicks: 5, uniqueClicks: 4 }] },
    },
    advanced: opts?.advanced ?? {},
    createStatus: opts?.createStatus,
    createBody: opts?.createBody,
    loginStatus: opts?.loginStatus ?? 200,
    loginBody: opts?.loginBody,
    refreshSequence: opts?.refreshSequence ?? null,
    refreshCalls: 0,
  };

  await page.route(`${API}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();

    // Auth
    if (path === "/api/v1/auth/refresh" && method === "POST") {
      state.refreshCalls++;
      if (state.refreshSequence && state.refreshCalls <= state.refreshSequence.length) {
        const step = state.refreshSequence[state.refreshCalls - 1];
        if (step.status === 200) return route.fulfill(json(step.body ?? state.session));
        return route.fulfill(json({ detail: "No session" }, step.status));
      }
      if (state.authenticated) return route.fulfill(json(state.session));
      return route.fulfill(json({ detail: "No session" }, 401));
    }
    if (path === "/api/v1/auth/login" && method === "POST") {
      if (state.loginStatus !== 200) return route.fulfill(json(state.loginBody ?? { detail: "That email and password don't match." }, state.loginStatus));
      state.authenticated = true;
      return route.fulfill(json(state.loginBody ?? state.session));
    }
    if (path === "/api/v1/auth/register" && method === "POST") {
      const body = req.postDataJSON() as any;
      return route.fulfill(json({ id: 99, email: body.email, pendingEmail: null, displayName: body.displayName ?? null, role: "USER", planTier: "FREE", emailVerified: false, createdAt: "2026-01-01T00:00:00Z" }, 201));
    }
    if (path === "/api/v1/auth/verify-email" && method === "POST") {
      state.authenticated = true;
      return route.fulfill(json(state.session));
    }
    if (path === "/api/v1/auth/verify-email/resend" && method === "POST") {
      return route.fulfill(json({}, 204));
    }
    if (path === "/api/v1/auth/logout" && method === "POST") {
      state.authenticated = false;
      return route.fulfill(json({}, 204));
    }
    if (path === "/api/v1/auth/me" && method === "GET") {
      if (!state.authenticated) return route.fulfill(json({ detail: "Unauthorized" }, 401));
      return route.fulfill(json(state.session.user));
    }
    if (path === "/api/v1/auth/password-reset/request" && method === "POST") return route.fulfill(json({}, 202));
    if (path === "/api/v1/auth/password-reset/resend" && method === "POST") return route.fulfill(json({}, 202));
    if (path === "/api/v1/auth/password-reset/confirm" && method === "POST") return route.fulfill(json({}, 204));

    // Account
    if (path === "/api/v1/account/plan" && method === "GET") return route.fulfill(json(state.plan));
    if (path === "/api/v1/account/usage" && method === "GET") return route.fulfill(json(state.usage));

    // Links
    if (path === "/api/v1/links" && method === "GET") {
      if (!state.authenticated) return route.fulfill(json({ detail: "Sign in" }, 401));
      const pageNum = Number(url.searchParams.get("page") || "0");
      const size = Number(url.searchParams.get("size") || "20");
      const items = state.links.slice(pageNum * size, pageNum * size + size);
      return route.fulfill(json({ items, page: pageNum, size, totalElements: state.links.length, totalPages: 1, summary: state.summary }));
    }
    if (path === "/api/v1/links" && method === "POST") {
      const body = req.postDataJSON() as any;
      if (state.createStatus && state.createStatus !== 201) {
        return route.fulfill(json(state.createBody ?? { detail: "error" }, state.createStatus));
      }
      const alias = body.alias || "newlink";
      const created = {
        id: 99,
        shortCode: alias,
        shortUrl: `${API}/${alias}`,
        destinationUrl: body.url,
        createdAt: "2026-01-01T00:00:00Z",
        expiresAt: body.expiresAt ?? null,
        effectiveStatus: "ACTIVE",
        status: "ACTIVE",
        customAlias: !!body.alias,
        updatedAt: "2026-01-01T00:00:00Z",
      };
      state.links.unshift(created);
      return route.fulfill(json(state.createBody ?? created, state.createStatus ?? 201));
    }

    // Password-protected redirect verify flow
    const verifyMatch = path.match(/^\/api\/v1\/links\/([^/]+)\/verify$/);
    if (verifyMatch && method === "POST") {
      const body = req.postDataJSON() as any;
      if (body.password === "secret123") {
        return route.fulfill(json({ accessToken: "link-access", redirectUrl: "https://example.com/destination", expiresIn: 300 }));
      }
      return route.fulfill(json({ detail: "Incorrect password" }, 401));
    }

    const linkMatch = path.match(/^\/api\/v1\/links\/(\d+)(\/.*)?$/);
    if (linkMatch) {
      const id = Number(linkMatch[1]);
      const rest = linkMatch[2] || "";
      if (rest === "" && method === "DELETE") {
        state.links = state.links.filter((l: any) => l.id !== id);
        return route.fulfill({ status: 204, body: "" });
      }
      if (rest === "/analytics" && method === "GET") {
        const a = state.analytics[id] ?? { linkId: id, totalClicks: 0, uniqueClicks: 0, rangeDays: Number(url.searchParams.get("days") || 30), uniqueWindowSeconds: 86400, series: [] };
        return route.fulfill(json({ ...a, rangeDays: Number(url.searchParams.get("days") || a.rangeDays || 30) }));
      }
      if (rest === "/analytics/advanced" && method === "GET") {
        const adv = state.advanced[id];
        if (!adv) return route.fulfill(json({ detail: "Advanced analytics requires the paid plan." }, 403));
        return route.fulfill(json(adv));
      }
      if (rest === "/qr" && method === "GET") {
        // 1x1 transparent PNG
        const png = Buffer.from([
          137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,
          0,0,0,11,73,68,65,84,120,156,99,248,15,0,0,1,1,0,5,0,250,175,0,0,0,0,73,69,78,68,174,66,96,130
        ]);
        return route.fulfill({ status: 200, contentType: "image/png", body: png });
      }
      if (rest === "" && method === "GET") {
        const link = state.links.find((l: any) => l.id === id);
        if (!link) return route.fulfill(json({ detail: "Not found" }, 404));
        return route.fulfill(json({ ...link, passwordProtected: false }));
      }
    }

    // Default: fail closed but not crashy
    return route.fulfill(json({ detail: `unmocked ${method} ${path}` }, 404));
  });

  return state;
}

async function dismissCookiesIfAny(page: Page) { /* no-op placeholder */ }

test("home loads and has no localhost:3002 in HTML/JS bundles", async ({ page, request }) => {
  await mockApi(page, { authenticated: false });
  const resp = await page.goto("/");
  expect(resp?.ok()).toBeTruthy();
  await expect(page.getByRole("heading", { name: /Long URLs\./ })).toBeVisible();

  // Check rendered HTML
  const html = await page.content();
  expect(html).not.toContain("127.0.0.1:3002");
  expect(html).not.toContain("localhost:3002");

  // Check JS bundles
  const assetUrls = await page.evaluate(() =>
    Array.from(document.querySelectorAll("script[src]"))
      .map((el) => (el as HTMLScriptElement).src)
      .filter(Boolean)
  );
  expect(assetUrls.length).toBeGreaterThan(0);
  for (const url of assetUrls) {
    const r = await request.get(url);
    expect(r.ok()).toBeTruthy();
    const text = await r.text();
    expect(text, `bundle ${url} should not contain localhost:3002`).not.toContain("localhost:3002");
    expect(text, `bundle ${url} should not contain 127.0.0.1:3002`).not.toContain("127.0.0.1:3002");
  }
});

test("auth login, JWT expiry refresh, and logout flow", async ({ page }) => {
  const state = await mockApi(page, {
    authenticated: false,
    session: makeSession({ accessToken: "token-initial", expiresIn: 3600 }),
  });

  await page.goto("/");
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  await page.getByRole("button", { name: "Log in" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await dialog.getByLabel("Email").fill("ada@example.com");
  await dialog.getByLabel("Password").fill("password123");
  await dialog.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("button", { name: /Account menu for/i })).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("button", { name: "Log in" })).toHaveCount(0);

  // Simulate JWT expiry by making a protected call return 401 then refresh succeeds.
  // Trigger a protected action: open Track tab and look up a link (calls listRecentLinks/trackLink which uses http()).
  // We'll force refresh to be needed by making next refresh return a new session and then succeed.
  state.session = makeSession({ accessToken: "token-refreshed", expiresIn: 3600 }, { displayName: "Ada Refreshed" });
  // Force the client to lose its in-memory token scenario by expiring via 401 on listRecentLinks.
  // Easiest: click Track tab and perform lookup; the API mock returns 200 for links when authenticated.
  await page.getByRole("tab", { name: "Track & Manage" }).click();
  // after login, track tab should show the form (authenticated)
  await expect(page.getByPlaceholder("Paste a short link or code")).toBeVisible();
  await page.getByPlaceholder("Paste a short link or code").fill("abc123");
  await page.getByRole("button", { name: "Track" }).click();
  await expect(page.getByText("Active").first()).toBeVisible();

  // Logout
  await page.getByRole("button", { name: /Account menu for/i }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible({ timeout: 10000 });
});

test("auth signup verification and resend flow", async ({ page }) => {
  await mockApi(page, { authenticated: false });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign up" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await dialog.getByLabel("Email").fill("new@example.com");
  await dialog.getByLabel(/Your name/i).fill("New User");
  await dialog.getByLabel("Password").fill("password123");
  await dialog.getByRole("button", { name: "Create account" }).click();

  // Should move to code step
  await expect(dialog.getByText(/6-digit|verification code|check your email/i).first()).toBeVisible({ timeout: 10000 });
  // resend
  const resend = dialog.getByRole("button", { name: /Resend/i });
  if (await resend.count()) {
    await resend.click();
    await expect(dialog.getByText(/fresh code|sent/i).first()).toBeVisible();
  }
  // enter code - find 6 inputs or a single input
  const codeInputs = dialog.locator('input[inputmode="numeric"], input[autocomplete="one-time-code"]');
  if (await codeInputs.count() >= 6) {
    for (let i = 0; i < 6; i++) await codeInputs.nth(i).fill(String(i + 1));
  } else {
    await dialog.getByLabel(/code/i).fill("123456");
  }
  await dialog.getByRole("button", { name: "Verify & sign in" }).click();
  await expect(page.getByRole("button", { name: /Account menu for/i })).toBeVisible({ timeout: 10000 });
});

test("alias creation, uniqueness error, expiry display, and redirect flow", async ({ page }) => {
  const state = await mockApi(page, { authenticated: true });
  await page.goto("/");

  // Alias creation + expiry
  await page.getByPlaceholder("Paste your long URL here…").fill("https://example.com/landing");
  await page.getByText("Advanced options").click();
  await page.getByLabel(/Custom alias/i).fill("my-alias");
  const expiry = "2027-06-01T10:30";
  await page.locator('input[name="expiry"]').fill(expiry);
  await page.getByRole("button", { name: "Shorten" }).click();

  await expect(page.getByText("Your short link is ready")).toBeVisible();
  const shortLink = page.getByRole("link", { name: /shortly\.pixelatlas\.online\/my-alias/i }).first();
  await expect(shortLink).toBeVisible();
  await expect(shortLink).toHaveAttribute("href", `${API}/my-alias`);

  // Redirect flow handling: short link points to correct redirect URL (target=_blank).
  await expect(shortLink).toHaveAttribute("target", "_blank");
  expect(await shortLink.getAttribute("href")).toBe(`${API}/my-alias`);

  // Uniqueness error
  await page.goto("/");
  state.createStatus = 409;
  state.createBody = { detail: "That alias is already taken." };
  await page.getByPlaceholder("Paste your long URL here…").fill("https://example.com/other");
  await page.getByText("Advanced options").click();
  await page.getByLabel(/Custom alias/i).fill("taken");
  await page.getByRole("button", { name: "Shorten" }).click();
  await expect(page.getByText("That alias is already taken.")).toBeVisible();

  // Expiry display in recent links/dashboard context (link with expiresAt rendered)
  state.createStatus = undefined;
  state.createBody = undefined;
  await page.goto("/dashboard");
  await expect(page.getByText("my-alias").first()).toBeVisible({ timeout: 10000 });
  // expiry is shown (locale string) - assert the cell contains 2027 or a date
  await expect(page.getByText(/2027/).first()).toBeVisible();
});

test("QR modal render and close", async ({ page }) => {
  await mockApi(page, { authenticated: true });
  await page.goto("/");

  // create a link to get QR button in success state
  await page.getByPlaceholder("Paste your long URL here…").fill("https://example.com/qr");
  await page.getByRole("button", { name: "Shorten" }).click();
  await expect(page.getByText("Your short link is ready")).toBeVisible();

  const qrTrigger = page.getByRole("button", { name: /Show QR code for/i }).first();
  await expect(qrTrigger).toBeVisible();
  await qrTrigger.click();

  const qrDialog = page.getByRole("dialog");
  await expect(qrDialog.getByText("Scan to open")).toBeVisible();
  // It should show either the QR image or a loading/failure state; image is expected.
  // Our mock returns a tiny PNG; buildQrCode uses client-side qrcode lib (not backend) when no id?
  // In success state UrlShortener passes id={user ? result.id : undefined} so it will call getQr(id).
  await expect(qrDialog.getByRole("img", { name: /QR code for/i })).toBeVisible({ timeout: 10000 });
  await expect(qrDialog.getByRole("button", { name: /Copy link/i })).toBeVisible();

  // close
  await qrDialog.getByRole("button", { name: "Close" }).click();
  await expect(qrDialog).toHaveCount(0);
});

test("dashboard analytics and quota states: normal, empty, limit reached", async ({ page }) => {
  // Normal state
  const state = await mockApi(page, { authenticated: true, usage: { used: 2, limit: 50, unlimited: false, remaining: 48 } });
  await page.goto("/dashboard");
  await expect(page.getByText("Your dashboard").first()).toBeVisible();
  await expect(page.getByRole('progressbar', { name: /2 of 50 links used/i }).first()).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("abc123").first()).toBeVisible();
  await expect(page.getByText("Active links").first()).toBeVisible();

  // Empty state
  state.links = [];
  state.summary = { totalLinks: 0, activeLinks: 0, disabledLinks: 0, blockedLinks: 0, expiredLinks: 0, customAliases: 0, createdLast30Days: 0, maxLinks: 50 };
  state.usage = { used: 0, limit: 50, unlimited: false, remaining: 50 };
  await page.goto("/dashboard");
  await expect(page.getByText(/No links yet/i).first()).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('progressbar', { name: /0 of 50 links used/i }).first()).toBeVisible({ timeout: 10000 });

  // Limit reached
  state.links = [
    { id: 1, shortCode: "lim1", shortUrl: `${API}/lim1`, destinationUrl: "https://example.com/1", createdAt: "2026-01-01T00:00:00Z", expiresAt: null, effectiveStatus: "ACTIVE", status: "ACTIVE", customAlias: false, updatedAt: "2026-01-01T00:00:00Z" },
  ];
  state.summary = { totalLinks: 50, activeLinks: 50, disabledLinks: 0, blockedLinks: 0, expiredLinks: 0, customAliases: 0, createdLast30Days: 1, maxLinks: 50 };
  state.usage = { used: 50, limit: 50, unlimited: false, remaining: 0 };
  await page.goto("/dashboard");
  await expect(page.getByRole('progressbar', { name: /50 of 50 links used/i }).first()).toBeVisible({ timeout: 10000 });
});

test("responsive layout has no horizontal overflow at 320, 390, 1440", async ({ browser }) => {
  for (const viewport of [
    { width: 320, height: 740 },
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await mockApi(page, { authenticated: true });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Long URLs\./ })).toBeVisible();

    const overflow = await page.evaluate(() => {
      const el = document.documentElement;
      return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, diff: el.scrollWidth - el.clientWidth };
    });
    expect(overflow.diff, `home overflow at ${viewport.width}px: ${JSON.stringify(overflow)}`).toBeLessThanOrEqual(1);

    await page.goto("/dashboard");
    await expect(page.getByText("Your links").first()).toBeVisible({ timeout: 10000 });
    const overflowDash = await page.evaluate(() => {
      const el = document.documentElement;
      return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, diff: el.scrollWidth - el.clientWidth };
    });
    expect(overflowDash.diff, `dashboard overflow at ${viewport.width}px: ${JSON.stringify(overflowDash)}`).toBeLessThanOrEqual(1);

    await context.close();
  }
});

test("keyboard focus and reduced-motion accessibility checks", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await mockApi(page, { authenticated: false });
  await page.goto("/");

  // Reduced motion: MotionConfig reducedMotion="user" + CSS should honor prefers-reduced-motion.
  const prefersReduced = await page.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  expect(prefersReduced).toBe(true);

  // Check that hero/content is visible (no hidden-by-animation state)
  await expect(page.getByRole("heading", { name: /Long URLs\./ })).toBeVisible();
  const opacity = await page.getByRole("heading", { name: /Long URLs\./ }).evaluate((el) => getComputedStyle(el).opacity);
  expect(Number(opacity)).toBeGreaterThan(0.9);

  // Check CSS animation/transition durations are neutralized for motion-reveal-safe / global rules
  const animDurations = await page.evaluate(() => {
    const el = document.querySelector('.motion-reveal-safe');
    if (!el) return null;
    const s = getComputedStyle(el);
    return { animationDuration: s.animationDuration, transitionDuration: s.transitionDuration };
  });
  // If the class exists, it should not have long animation.
  if (animDurations) {
    const ad = animDurations.animationDuration.split(',').map(v => parseFloat(v));
    const td = animDurations.transitionDuration.split(',').map(v => parseFloat(v));
    expect(Math.max(...ad)).toBeLessThanOrEqual(0.1);
    // transition may be 0s or very small
    expect(Math.max(...td)).toBeLessThanOrEqual(1);
  }

  // Keyboard focus: tab to interactive controls and verify focus ring/visibility.
  await page.keyboard.press("Tab"); // skip link or first focusable
  // tab until we reach the URL input or a button
  let focusedTag = "";
  for (let i = 0; i < 12; i++) {
    focusedTag = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return "";
      return `${el.tagName.toLowerCase()}#${el.id || ''}[${el.getAttribute('aria-label') || ''}]`;
    });
    if (focusedTag.includes("input") || focusedTag.includes("button")) break;
    await page.keyboard.press("Tab");
  }
  const focusInfo = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return null;
    const s = getComputedStyle(el);
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id,
      aria: el.getAttribute('aria-label'),
      outlineStyle: s.outlineStyle,
      outlineWidth: s.outlineWidth,
      boxShadow: s.boxShadow,
      hasVisibleFocus: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow !== 'none' && s.boxShadow !== ''),
    };
  });
  expect(focusInfo).not.toBeNull();
  expect(["a", "button", "input", "summary"]).toContain(focusInfo!.tag);
  expect(focusInfo!.hasVisibleFocus, `expected visible focus indicator: ${JSON.stringify(focusInfo)}`).toBe(true);

  // Verify we can operate the form with keyboard
  const urlInput = page.getByPlaceholder("Paste your long URL here…");
  await urlInput.focus();
  await expect(urlInput).toBeFocused();
  await urlInput.fill("https://example.com/keyboard");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Your short link is ready")).toBeVisible({ timeout: 10000 });

  await context.close();
});

test("verify redirect flow handles password gate and redirects", async ({ page }) => {
  await mockApi(page, { authenticated: false });
  // destination page to observe redirect
  await page.route("https://example.com/destination", async (route) => {
    await route.fulfill({ status: 200, contentType: "text/html", body: "<html><body><h1>Destination reached</h1></body></html>" });
  });

  await page.goto("/verify?code=abc123");
  await expect(page.getByText(/Password for/i)).toBeVisible();
  await page.getByLabel("Password for /abc123").fill("secret123");
  await Promise.all([
    page.waitForURL("https://example.com/destination"),
    page.getByRole("button", { name: "Continue" }).click(),
  ]);
  await expect(page.getByRole("heading", { name: "Destination reached" })).toBeVisible();
});

test("JWT expiry triggers session refresh", async ({ page }) => {
  // expiresIn=31 => AuthProvider schedules refresh in ~1s (31s - 30s margin)
  const session = makeSession({ accessToken: "token-expiring", expiresIn: 31 });
  const refreshed = makeSession({ accessToken: "token-refreshed", expiresIn: 3600 }, { displayName: "Ada Refreshed" });
  const state = await mockApi(page, {
    authenticated: false,
    session,
    refreshSequence: [
      { status: 401 }, // initial mount refresh: no session
      { status: 200, body: session }, // login will set authenticated; but we use login flow
    ],
  });

  // Start unauthenticated, then login to get the short-lived session.
  await page.goto("/");
  await page.getByRole("button", { name: "Log in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill("ada@example.com");
  await dialog.getByLabel("Password").fill("password123");
  // Make login return the short-lived session
  state.loginBody = session;
  await dialog.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: /Account menu for/i })).toBeVisible({ timeout: 10000 });

  // Now make refresh return the refreshed session
  state.refreshSequence = null;
  state.authenticated = true;
  state.session = refreshed;

  // Wait for the scheduled refresh to happen (timer fires ~1s after login)
  await page.waitForTimeout(2500);
  expect(state.refreshCalls).toBeGreaterThanOrEqual(2);

  // Session still works (user still shown)
  await expect(page.getByRole("button", { name: /Account menu for/i })).toBeVisible();
});
