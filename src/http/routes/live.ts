import type { FastifyInstance, FastifyReply } from "fastify";
import type { ConfigStore } from "../../config/store.ts";
import { liveDatabase, type LiveData } from "../../live.ts";

type Req = { Params: { id: string }; Querystring: Record<string, string | undefined> };

/** Live values and chart series of an installation (specs/live-data). */
export function registerLiveRoutes(app: FastifyInstance, store: ConfigStore, live: LiveData): void {
  const context = (id: string, reply: FastifyReply) => {
    const installation = store.getInstallation(id);
    if (!installation) {
      void reply.code(404).send({ error: "Anlage nicht gefunden" });
      return null;
    }
    const database = liveDatabase(store.databases);
    if (!database) {
      void reply.code(502).send({ error: "Es ist keine Datenbank eingerichtet" });
      return null;
    }
    return { system: installation.name, database };
  };
  const upstream = (reply: FastifyReply, err: unknown) =>
    reply.code(502).send({
      error: `Datenbankabfrage fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`,
    });

  app.get<Req>("/api/installations/:id/live", async (request, reply) => {
    const ctx = context(request.params.id, reply);
    if (!ctx) return reply;
    try {
      return await live.live(ctx.database, ctx.system);
    } catch (err) {
      return upstream(reply, err);
    }
  });

  app.get<Req>("/api/installations/:id/power", async (request, reply) => {
    const date = request.query.date;
    if (date !== undefined && live.dayBounds(date) === null)
      return reply.code(400).send({ error: "Ungültiges Datum, erwartet JJJJ-MM-TT" });
    const ctx = context(request.params.id, reply);
    if (!ctx) return reply;
    try {
      return await live.power(ctx.database, ctx.system, date);
    } catch (err) {
      return upstream(reply, err);
    }
  });

  app.get<Req>("/api/installations/:id/yield", async (request, reply) => {
    const raw = request.query.days;
    const days = raw === undefined || raw === "" ? 30 : Number(raw);
    if (!Number.isInteger(days) || days < 1 || days > 366)
      return reply.code(400).send({ error: "days muss zwischen 1 und 366 liegen" });
    const ctx = context(request.params.id, reply);
    if (!ctx) return reply;
    try {
      return await live.yield(ctx.database, ctx.system, days);
    } catch (err) {
      return upstream(reply, err);
    }
  });
}
