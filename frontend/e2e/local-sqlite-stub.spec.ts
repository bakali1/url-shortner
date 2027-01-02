import { expect } from "@playwright/test";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { test } from "./fixtures";
import { checkGuestContract, checkRedirect, createGuestLink, proxyBackend, stopChild, visit } from "./local-backend";

const stub = fileURLToPath(new URL("./local-sqlite-stub.mjs", import.meta.url));
const destination = "https://example.com/local-stub-destination";

async function checkStubValidation(origin: string, db: DatabaseSync) {
  const create = (options: Record<string, string>, paid = false) => fetch(origin + "/api/v1/links", {
    method: "POST", redirect: "manual",
    headers: { "content-type": "application/json", ...(paid && { authorization: "Bearer stub-paid" }) },
    body: JSON.stringify({ url: destination, ...options }),
  });
  for (const days of [-1, 31]) {
    const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();
    expect((await create({ expiresAt })).status).toBe(422);
  }
  for (const alias of ["trailing-", "_leading", "a".repeat(33), "AdMiN"]) {
    expect((await create({ alias }, true)).status).toBe(422);
  }
  expect((await create({ alias: "protected", password: "secret123" }, true)).status).toBe(201);
  for (const [status, expiresAt, expected] of [
    ["ACTIVE", null, 401], ["ACTIVE", "2000-01-01", 410], ["BLOCKED", "2000-01-01", 403],
    ["DISABLED", null, 403], ["DELETED", null, 410],
  ] as const) {
    db.prepare("UPDATE links SET status = ?, expires_at = ? WHERE short_code = 'protected'").run(status, expiresAt);
    for (const method of ["HEAD", "GET"]) {
      const response = await fetch(origin + "/protected", { method, redirect: "manual" });
      expect(response.status).toBe(expected);
      expect(response.headers.has("location")).toBe(false);
    }
  }
  expect(db.prepare("SELECT count(*) AS n FROM clicks").get()?.n).toBe(0);
}

test("local Node/SQLite contract stub (not Spring Boot) counts only the browser GET", async ({ page, network, baseURL }) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shortly-sqlite-"));
  const dbPath = path.join(tmp, "stub.sqlite");
  const child = spawn(process.execPath, [stub], {
    env: { DB_PATH: dbPath }, stdio: ["ignore", "pipe", "pipe"],
  });
  let db: DatabaseSync | undefined;
  try {
    let stderr = "";
    child.stderr.on("data", data => { stderr += data; });
    const port = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Stub readiness timeout: ${stderr}`)), 10000);
      child.once("error", reject);
      child.once("exit", code => {
        clearTimeout(timer);
        reject(new Error(`Stub exited (${code}): ${stderr}`));
      });
      createInterface({ input: child.stdout }).on("line", line => {
        if (!line.startsWith("STUB_READY ")) return;
        clearTimeout(timer);
        resolve(JSON.parse(line.slice("STUB_READY ".length)).port);
      });
    });
    const origin = `http://127.0.0.1:${port}`;
    const heading = "Destination reached";
    proxyBackend(network, origin, new URL(baseURL!).origin, destination, heading);
    await checkGuestContract(origin, destination);
    db = new DatabaseSync(dbPath);
    await checkStubValidation(origin, db);

    const shortUrl = await createGuestLink(page, origin, destination);
    const code = new URL(shortUrl).pathname.slice(1);
    const count = db.prepare(`SELECT count(*) AS n FROM clicks JOIN links ON clicks.link_id = links.id
      WHERE links.short_code = ?`);
    expect(count.get(code)?.n).toBe(0);
    // Probe directly with HEAD so the browser makes the only counted visit.
    await checkRedirect(shortUrl, destination, "HEAD");
    expect(count.get(code)?.n).toBe(0);
    await visit(page, network, shortUrl, destination, heading);
    expect(count.get(code)?.n).toBe(1);
  } finally {
    db?.close();
    await stopChild(child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
