import { test as base, expect, type Page, type Route } from "@playwright/test";

export const API_ORIGIN = "https://shortly.pixelatlas.online";

interface Network {
  pageErrors: string[];
  unexpectedExternal: string[];
  redirects: { from: string; to: string; status: number }[];
  allowedOrigins: Set<string>;
  allowedDestinations: Map<string, string>;
  api?: (route: Route, url: URL) => Promise<void>;
}

export const test = base.extend<{ network: Network }>({
  network: [async ({ page, context, baseURL }, use) => {
    const state: Network = {
      redirects: [],
      pageErrors: [],
      unexpectedExternal: [],
      allowedOrigins: new Set(baseURL ? [new URL(baseURL).origin] : []),
      allowedDestinations: new Map(),
    };
    page.on("pageerror", error => state.pageErrors.push(String(error)));
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (state.allowedOrigins.has(url.origin)) return route.continue();
      if (url.origin === API_ORIGIN && state.api) return state.api(route, url);
      const heading = state.allowedDestinations.get(url.href);
      if (heading) return route.fulfill({ contentType: "text/html", body: `<h1>${heading}</h1>` });
      state.unexpectedExternal.push(url.href);
      await route.abort();
    });

    // Playwright only routes the first request of a redirect chain. Intercept
    // later hops in Chromium too, so a real 302 never reaches the Internet.
    const session = await context.newCDPSession(page);
    await session.send("Network.enable");
    session.on("Network.requestWillBeSent", ({ redirectResponse, request }) => {
      if (redirectResponse) {
        state.redirects.push({ from: redirectResponse.url, to: request.url, status: redirectResponse.status });
      }
    });
    session.on("Fetch.requestPaused", async ({ requestId, request, redirectedRequestId }) => {
      const url = new URL(request.url);
      if (!redirectedRequestId || state.allowedOrigins.has(url.origin)) {
        await session.send("Fetch.continueRequest", { requestId });
        return;
      }
      const heading = state.allowedDestinations.get(url.href);
      if (heading) {
        await session.send("Fetch.fulfillRequest", {
          requestId, responseCode: 200,
          responseHeaders: [{ name: "Content-Type", value: "text/html" }],
          body: Buffer.from(`<h1>${heading}</h1>`).toString("base64"),
        });
      } else {
        state.unexpectedExternal.push(url.href);
        await session.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
      }
    });
    await session.send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
    await use(state);
    expect.soft(state.pageErrors).toEqual([]);
    expect.soft(state.unexpectedExternal).toEqual([]);
  }, { auto: true }],
});

export async function waitForAuthSettled(page: Page, {
  authenticated, isMobile = (page.viewportSize()?.width ?? 1280) < 1024,
}: { authenticated: boolean; isMobile?: boolean }) {
  const path = new URL(page.url()).pathname;
  if (path === "/verify") {
    // The standalone password gate has no navbar.
    await expect(page.getByRole("heading", { name: "Password required" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
    return;
  }
  if (!isMobile) {
    await expect(page.getByRole("button", {
      name: authenticated ? /Account menu for /i : "Log in",
    })).toBeVisible();
  }
  if (path === "/") {
    await expect(page.getByRole("button", { name: "Shorten", exact: true })).toBeEnabled();
  } else if (path === "/dashboard" && authenticated) {
    await expect(page.getByRole("main").getByText(/^(Your links|No links yet)$/i).first()).toBeVisible();
  }
}

export type { Network };
