import { expect } from "@playwright/test";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { test } from "./fixtures";
import { checkGuestContract, checkRedirect, createGuestLink, proxyBackend, stopChild, visit } from "./local-backend";

const here = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(here, "../../backend");

async function freePort() {
  const server = net.createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  await once(server, "close");
  if (!address || typeof address === "string") throw new Error("No local TCP port available");
  return address.port;
}

async function springClasspath(tmp: string) {
  const file = path.join(tmp, "classpath.txt");
  if (!fs.existsSync(file)) {
    await promisify(execFile)("./mvnw", [
      "-B", "-q", "test-compile", "dependency:build-classpath",
      `-Dmdep.outputFile=${file}`, "-DincludeScope=test",
    ], { cwd: backend, timeout: 240_000 });
  }
  return [
    path.join(backend, "target/test-classes"),
    path.join(backend, "target/classes"),
    fs.readFileSync(file, "utf8").trim(),
  ].join(path.delimiter);
}

test("@spring real local Spring Boot with H2 creates and redirects a guest link", async ({ page, network, baseURL }, testInfo) => {
  test.skip(!process.env.RUN_SPRING_E2E, "Run npm run test:e2e:spring with Java 21");
  test.setTimeout(420_000);
  const frontend = new URL(baseURL!).origin;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shortly-spring-"));
  let child: ChildProcess | undefined;
  let logs = "";
  try {
    const classpath = await springClasspath(tmp);
    const port = await freePort();
    const origin = `http://127.0.0.1:${port}`;
    // Test resources select H2/create-drop and disable Flyway, ads and geo updates.
    // An empty cwd and minimal environment exclude .env and Resend/PayPal credentials.
    const java = spawn("java", [
      "-cp", classpath, "com.url.shortly.ShortlyApplication",
      "--spring.profiles.active=test", "--server.address=127.0.0.1", `--server.port=${port}`,
      `--app.base-url=${origin}`, `--app.security.cors.allowed-origins=${frontend}`,
      `--app.analytics.geo-db-dir=${path.join(tmp, "geo")}`,
    ], { cwd: tmp, env: { PATH: process.env.PATH, JAVA_HOME: process.env.JAVA_HOME }, stdio: ["ignore", "pipe", "pipe"] });
    child = java;
    let spawnError: Error | undefined;
    java.on("error", error => { spawnError = error; });
    java.stdout.on("data", data => { logs += data; });
    java.stderr.on("data", data => { logs += data; });
    await expect.poll(async () => {
      if (spawnError) throw spawnError;
      if (java.exitCode !== null || java.signalCode) {
        throw new Error(`Spring exited early (${java.exitCode ?? java.signalCode})\n${logs.slice(-4000)}`);
      }
      const health = await fetch(origin + "/actuator/health", {
        redirect: "manual", signal: AbortSignal.timeout(3000),
      }).catch(() => undefined);
      return health?.status;
    }, { timeout: 120_000, message: "Waiting for the local Spring Boot health endpoint" }).toBe(200);

    const destination = "https://example.com/spring-e2e-destination";
    const heading = "Spring destination reached";
    proxyBackend(network, origin, frontend, destination, heading);
    await checkGuestContract(origin, destination);
    const shortUrl = await createGuestLink(page, origin, destination);
    await checkRedirect(shortUrl, destination, "GET");
    await visit(page, network, shortUrl, destination, heading);
  } catch (error) {
    await testInfo.attach("spring.log", { body: logs, contentType: "text/plain" });
    throw error;
  } finally {
    if (child) await stopChild(child);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
