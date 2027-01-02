import { expect, type Page } from "@playwright/test";
import { test, waitForAuthSettled } from "./fixtures";
import { mockApi } from "./mock-api";

async function checkLayout(page: Page, surface: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const failures = await page.evaluate(() => {
    const root = document.documentElement;
    const issues = [];
    if (root.scrollWidth > root.clientWidth + 1) {
      issues.push({ selector: "html", scrollWidth: root.scrollWidth, clientWidth: root.clientWidth });
    }
    const cards = 'article, [role="dialog"], .workspace-card, .glass';
    for (const el of document.querySelectorAll(
      `a, button, input, select, textarea, summary, h1, h2, h3, ${cards}`,
    )) {
      if (el.closest('[aria-hidden="true"], .sr-only')) continue;
      const style = getComputedStyle(el);
      const { left, right, top, width, height } = el.getBoundingClientRect();
      if (!width || !height || style.pointerEvents === "none" ||
          !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;

      const clipped = el.matches(cards) && !["auto", "scroll"].includes(style.overflowX) &&
        el.scrollWidth > el.clientWidth + 1;
      if (left < -1 || right > window.innerWidth + 1 || clipped) {
        issues.push({
          selector: el.outerHTML.split(">")[0], text: el.textContent?.trim().slice(0, 55),
          left, right, top, width, height, viewport: window.innerWidth,
          scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflowX: style.overflowX,
        });
      }
    }
    return issues;
  });
  expect.soft(failures, `${surface} at ${page.viewportSize()?.width}px`).toEqual([]);
}

for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 640, height: 900 }, { width: 1440, height: 900 }]) {
  test(`no horizontal clipping at ${viewport.width}x${viewport.height}`, async ({ page, network }) => {
    await page.setViewportSize(viewport);
    const state = mockApi(network);
    await page.goto("/");
    await waitForAuthSettled(page, { authenticated: false });
    if (viewport.width < 1024) await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("dialog")).toHaveCSS("opacity", "1");
    await checkLayout(page, "login dialog");

    state.authenticated = true;
    await page.goto("/");
    await waitForAuthSettled(page, { authenticated: true });
    await expect(page.locator("#analytics").getByText(/\/abc123$/)).toBeVisible();
    await checkLayout(page, "home");
    for (let i = 0; i < 25; i++) await page.keyboard.press("Tab");
    await page.getByPlaceholder("Paste your long URL here…").click();
    expect(await page.evaluate(() => document.querySelector("#home")?.scrollLeft ?? -1)).toBe(0);
    expect(await page.evaluate(() => document.querySelector("h1")?.getBoundingClientRect().left ?? -1)).toBeGreaterThanOrEqual(0);
    await checkLayout(page, "home after keyboard scroll and focus");
    await page.getByText("Advanced options").click();
    await expect(page.locator('input[name="expiry"]')).toBeVisible();
    await checkLayout(page, "home with advanced options");

    await page.goto("/dashboard");
    await waitForAuthSettled(page, { authenticated: true });
    await expect(page.getByRole("button", { name: /Show analytics/ })).toBeVisible();
    await checkLayout(page, "dashboard");
    await page.getByRole("button", { name: /Show analytics/ }).click();
    await expect(page.locator("#analytics-section")).toHaveCSS("opacity", "1");
    await expect(page.locator('#chart-card svg[role="img"]')).toBeVisible();
    await checkLayout(page, "dashboard with analytics");
  });
}

async function checkFocus(page: Page, light: boolean) {
  const target = light ? ".workspace-card :is(a, button, input, select, summary)" : "a, button, input, summary";
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(selector => document.activeElement?.matches(selector), target)) break;
  }
  const focused = page.locator(":focus");
  expect(await focused.evaluate((el, selector) => el.matches(selector) && el.matches(":focus-visible"), target)).toBe(true);
  await expect(focused).toHaveCSS("outline-color", light ? "rgb(109, 40, 217)" : "rgb(192, 132, 252)");
  const outline = await focused.evaluate(el => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth), offset: parseFloat(style.outlineOffset) };
  });
  expect(outline.style).not.toBe("none");
  expect(outline.width).toBeGreaterThanOrEqual(2);
  if (light) expect(outline.offset).toBeGreaterThanOrEqual(2);
}

test("reduced motion, keyboard submit and focus rings on dark and light surfaces", async ({ page, network }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const state = mockApi(network);
  await page.goto("/");
  await waitForAuthSettled(page, { authenticated: false });
  expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
  const reveals = page.locator(".motion-reveal-safe:visible");
  expect(await reveals.count()).toBeGreaterThan(0);
  for (const el of await reveals.all()) {
    expect(await el.evaluate(node => Number(getComputedStyle(node).opacity))).toBeGreaterThanOrEqual(0.99);
    await expect(el).toHaveCSS("transform", "none");
  }
  expect(await page.locator(".animate-aurora").count()).toBeGreaterThan(0);
  for (const el of await page.locator(".animate-aurora, .animate-float-soft").all()) {
    await expect(el).toHaveCSS("animation-name", "none");
    expect(await el.evaluate(node => parseFloat(getComputedStyle(node).transitionDuration))).toBeLessThanOrEqual(0.01);
  }
  await checkFocus(page, false);
  const input = page.getByPlaceholder("Paste your long URL here…");
  await input.fill("https://example.com/keyboard");
  await expect(input).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Your short link is ready")).toBeVisible();

  state.authenticated = true;
  await page.goto("/dashboard");
  await waitForAuthSettled(page, { authenticated: true });
  await checkFocus(page, true);
});
