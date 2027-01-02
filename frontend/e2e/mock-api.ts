import QRCode from "qrcode";
import type {
  AccountPlan, AuthSession, getUsage, LinkAnalytics, ShortenedLink,
  ShortenRequest, SignUpInput, UserProfile,
} from "../src/services/api";
import { API_ORIGIN as API, type Network } from "./fixtures";

export function makeSession(overrides: Partial<AuthSession> = {}, user: Partial<UserProfile> = {}): AuthSession {
  return {
    accessToken: "token-initial", tokenType: "Bearer", expiresIn: 3600,
    user: {
      id: 1, email: "ada@example.com", pendingEmail: null, displayName: "Ada Lovelace",
      role: "USER", planTier: "FREE", emailVerified: true, createdAt: "2026-01-01T00:00:00Z",
      ...user,
    },
    ...overrides,
  };
}

export function link(id: number, shortCode: string, fields: Partial<ShortenedLink> = {}): ShortenedLink {
  const now = new Date().toISOString();
  return {
    id, shortCode, shortUrl: `${API}/${shortCode}`, destinationUrl: `https://example.com/${id}`,
    createdAt: now, updatedAt: now, effectiveStatus: "ACTIVE", status: "ACTIVE",
    expiresAt: null, customAlias: false, ...fields,
  };
}

interface Call {
  method: string;
  path: string;
  search: string;
  authorization: string | undefined;
  status: number;
}

interface Options {
  authenticated?: boolean;
  session?: AuthSession;
  links?: ShortenedLink[];
  usage?: Awaited<ReturnType<typeof getUsage>>;
  allowedDestinations?: Record<string, string>;
  rangeTotals?: Record<number, number>;
}

export const destination = "https://example.com/destination";

export function mockApi(network: Network, opts: Options = {}) {
  const links = opts.links ?? [
    link(11, "abc123"),
    link(12, "myalias", { customAlias: true, expiresAt: new Date(Date.now() + 3 * 86_400_000).toISOString() }),
  ];
  const plan: AccountPlan = {
    plan: "FREE", active: true, startedAt: "2026-01-01T00:00:00Z", endsAt: null,
    entitlements: {
      maxLinks: 50, customAliases: false, passwordProtection: false,
      advancedAnalytics: false, adFreeRedirects: false,
    },
  };
  const state = {
    authenticated: opts.authenticated ?? false,
    session: opts.session ?? makeSession(),
    refreshSession: undefined as AuthSession | undefined,
    refreshCalls: 0,
    expiredTokens: new Set<string>(),
    authHeaders: [] as Call[],
    links, plan,
    usage: opts.usage ?? { used: links.length, limit: 50, unlimited: false, remaining: 50 - links.length },
  };

  network.allowedDestinations = new Map(Object.entries(opts.allowedDestinations ?? {}));
  network.api = async (route, url) => {
    const req = route.request();
    const method = req.method();
    const { pathname: path, search } = url;
    const authorization = req.headers().authorization;
    const call = { method, path, search, authorization, status: 0 };
    state.authHeaders.push(call);
    const respond = (status: number, body: unknown) => {
      call.status = status;
      return route.fulfill(status === 204 ? { status: 204, body: "" } : { status, json: body });
    };
    const noContent = () => respond(204, null);
    const item = path.match(/^\/api\/v1\/links\/(\d+)(\/.*)?$/);
    const protectedGet = method === "GET" && (item || [
      "/api/v1/links", "/api/v1/auth/me", "/api/v1/account/plan", "/api/v1/account/usage",
    ].includes(path));
    if (protectedGet || (item && method === "DELETE")) {
      const token = authorization?.match(/^Bearer (\S+)$/)?.[1];
      if (token && state.expiredTokens.has(token)) return respond(401, { detail: "Token expired" });
      if (!state.authenticated || token !== state.session.accessToken) {
        return respond(401, { detail: "Unauthorized" });
      }
    }

    if (method === "POST") {
      switch (path) {
        case "/api/v1/auth/refresh":
          state.refreshCalls++;
          if (!state.authenticated) return respond(401, { detail: "No session" });
          state.session = state.refreshSession ?? state.session;
          return respond(200, state.session);
        case "/api/v1/auth/register": {
          const { email, displayName } = req.postDataJSON() as SignUpInput;
          return respond(201, { ...state.session.user, email, displayName, emailVerified: false });
        }
        case "/api/v1/auth/login":
        case "/api/v1/auth/verify-email":
          state.authenticated = true;
          return respond(200, state.session);
        case "/api/v1/auth/logout":
          state.authenticated = false;
          return noContent();
        case "/api/v1/auth/verify-email/resend":
        case "/api/v1/auth/password-reset/confirm":
          return noContent();
        case "/api/v1/auth/password-reset/request":
        case "/api/v1/auth/password-reset/resend":
          return respond(202, {});
        case "/api/v1/links": {
          const body = req.postDataJSON() as ShortenRequest;
          if (state.links.some(row => row.shortCode === body.alias)) {
            return respond(409, { detail: "That alias is already taken." });
          }
          const created = link(99, body.alias || "newlink", {
            destinationUrl: body.url, expiresAt: body.expiresAt ?? null, customAlias: !!body.alias,
          });
          state.links.unshift(created);
          state.usage.used++;
          state.usage.remaining--;
          return respond(201, created);
        }
        case "/api/v1/links/abc123/verify":
          if (req.postDataJSON().password !== "secret123") return respond(401, { detail: "Incorrect password" });
          return respond(200, {
            accessToken: "link-access", redirectUrl: `${API}/abc123?access=link-access`, expiresIn: 300,
          });
      }
    }
    if (method === "GET") {
      switch (path) {
        case "/abc123":
          if (url.searchParams.get("access") !== "link-access") return respond(401, {});
          call.status = 302;
          return route.fulfill({ status: 302, headers: { location: destination }, body: "" });
        case "/api/v1/auth/me": return respond(200, state.session.user);
        case "/api/v1/account/plan": return respond(200, state.plan);
        case "/api/v1/account/usage": return respond(200, state.usage);
        case "/api/v1/links": {
          const page = Number(url.searchParams.get("page") ?? 0);
          const size = Number(url.searchParams.get("size") ?? 20);
          const total = state.links.length;
          return respond(200, {
            items: state.links.slice(page * size, (page + 1) * size), page, size,
            totalElements: total, totalPages: Math.ceil(total / size),
            summary: {
              totalLinks: total, activeLinks: total, disabledLinks: 0, blockedLinks: 0,
              expiredLinks: 0, customAliases: state.links.filter(row => row.customAlias).length,
              createdLast30Days: total, maxLinks: 50,
            },
          });
        }
      }
    }
    if (item) {
      const id = Number(item[1]);
      const row = state.links.find(entry => entry.id === id);
      if (!row) return respond(404, { detail: "Not found" });
      if (!item[2] && method === "DELETE") {
        state.links = state.links.filter(entry => entry.id !== id);
        state.usage.used--;
        state.usage.remaining++;
        return noContent();
      }
      if (method === "GET") {
        switch (item[2]) {
          case undefined: return respond(200, { ...row, passwordProtected: false });
          case "/qr":
            call.status = 200;
            return route.fulfill({ contentType: "image/png", body: await QRCode.toBuffer(row.shortUrl) });
          case "/analytics/advanced":
            return respond(403, { detail: "Advanced analytics requires the paid plan." });
          case "/analytics": {
            const rangeDays = Number(url.searchParams.get("days") ?? 30);
            const totalClicks = id === 11 ? opts.rangeTotals?.[rangeDays] ?? 42 : 5;
            const uniqueClicks = Math.min(30, totalClicks);
            const stats: LinkAnalytics = {
              linkId: id, rangeDays, totalClicks, uniqueClicks, uniqueWindowSeconds: 86400,
              series: [{ day: new Date().toISOString().slice(0, 10), clicks: totalClicks, uniqueClicks }],
            };
            return respond(200, stats);
          }
        }
      }
    }
    return respond(404, { detail: `Unmocked ${method} ${path}` });
  };
  return state;
}
