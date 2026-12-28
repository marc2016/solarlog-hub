import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from "fastify";
import type { Logger } from "../log.ts";
import type { UserStore } from "../users.ts";
import { Auth, registerAuth } from "./auth.ts";
import { registerUserRoutes } from "./routes/users.ts";

export interface AppOptions {
  logger: Logger;
  adminPassword: string | undefined;
  /** Users besides `admin`. */
  users?: UserStore;
  trustProxy?: boolean;
  /** TIMEZONE, reported to the UI so it shows times like the importer reads them. */
  timezone?: string;
  /** Directory with the built web UI (index.html + assets). */
  webDir?: string;
  /** Registers the feature routes (installations, influx, status, live). */
  routes?: (app: FastifyInstance) => void | Promise<void>;
}

export interface AppState {
  shuttingDown: boolean;
}

export async function buildApp(
  opts: AppOptions,
  state: AppState = { shuttingDown: false },
): Promise<FastifyInstance> {
  const app = Fastify({
    loggerInstance: opts.logger.child({ component: "http" }) as FastifyBaseLogger,
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: opts.trustProxy ?? false,
    bodyLimit: 256 * 1024,
  });
  await app.register(fastifyCookie);
  // Accept an empty JSON body (e.g. `curl -X POST -H 'Content-Type: application/json' …/import`).
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    const text = typeof body === "string" ? body : body.toString("utf8");
    if (text.trim() === "") return done(null, undefined);
    try {
      done(null, JSON.parse(text));
    } catch {
      const err = Object.assign(new Error("Ungültiges JSON"), { statusCode: 400 });
      done(err, undefined);
    }
  });

  app.get("/health", async (_req, reply) => {
    if (state.shuttingDown) return reply.code(503).send({ status: "shutting down" });
    return { status: "ok" };
  });

  const auth = new Auth(opts.adminPassword, opts.users);
  registerAuth(app, auth, opts.timezone);
  if (opts.users) registerUserRoutes(app, opts.users, auth);
  if (opts.routes) await opts.routes(app);

  const webDir = opts.webDir;
  const hasUi = webDir !== undefined && existsSync(join(webDir, "index.html"));
  if (hasUi) {
    await app.register(fastifyStatic, { root: webDir, prefix: "/", wildcard: false, index: ["index.html"] });
  }

  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split("?")[0]!;
    if (path === "/api" || path.startsWith("/api/")) return reply.code(404).send({ error: "Nicht gefunden" });
    if (path.startsWith("/share/"))
      // The address of a public link is its key: neither pass it on nor list it.
      reply.header("referrer-policy", "no-referrer").header("x-robots-tag", "noindex, nofollow");
    if (hasUi && request.method === "GET")
      return reply.type("text/html; charset=utf-8").sendFile("index.html");
    return reply.code(404).send({ error: "Nicht gefunden" });
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, request, reply) => {
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (status === 500) request.log.error({ err }, "Request failed");
    return reply.code(status).send({ error: status === 500 ? "Interner Fehler" : err.message });
  });

  return app;
}
