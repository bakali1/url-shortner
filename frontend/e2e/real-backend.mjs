import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const port = Number(process.env.PORT || 4010);
const dbPath = process.env.DB_PATH || path.join(process.cwd(), '.tmp-real-backend.sqlite');
try { fs.unlinkSync(dbPath); } catch {}
const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    short_code TEXT NOT NULL UNIQUE,
    short_url TEXT NOT NULL,
    destination_url TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    custom_alias INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    link_id INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
`);

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization',
  });
  res.end(data);
}

function notFound(res) { json(res, 404, { detail: 'Not found' }); }

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function makeCode(len = 6) {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

const base = process.env.PUBLIC_BASE_URL || `http://localhost:${port}`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', base);
  const method = req.method || 'GET';
  const p = url.pathname;

  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'access-control-allow-headers': 'content-type,authorization',
    });
    return res.end();
  }

  if (p === '/health') return json(res, 200, { ok: true });

  if (p === '/api/v1/auth/refresh' && method === 'POST') {
    return json(res, 401, { detail: 'No session' });
  }

  if (p === '/api/v1/links' && method === 'POST') {
    let body;
    try { body = await readBody(req); } catch { return json(res, 400, { detail: 'Bad JSON' }); }
    const dest = String(body.url || '').trim();
    if (!/^https?:\/\//i.test(dest)) return json(res, 422, { detail: 'Invalid URL' });
    const alias = String(body.alias || '').trim();
    if (alias && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(alias)) {
      return json(res, 422, { detail: 'Invalid alias' });
    }
    const code = alias || makeCode();
    const existing = db.prepare('SELECT id FROM links WHERE short_code = ?').get(code);
    if (existing) return json(res, 409, { detail: 'That alias is already taken.' });
    const now = new Date().toISOString();
    const shortUrl = `${base}/${code}`;
    const info = db.prepare(
      `INSERT INTO links (short_code, short_url, destination_url, created_at, expires_at, status, custom_alias)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)`
    ).run(code, shortUrl, dest, now, body.expiresAt || null, alias ? 1 : 0);
    const row = db.prepare('SELECT * FROM links WHERE id = ?').get(info.lastInsertRowid);
    return json(res, 201, {
      id: row.id,
      shortCode: row.short_code,
      shortUrl: row.short_url,
      destinationUrl: row.destination_url,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      effectiveStatus: row.status,
      status: row.status,
      customAlias: !!row.custom_alias,
      updatedAt: row.created_at,
    });
  }

  if (p === '/api/v1/links' && method === 'GET') {
    const rows = db.prepare('SELECT * FROM links ORDER BY id DESC LIMIT 20').all();
    const items = rows.map((row) => ({
      id: row.id,
      shortCode: row.short_code,
      shortUrl: row.short_url,
      destinationUrl: row.destination_url,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      effectiveStatus: row.status,
      status: row.status,
      customAlias: !!row.custom_alias,
      updatedAt: row.created_at,
    }));
    return json(res, 200, {
      items,
      page: 0,
      size: 20,
      totalElements: items.length,
      totalPages: 1,
      summary: { totalLinks: items.length, activeLinks: items.length, disabledLinks: 0, blockedLinks: 0, expiredLinks: 0, customAliases: items.filter(i=>i.customAlias).length, createdLast30Days: items.length, maxLinks: 50 },
    });
  }

  // redirect
  if (method === 'GET' && /^\/[A-Za-z0-9_-]+$/.test(p)) {
    const code = p.slice(1);
    const row = db.prepare('SELECT * FROM links WHERE short_code = ?').get(code);
    if (!row) return notFound(res);
    db.prepare('INSERT INTO clicks (link_id, created_at) VALUES (?, ?)').run(row.id, new Date().toISOString());
    res.writeHead(302, { location: row.destination_url });
    return res.end();
  }

  return notFound(res);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`real-backend listening on http://127.0.0.1:${port} db=${dbPath}`);
});
