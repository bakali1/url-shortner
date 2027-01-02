// Local Node/SQLite contract stub (not Spring Boot). The only authenticated
// identity is a test-only paid account. No credentials are persisted.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";

const db = new DatabaseSync(process.env.DB_PATH);
db.exec(`
  CREATE TABLE links (
    id INTEGER PRIMARY KEY, short_code TEXT NOT NULL UNIQUE, destination_url TEXT NOT NULL,
    created_at TEXT NOT NULL, expires_at TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE',
    custom_alias INTEGER NOT NULL, password_protected INTEGER NOT NULL, owned INTEGER NOT NULL
  );
  CREATE TABLE clicks (id INTEGER PRIMARY KEY, link_id INTEGER NOT NULL, created_at TEXT NOT NULL);
`);

const reserved = new Set(
  "api admin actuator auth billing contact health login logout metrics privacy qr register report static terms verify".split(" "),
);
const aliasPattern = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,30}[A-Za-z0-9])?$/;
let origin;

function dto(row) {
  return {
    id: row.id, shortCode: row.short_code, shortUrl: `${origin}/${row.short_code}`,
    destinationUrl: row.destination_url, createdAt: row.created_at,
    expiresAt: row.expires_at, customAlias: Boolean(row.custom_alias),
  };
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, origin);
  const paid = req.headers.authorization === "Bearer stub-paid";
  const json = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const fail = (status, detail) => json(status, { detail });
  if (pathname === "/api/v1/auth/refresh") return fail(401, "No session");
  if (pathname === "/api/v1/links" && req.method === "GET") {
    if (!paid) return fail(401, "Unauthorized");
    const items = db.prepare("SELECT * FROM links WHERE owned = 1 AND status != 'DELETED' ORDER BY id DESC").all()
      .map(row => ({ ...dto(row), status: row.status, updatedAt: row.created_at,
        effectiveStatus: row.status === "ACTIVE" && Date.parse(row.expires_at) <= Date.now() ? "EXPIRED" : row.status }));
    const count = status => items.filter(link => link.effectiveStatus === status).length;
    return json(200, {
      items, page: 0, size: 20, totalElements: items.length, totalPages: Math.ceil(items.length / 20),
      summary: {
        totalLinks: items.length, activeLinks: count("ACTIVE"), disabledLinks: count("DISABLED"),
        blockedLinks: count("BLOCKED"), expiredLinks: count("EXPIRED"), customAliases: items.filter(link => link.customAlias).length,
        createdLast30Days: items.length, maxLinks: -1,
      },
    });
  }
  if (pathname === "/api/v1/links" && req.method === "POST") {
    let body;
    try {
      let data = "";
      for await (const chunk of req) data += chunk;
      body = JSON.parse(data);
    } catch {
      return fail(400, "Bad JSON");
    }
    const { url, alias, password, expiresAt } = body ?? {};
    if (!URL.canParse(url) || !/^https?:\/\//i.test(url)) return fail(422, "Invalid URL");
    if (req.headers.authorization && !paid) return fail(401, "Unauthorized");
    if (!paid && (alias != null || password != null)) return fail(403, "Paid plan required");
    if (alias != null && (typeof alias !== "string" || !aliasPattern.test(alias) || reserved.has(alias.toLowerCase()))) {
      return fail(422, "Invalid alias");
    }
    const delta = Date.parse(expiresAt) - Date.now();
    if (expiresAt != null && !(delta > 0 && delta <= (paid ? 3650 : 30) * 86_400_000)) {
      return fail(422, "Invalid expiry");
    }
    const code = alias ?? randomBytes(6).toString("hex");
    if (db.prepare("SELECT id FROM links WHERE short_code = ?").get(code)) return fail(409, "Alias taken");
    const result = db.prepare(`INSERT INTO links
      (short_code, destination_url, created_at, expires_at, custom_alias, password_protected, owned)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(code, url, new Date().toISOString(), expiresAt ?? null,
      Number(alias != null), Number(password != null), Number(paid));
    const created = dto(db.prepare("SELECT * FROM links WHERE id = ?").get(result.lastInsertRowid));
    res.setHeader("location", created.shortUrl);
    return json(201, created);
  }

  if (["GET", "HEAD"].includes(req.method) && /^\/[A-Za-z0-9_-]+$/.test(pathname)) {
    const row = db.prepare("SELECT * FROM links WHERE short_code = ?").get(pathname.slice(1));
    if (!row) return fail(404, "Not found");
    if (row.status === "DELETED") return fail(410, "Deleted");
    if (row.status !== "ACTIVE") return fail(403, "Unavailable");
    if (Date.parse(row.expires_at) <= Date.now()) return fail(410, "Link has expired");
    if (row.password_protected) return fail(401, "Password required");
    if (req.method === "GET") {
      db.prepare("INSERT INTO clicks (link_id, created_at) VALUES (?, ?)").run(row.id, new Date().toISOString());
    }
    res.writeHead(302, {
      location: row.destination_url, "cache-control": "no-store",
      "referrer-policy": "no-referrer", "x-robots-tag": "noindex",
    });
    return res.end();
  }
  return fail(404, "Not found");
});

server.listen(0, "127.0.0.1", () => {
  const { port } = server.address();
  origin = `http://127.0.0.1:${port}`;
  console.log("STUB_READY " + JSON.stringify({ port }));
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
