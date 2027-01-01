import { test, expect } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const API_HOST = "https://shortly.pixelatlas.online";
const BACKEND_PORT = 4010;
const BACKEND_BASE = `http://127.0.0.1:${BACKEND_PORT}`;

async function waitForHealth(proc: ChildProcess, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) throw new Error(`backend exited early: ${proc.exitCode}`);
    try {
      const res = await fetch(`${BACKEND_BASE}/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("backend did not become healthy");
}

test("real local backend + disposable DB: core create and redirect (no external connections)", async ({ page }) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shortly-e2e-db-"));
  const dbPath = path.join(tmpDir, "shortly.sqlite");
  const backend = spawn(process.execPath, ["e2e/real-backend.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(BACKEND_PORT), DB_PATH: dbPath, PUBLIC_BASE_URL: BACKEND_BASE },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let backendLogs = "";
  backend.stdout.on("data", (d) => (backendLogs += d.toString()));
  backend.stderr.on("data", (d) => (backendLogs += d.toString()));

  const external: string[] = [];
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (msg) => { if (msg.type() === 'error') pageErrors.push(msg.text()); });
  try {
    await waitForHealth(backend);

    await page.route("**/*", async (route) => {
      const url = route.request().url();
      const parsed = new URL(url);

      // Allow local frontend and local real backend only.
      const isLocal =
        parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "::1";
      if (isLocal) return route.continue();

      // Allow the redirect destination used by this test only.
      if (url.startsWith("https://example.com/real-backend-destination")) {
        return route.fulfill({ status: 200, contentType: "text/html", body: "<html><body><h1>Real destination</h1></body></html>" });
      }

      // Proxy baked API host to the real local backend.
      if (url.startsWith(API_HOST)) {
        const backendUrl = BACKEND_BASE + parsed.pathname + parsed.search;
        try {
          const reqHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(route.request().headers())) {
            if (["host", "content-length", "origin"].includes(k.toLowerCase())) continue;
            reqHeaders[k] = v;
          }
          const method = route.request().method();
          const body = method === "GET" || method === "HEAD" ? undefined : route.request().postDataBuffer() || undefined;
          const resp = await fetch(backendUrl, {
            method,
            headers: reqHeaders,
            body: body as any,
            redirect: "manual",
          });
          const respHeaders: Record<string, string> = {};
          resp.headers.forEach((v, k) => {
            const lk = k.toLowerCase();
            if (["content-encoding", "transfer-encoding", "content-length", "access-control-allow-origin", "access-control-allow-credentials"].includes(lk)) return;
            respHeaders[k] = v;
          });
          respHeaders["access-control-allow-origin"] = "http://localhost:4173";
          respHeaders["access-control-allow-credentials"] = "true";
          const buf = Buffer.from(await resp.arrayBuffer());
          return route.fulfill({ status: resp.status, headers: respHeaders, body: buf });
        } catch (err) {
          return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ detail: String(err), backendUrl }) });
        }
      }

      external.push(url);
      return route.abort();
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Long URLs\./ })).toBeVisible();

    // Core create
    await page.getByPlaceholder("Paste your long URL here…").fill("https://example.com/real-backend-destination");
    await page.getByRole("button", { name: "Shorten" }).click();
    await expect(page.getByText("Your short link is ready")).toBeVisible();

    const shortLink = page.locator('a[href*="/"]').filter({ hasText: /127\.0\.0\.1:4010\// }).first();
    await expect(shortLink).toBeVisible();
    const href = await shortLink.getAttribute("href");
    expect(href).toBeTruthy();
    expect(href).toContain(`http://127.0.0.1:${BACKEND_PORT}/`);

    // Core redirect (real backend 302 -> destination) - verified directly against real backend.
    const redirectResp = await fetch(href!, { redirect: "manual" });
    expect(redirectResp.status).toBe(302);
    expect(redirectResp.headers.get("location")).toBe("https://example.com/real-backend-destination");

    // No unexpected external connections from the browser session.
    const unexpected = external.filter((u) => !u.startsWith("https://example.com/real-backend-destination"));
    expect(unexpected, `unexpected external requests: ${unexpected.join(", ")}; pageErrors=${JSON.stringify(pageErrors)}`).toEqual([]);
  } catch (e) {
    console.log('BACKEND LOGS:\n' + backendLogs);
    console.log('EXTERNAL:', JSON.stringify(external));
    console.log('PAGE ERRORS:', JSON.stringify(pageErrors));
    throw e;
  } finally {
    backend.kill("SIGTERM");
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
});
