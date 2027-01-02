import { expect, type Page } from "@playwright/test";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { waitForAuthSettled, type Network } from "./fixtures";

export async function stopChild(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 8000);
  try {
    await exited;
  } finally {
    clearTimeout(timer);
  }
}

export function proxyBackend(network: Network, origin: string, frontend: string, destination: string, heading: string) {
  network.allowedOrigins.add(origin);
  network.allowedDestinations.set(destination, heading);
  network.api = async (route, url) => {
    const response = await route.fetch({
      url: origin + url.pathname + url.search,
      maxRedirects: 0,
    });
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "access-control-allow-origin": frontend,
        "access-control-allow-credentials": "true",
      },
    });
  };
}

export async function checkGuestContract(origin: string, destination: string) {
  const endpoint = origin + "/api/v1/links";
  expect((await fetch(endpoint, { redirect: "manual" })).status).toBe(401);
  for (const option of [{ alias: "guest-alias" }, { password: "secret123" }]) {
    const response = await fetch(endpoint, {
      method: "POST", redirect: "manual", headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: destination, ...option }),
    });
    expect(response.status, JSON.stringify(option)).toBe(403);
  }
}

export async function createGuestLink(page: Page, origin: string, destination: string) {
  await page.goto("/");
  await waitForAuthSettled(page, { authenticated: false });
  await page.getByPlaceholder("Paste your long URL here…").fill(destination);
  await page.getByRole("button", { name: "Shorten", exact: true }).click();
  await expect(page.getByText("Your short link is ready")).toBeVisible();
  const link = page.locator("#shorten").getByRole("link", { name: /127\.0\.0\.1:/ });
  await expect(link).toBeVisible();
  const url = new URL((await link.getAttribute("href"))!);
  expect(url.origin).toBe(origin);
  expect(url.pathname).toMatch(/^\/[A-Za-z0-9_-]+$/);
  return url.href;
}

export async function checkRedirect(shortUrl: string, destination: string, method: "HEAD" | "GET") {
  const response = await fetch(shortUrl, { method, redirect: "manual" });
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe(destination);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("x-robots-tag")).toBe("noindex");
}

export async function visit(page: Page, network: Network, shortUrl: string, destination: string, heading: string) {
  await page.goto(shortUrl);
  expect(network.redirects).toContainEqual({ from: shortUrl, to: destination, status: 302 });
  await expect(page).toHaveURL(destination);
  await expect(page.getByRole("heading", { name: heading })).toBeVisible();
}
