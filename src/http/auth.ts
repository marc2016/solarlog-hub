import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

export const SESSION_COOKIE = "sid";
export const SESSION_MAX_AGE_S = 7 * 24 * 3600;
export const MAX_FAILED_LOGINS = 5;
export const FAILED_LOGIN_WINDOW_MS = 15 * 60 * 1000;

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** Single admin password, in-memory sessions and login throttling (specs/admin-auth). */
export class Auth {
  private readonly sessions = new Map<string, number>();
  private readonly failures = new Map<string, { count: number; since: number }>();
  private readonly passwordDigest: Buffer | null;

  constructor(adminPassword: string | undefined) {
    this.passwordDigest = adminPassword ? digest(adminPassword) : null;
  }

  get enabled(): boolean {
    return this.passwordDigest !== null;
  }

  checkPassword(candidate: string): boolean {
    if (!this.passwordDigest) return false;
    return timingSafeEqual(digest(candidate), this.passwordDigest);
  }

  isThrottled(ip: string, now = Date.now()): boolean {
    const f = this.failures.get(ip);
    if (!f) return false;
    if (now - f.since >= FAILED_LOGIN_WINDOW_MS) {
      this.failures.delete(ip);
      return false;
    }
    return f.count >= MAX_FAILED_LOGINS;
  }

  recordFailure(ip: string, now = Date.now()): void {
    const f = this.failures.get(ip);
    if (!f || now - f.since >= FAILED_LOGIN_WINDOW_MS) this.failures.set(ip, { count: 1, since: now });
    else f.count++;
  }

  clearFailures(ip: string): void {
    this.failures.delete(ip);
  }

  createSession(now = Date.now()): string {
    const id = randomBytes(32).toString("base64url");
    this.sessions.set(id, now + SESSION_MAX_AGE_S * 1000);
    return id;
  }

  isValid(id: string | undefined, now = Date.now()): boolean {
    if (!id) return false;
    const expires = this.sessions.get(id);
    if (expires === undefined) return false;
    if (expires <= now) {
      this.sessions.delete(id);
      return false;
    }
    return true;
  }

  endSession(id: string | undefined): void {
    if (id) this.sessions.delete(id);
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

const NO_PASSWORD_HTML = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Solarlog Hub</title>
<style>body{font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;line-height:1.5;color:#1f2937}code{background:#f3f4f6;padding:.1rem .3rem;border-radius:.25rem}</style></head>
<body><h1>Admin-Passwort fehlt</h1><p>Die Oberfläche ist gesperrt, weil die Umgebungsvariable <code>ADMIN_PASSWORD</code> nicht gesetzt ist.</p>
<p>Setze <code>ADMIN_PASSWORD</code> (z.&nbsp;B. in der <code>.env</code>-Datei) und starte den Container neu. Die Importe laufen in der Zwischenzeit weiter.</p></body></html>`;

/** Registers the auth hooks and /api/login, /api/logout, /api/session. */
export function registerAuth(app: FastifyInstance, auth: Auth, timezone = "Europe/Berlin"): void {
  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0]!;
    if (path === "/health") return;
    const isApi = path === "/api" || path.startsWith("/api/");

    if (!auth.enabled) {
      if (isApi) return reply.code(503).send({ error: "ADMIN_PASSWORD ist nicht gesetzt" });
      return reply.code(503).type("text/html; charset=utf-8").send(NO_PASSWORD_HTML);
    }
    if (!isApi) return; // static UI files load without a session

    if (STATE_CHANGING.has(request.method) && !sameOrigin(request)) {
      return reply.code(403).send({ error: "Anfrage von fremder Herkunft abgelehnt" });
    }
    if (path === "/api/login" && request.method === "POST") return;
    if (!auth.isValid(request.cookies[SESSION_COOKIE])) {
      return reply.code(401).send({ error: "Nicht angemeldet" });
    }
  });

  app.post(
    "/api/login",
    async (request: FastifyRequest<{ Body: { password?: unknown } }>, reply: FastifyReply) => {
      const ip = request.ip;
      if (auth.isThrottled(ip)) {
        return reply.code(429).send({ error: "Zu viele Fehlversuche. Bitte später erneut versuchen." });
      }
      const password = typeof request.body?.password === "string" ? request.body.password : "";
      if (!auth.checkPassword(password)) {
        auth.recordFailure(ip);
        request.log.warn({ ip }, "Failed login");
        return reply.code(401).send({ error: "Falsches Passwort" });
      }
      auth.clearFailures(ip);
      reply.setCookie(SESSION_COOKIE, auth.createSession(), {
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

  app.get("/api/session", async () => ({ authenticated: true, timezone }));
}
