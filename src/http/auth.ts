import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ADMIN, ADMIN_NAME, sameName, type Account, type UserStore } from "../users.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** Who is logged in; set for every /api route except the login and the public links. */
    account: Account | null;
  }
}

export const SESSION_COOKIE = "sid";
export const SESSION_MAX_AGE_S = 7 * 24 * 3600;
export const MAX_FAILED_LOGINS = 5;
export const FAILED_LOGIN_WINDOW_MS = 15 * 60 * 1000;

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

interface Session {
  userId: string;
  expires: number;
}
interface Attempt {
  name: string;
  at: number;
}

/** Login of `admin` and the stored users, in-memory sessions and login throttling (specs/admin-auth). */
export class Auth {
  private readonly sessions = new Map<string, Session>();
  /** Failed and still running logins per client address. */
  private readonly attempts = new Map<string, Attempt[]>();
  private readonly passwordDigest: Buffer | null;

  constructor(
    adminPassword: string | undefined,
    private readonly users?: UserStore,
  ) {
    this.passwordDigest = adminPassword ? digest(adminPassword) : null;
  }

  get enabled(): boolean {
    return this.passwordDigest !== null;
  }

  /** The account when the password is right. */
  async authenticate(name: string, password: string): Promise<Account | undefined> {
    if (!this.passwordDigest) return undefined;
    if (sameName(name, ADMIN_NAME))
      return timingSafeEqual(digest(password), this.passwordDigest) ? ADMIN : undefined;
    return this.users?.authenticate(name, password);
  }

  private recentAttempts(ip: string, now: number): Attempt[] {
    const recent = (this.attempts.get(ip) ?? []).filter((a) => now - a.at < FAILED_LOGIN_WINDOW_MS);
    if (recent.length > 0) this.attempts.set(ip, recent);
    else this.attempts.delete(ip);
    return recent;
  }

  isThrottled(ip: string, now = Date.now()): boolean {
    return this.recentAttempts(ip, now).length >= MAX_FAILED_LOGINS;
  }

  /** Counts as a failure until `clearAttempts`, so that parallel attempts are limited too. */
  recordAttempt(ip: string, name: string, now = Date.now()): void {
    this.attempts.set(ip, [...this.recentAttempts(ip, now), { name, at: now }]);
  }

  /** After a successful login. Failures of other users stay: they may be guesses. */
  clearAttempts(ip: string, name: string): void {
    const others = (this.attempts.get(ip) ?? []).filter((a) => !sameName(a.name, name));
    if (others.length > 0) this.attempts.set(ip, others);
    else this.attempts.delete(ip);
  }

  createSession(userId: string, now = Date.now()): string {
    const id = randomBytes(32).toString("base64url");
    this.sessions.set(id, { userId, expires: now + SESSION_MAX_AGE_S * 1000 });
    return id;
  }

  /** Looked up on every request, so a changed role or a deleted user takes effect at once. */
  accountOf(id: string | undefined, now = Date.now()): Account | undefined {
    const session = id ? this.sessions.get(id) : undefined;
    if (!session) return undefined;
    if (session.expires <= now) {
      this.sessions.delete(id!);
      return undefined;
    }
    return session.userId === ADMIN.id ? ADMIN : this.users?.get(session.userId);
  }

  endSession(id: string | undefined): void {
    if (id) this.sessions.delete(id);
  }

  endSessionsOf(userId: string, except?: string): void {
    for (const [id, s] of this.sessions) if (s.userId === userId && id !== except) this.sessions.delete(id);
  }
}

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** True when the request's Origin (or Referer) names the host it was sent to. */
export function sameOrigin(request: FastifyRequest): boolean {
  const header = request.headers.origin ?? request.headers.referer;
  if (!header || header === "null") return false;
  try {
    return new URL(header).host === request.host;
  } catch {
    return false;
  }
}

const isRead = (method: string) => method === "GET" || method === "HEAD";
const isUnder = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** Routes for public links. They need no session and check the token of the link themselves. */
export const PUBLIC_PREFIX = "/api/public";
/** Only for users with write access, even to read. */
const WRITERS_ONLY = ["/api/users", "/api/shares", "/api/installations/:id/backups"];

/** Readers may read everything but the users, the public links and the backups, and log out. */
function mayRequest(account: Account, method: string, route: string): boolean {
  if (account.role === "write") return true;
  if (route === "/api/logout") return true;
  return isRead(method) && !WRITERS_ONLY.some((prefix) => isUnder(route, prefix));
}

const NO_PASSWORD_HTML = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Solarlog Hub</title>
<style>body{font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;line-height:1.5;color:#1f2937}code{background:#f3f4f6;padding:.1rem .3rem;border-radius:.25rem}</style></head>
<body><h1>Admin-Passwort fehlt</h1><p>Die Oberfläche ist gesperrt, weil die Umgebungsvariable <code>ADMIN_PASSWORD</code> nicht gesetzt ist.</p>
<p>Setze <code>ADMIN_PASSWORD</code> (z.&nbsp;B. in der <code>.env</code>-Datei) und starte den Container neu. Die Importe laufen in der Zwischenzeit weiter.</p></body></html>`;

/** Registers the auth hooks and /api/login, /api/logout, /api/session. */
export function registerAuth(app: FastifyInstance, auth: Auth, timezone = "Europe/Berlin"): void {
  app.decorateRequest("account", null);
  app.addHook("onRequest", async (request, reply) => {
    // The matched route counts, not the raw path: the router also accepts "/%61pi/…".
    const path = request.routeOptions.url ?? request.url.split("?")[0]!;
    if (path === "/health") return;
    const isApi = isUnder(path, "/api");

    if (!auth.enabled) {
      if (isApi) return reply.code(503).send({ error: "ADMIN_PASSWORD ist nicht gesetzt" });
      return reply.code(503).type("text/html; charset=utf-8").send(NO_PASSWORD_HTML);
    }
    if (!isApi) return; // static UI files load without a session

    if (STATE_CHANGING.has(request.method) && !sameOrigin(request)) {
      return reply.code(403).send({ error: "Anfrage von fremder Herkunft abgelehnt" });
    }
    if (path === "/api/login" && request.method === "POST") return;
    if (isUnder(path, PUBLIC_PREFIX) && isRead(request.method)) return;
    const account = auth.accountOf(request.cookies[SESSION_COOKIE]);
    if (!account) return reply.code(401).send({ error: "Nicht angemeldet" });
    if (!mayRequest(account, request.method, path))
      return reply.code(403).send({ error: "Dafür brauchst du Schreibrechte" });
    request.account = account;
  });

  app.post(
    "/api/login",
    async (
      request: FastifyRequest<{ Body: { username?: unknown; password?: unknown } }>,
      reply: FastifyReply,
    ) => {
      const ip = request.ip;
      if (auth.isThrottled(ip)) {
        return reply.code(429).send({ error: "Zu viele Fehlversuche. Bitte später erneut versuchen." });
      }
      const { username = ADMIN_NAME, password } = request.body ?? {}; // scripts may send only the password
      const name = typeof username === "string" ? username : "";
      auth.recordAttempt(ip, name);
      const account = await auth.authenticate(name, typeof password === "string" ? password : "");
      if (!account) {
        request.log.warn({ ip }, "Failed login");
        return reply.code(401).send({ error: "Benutzername oder Passwort falsch" });
      }
      auth.clearAttempts(ip, name);
      reply.setCookie(SESSION_COOKIE, auth.createSession(account.id), {
        httpOnly: true,
        sameSite: "strict",
        path: "/",
        maxAge: SESSION_MAX_AGE_S,
        secure: request.protocol === "https",
      });
      return reply.code(204).send();
    },
  );

  app.post("/api/logout", async (request, reply) => {
    auth.endSession(request.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return reply.code(204).send();
  });

  app.get("/api/session", async (request) => ({
    authenticated: true,
    timezone,
    user: { name: request.account!.name, role: request.account!.role },
  }));
}
