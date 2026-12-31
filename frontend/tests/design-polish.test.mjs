import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { resolveMetadataBase } from "../src/lib/metadata.ts";
import { formatTimeLeft, resolveQuotaState } from "../src/lib/quota.ts";

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(frontendDir, rel), "utf8");

test("metadata config sets dynamic metadataBase, summary_large_image, and homepage-only canonical", () => {
  const layout = read("src/app/layout.tsx");
  const meta = read("src/lib/metadata.ts");
  const home = read("src/app/page.tsx");
  const shortCode = read("src/app/[shortCode]/route.ts");

  assert.match(meta, /NEXT_PUBLIC_SHORT_DOMAIN/);
  assert.match(meta, /https:\/\/shortly\.app/);
  assert.match(meta, /card:\s*"summary_large_image"/);
  assert.match(meta, /\/images\/shortly-og\.png/);
  assert.match(meta, /width:\s*1200/);
  assert.match(meta, /height:\s*630/);
  assert.match(layout, /import "\.\/accessibility\.css"/);
  assert.doesNotMatch(layout, /canonical:/);

  assert.match(home, /canonical:\s*"\/"/);
  assert.match(home, /\.\.\.BASE_OPEN_GRAPH/);
  assert.match(home, /url:\s*"\/"/);
  assert.match(shortCode, /"X-Robots-Tag":\s*"noindex"/);
});

test("shortly-og.png is a valid 1200x630 PNG image", () => {
  const og = fs.readFileSync(path.join(frontendDir, "public/images/shortly-og.png"));
  assert.deepEqual([...og.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const chunkType = og.subarray(12, 16).toString("ascii");
  assert.equal(chunkType, "IHDR");
  assert.equal(og.readUInt32BE(16), 1200);
  assert.equal(og.readUInt32BE(20), 630);
});

test("favicon.ico contains valid 16, 32, and 48px PNG icon entries", () => {
  const ico = fs.readFileSync(path.join(frontendDir, "src/app/favicon.ico"));
  assert.equal(ico.readUInt16LE(0), 0); // reserved
  assert.equal(ico.readUInt16LE(2), 1); // icon type
  const count = ico.readUInt16LE(4);
  assert.equal(count, 3);

  const sizes = [];
  for (let i = 0; i < count; i++) {
    const base = 6 + i * 16;
    const width = ico.readUInt8(base) || 256;
    const height = ico.readUInt8(base + 1) || 256;
    const length = ico.readUInt32LE(base + 8);
    const offset = ico.readUInt32LE(base + 12);
    assert.equal(width, height);
    assert.ok(length > 0 && offset + length <= ico.length);
    const payload = ico.subarray(offset, offset + 8);
    assert.deepEqual([...payload], [137, 80, 78, 71, 13, 10, 26, 10]);
    sizes.push(width);
  }
  assert.deepEqual(sizes.sort((a, b) => a - b), [16, 32, 48]);
});

test("full-screen shells use svh while dialog keeps dynamic viewport cap", () => {
  assert.match(read("src/components/Hero.tsx"), /min-h-svh grid|grid min-h-svh/);
  assert.match(read("src/components/PublicCard.tsx"), /min-h-svh/);
  assert.doesNotMatch(read("src/components/PublicCard.tsx"), /min-h-dvh/);
  assert.match(read("src/app/admin/layout.tsx"), /min-h-svh/);
  assert.doesNotMatch(read("src/app/admin/layout.tsx"), /min-h-dvh/);
  assert.match(
    read("src/app/[shortCode]/route.ts"),
    /min-height:\s*100vh;\s*min-height:\s*100svh/,
  );
  assert.match(read("src/components/ui/dialog.tsx"), /100dvh/);
});

test("animations avoid height, width, and margin transitions", () => {
  for (const file of [
    "src/components/Navbar.tsx",
    "src/components/Dashboard.tsx",
    "src/components/Features.tsx",
    "src/components/RecentLinks.tsx",
  ]) {
    const src = read(file);
    assert.doesNotMatch(src, /height:\s*0\b/, `${file} must not animate height: 0`);
    assert.doesNotMatch(src, /height:\s*"auto"/, `${file} must not animate height: "auto"`);
    assert.doesNotMatch(src, /transition-\[width\]/, `${file} must not transition width`);
    assert.doesNotMatch(src, /marginTop:\s*0\b/, `${file} must not animate exit marginTop`);
  }
  assert.doesNotMatch(read("src/components/QrCodeDialog.tsx"), /<motion\.div/);
});

test("focus ring tokens, forced-colors, and overflow safeguards are configured", () => {
  const a11y = read("src/app/accessibility.css");
  assert.match(a11y, /--focus-ring:\s*#c084fc/);
  assert.match(a11y, /--focus-ring:\s*#6d28d9/);
  assert.match(a11y, /forced-colors:\s*active/);
  assert.match(a11y, /overflow-x:\s*clip/);
  assert.match(a11y, /slashed-zero tabular-nums/);
  assert.match(a11y, /scrollbar-gutter:\s*stable/);

  for (const file of [
    "src/components/ui/dialog.tsx",
    "src/components/ui/tabs.tsx",
    "src/components/ui/input.tsx",
    "src/components/ui/verification-code-input.tsx",
  ]) {
    assert.doesNotMatch(read(file), /focus(?:-visible)?:outline-none/, file);
  }
  assert.match(read("src/components/AdminTable.tsx"), /md:hidden/);
  assert.match(read("src/components/Workspace.tsx"), /whitespace-nowrap/);
  assert.match(read("src/components/Workspace.tsx"), /workspace-card/);
});

test("quota state helper returns accurate urgency states and messaging", () => {
  assert.deepEqual(
    resolveQuotaState({ used: 5, limit: 5, unlimited: false, remaining: 0 }),
    {
      used: 5,
      limit: 5,
      unlimited: false,
      remaining: 0,
      ratio: 1,
      status: "exhausted",
      message: "Link limit reached. Upgrade to create more links.",
    },
  );
  assert.equal(
    resolveQuotaState({ used: 4, limit: 5, unlimited: false, remaining: 1 }).message,
    "1 link remaining.",
  );
  const unlimited = resolveQuotaState({ used: 42, limit: -1, unlimited: true, remaining: -1 });
  assert.equal(unlimited.status, "unlimited");
  assert.equal(unlimited.message, "Unlimited links");
  assert.equal(unlimited.unlimited, true);
  assert.equal(
    resolveQuotaState({ used: 2, limit: 10, unlimited: false, remaining: 8 }).ratio,
    0.2,
  );
});

test("formatTimeLeft produces explicit urgency copy", () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  assert.equal(formatTimeLeft(null, now).label, "Never expires");
  assert.equal(formatTimeLeft(new Date(now - 1000).toISOString(), now).label, "Expired");
  assert.equal(formatTimeLeft(new Date(now + 3 * 3_600_000).toISOString(), now).label, "Expires in 3h");
  assert.equal(formatTimeLeft(new Date(now + 3 * 3_600_000).toISOString(), now).urgent, true);
  assert.equal(formatTimeLeft(new Date(now + 20 * 60_000).toISOString(), now).label, "Expires in 20m");
  assert.equal(formatTimeLeft(new Date(now + 5 * 86_400_000).toISOString(), now).label, "5d left");
});

test("resolveMetadataBase normalizes scheme-less origins and rejects non-http(s) schemes", () => {
  assert.equal(resolveMetadataBase(undefined).href, "https://shortly.app/");
  assert.equal(resolveMetadataBase("   ").href, "https://shortly.app/");
  assert.equal(resolveMetadataBase("localhost:3000").href, "http://localhost:3000/");
  assert.equal(resolveMetadataBase("127.0.0.1:8080").href, "http://127.0.0.1:8080/");
  assert.equal(resolveMetadataBase("[::1]:3000").href, "http://[::1]:3000/");
  assert.equal(resolveMetadataBase("short.ly:8443").href, "https://short.ly:8443/");
  assert.equal(resolveMetadataBase("short.ly/some/path").href, "https://short.ly/");
  assert.equal(resolveMetadataBase("https://links.example.com/sub").href, "https://links.example.com/");
  assert.equal(resolveMetadataBase("http://dev.local:3000").href, "http://dev.local:3000/");
  assert.equal(resolveMetadataBase("javascript:alert(1)").href, "https://shortly.app/");
  assert.equal(resolveMetadataBase("javascript:123").href, "https://shortly.app/");
  assert.equal(resolveMetadataBase("ftp://example.com").href, "https://shortly.app/");
  assert.equal(resolveMetadataBase("data:text/html,hi").href, "https://shortly.app/");
  assert.equal(resolveMetadataBase("foo:bar").href, "https://shortly.app/");
  assert.equal(resolveMetadataBase("//example.com").href, "https://shortly.app/");
});

test("deleting a link from exhausted quota transitions to 1 remaining and MyLinks reloads usage", () => {
  const before = resolveQuotaState({ used: 5, limit: 5, unlimited: false, remaining: 0 });
  assert.equal(before.status, "exhausted");
  assert.equal(before.message, "Link limit reached. Upgrade to create more links.");

  const after = resolveQuotaState({ used: 4, limit: 5, unlimited: false, remaining: 1 });
  assert.equal(after.status, "last");
  assert.equal(after.message, "1 link remaining.");
  assert.equal(after.ratio, 0.8);

  const dashboard = read("src/components/Dashboard.tsx");
  assert.match(
    dashboard,
    /view === "links" && \(\s*<MyLinks[\s\S]*?onChange=\{\(\) => \{[\s\S]*?setNotice\(""\);[\s\S]*?usageResource\.reload\(\);/,
  );
  // Prose labels must stay in Inter rather than forcing .code-numeric.
  assert.match(dashboard, /!quota\.unlimited && "code-numeric"/);
  // Selected-link strip values wrap cleanly at smaller display sizes.
  assert.match(dashboard, /text-base font-bold leading-tight tracking-tight text-workspace-ink sm:text-lg/);
});

test("reduced-motion hook is hydration-safe and CSS guarantees first-paint visibility", () => {
  const hook = read("src/lib/useHydratedReducedMotion.ts");
  assert.match(hook, /useSyncExternalStore/);
  assert.match(hook, /getServerSnapshot[\s\S]*return false;/);

  const a11y = read("src/app/accessibility.css");
  assert.match(a11y, /prefers-reduced-motion:\s*reduce[\s\S]*\.motion-reveal-safe\s*\{[\s\S]*opacity:\s*1\s*!important;[\s\S]*transform:\s*none\s*!important;/);

  for (const file of [
    "src/components/Hero.tsx",
    "src/components/Features.tsx",
    "src/components/UrlShortener.tsx",
    "src/components/Dashboard.tsx",
    "src/components/Navbar.tsx",
    "src/components/RecentLinks.tsx",
  ]) {
    const src = read(file);
    assert.doesNotMatch(src, /\buseReducedMotion\b/, `${file} should use useHydratedReducedMotion`);
    assert.match(src, /useHydratedReducedMotion/, `${file} should import useHydratedReducedMotion`);
  }
  assert.match(read("src/components/Hero.tsx"), /motion-reveal-safe/);
  assert.match(read("src/components/Features.tsx"), /motion-reveal-safe/);
  assert.match(read("src/components/UrlShortener.tsx"), /motion-reveal-safe/);
});

test("light-surface focus rings override Tailwind utilities and v4 transitions match individual properties", () => {
  const a11y = read("src/app/accessibility.css");
  assert.match(a11y, /\[role="dialog"\]\.from-workspace-start\.to-workspace-end/);
  assert.match(
    a11y,
    /:is\(\.workspace-card,\s*\[role="dialog"\]\.from-workspace-start\.to-workspace-end\)\s*:focus-visible/,
  );

  assert.match(read("src/components/ui/dialog.tsx"), /transition-\[opacity,scale\]/);
  assert.match(read("src/components/Features.tsx"), /transition-\[translate,border-color\]/);
  assert.match(read("src/components/Navbar.tsx"), /transition-\[rotate,color\]/);
});
