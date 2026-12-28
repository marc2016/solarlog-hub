import type { FastifyInstance, FastifyReply } from "fastify";
import type { ConfigStore } from "../../config/store.ts";
import { compare } from "../../comparison.ts";
import { exportFileName, isExportPeriod, yieldsCsv } from "../../export.ts";
import { yieldHistory } from "../../history.ts";
import { liveDatabase, type LiveData } from "../../live.ts";
import type { ReferenceData } from "../../reference.ts";
import { computeRevenue } from "../../revenue.ts";
import { computeTotals } from "../../totals.ts";

/** RFC 8187 does not allow these, but encodeURIComponent keeps them. */
const percent = (c: string) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`;

type Req = { Params: { id: string }; Querystring: Record<string, string | undefined> };

/** Live values and chart series of an installation (specs/live-data). */
export function registerLiveRoutes(
  app: FastifyInstance,
  store: ConfigStore,
  live: LiveData,
  reference: ReferenceData,
): void {
  const databaseOf = (reply: FastifyReply) => {
    const database = liveDatabase(store.databases);
    if (!database) void reply.code(502).send({ error: "Es ist keine Datenbank eingerichtet" });
    return database;
  };
  const context = (id: string, reply: FastifyReply) => {
    const installation = store.getInstallation(id);
    if (!installation) {
      void reply.code(404).send({ error: "Anlage nicht gefunden" });
      return null;
    }
    const database = databaseOf(reply);
    if (!database) return null;
    return { installation, system: installation.name, plant: installation.plant, database };
  };
  const upstream = (reply: FastifyReply, err: unknown) =>
    reply.code(502).send({
      error: `Datenbankabfrage fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`,
    });

  /** Sums of all own installations. */
  app.get("/api/totals", async (_request, reply) => {
    const database = databaseOf(reply);
    if (!database) return reply;
    try {
      return await computeTotals(store.installations, database, live);
    } catch (err) {
      return upstream(reply, err);
    }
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

  /** Curves of one day. */
  for (const kind of ["power", "strings"] as const)
    app.get<Req>(`/api/installations/:id/${kind}`, async (request, reply) => {
      const date = request.query.date;
      if (date !== undefined && live.dayBounds(date) === null)
        return reply.code(400).send({ error: "Ungültiges Datum, erwartet JJJJ-MM-TT" });
      const ctx = context(request.params.id, reply);
      if (!ctx) return reply;
      try {
        return await live[kind](ctx.database, ctx.system, date);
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

  /** Yields per month and year, to compare them. */
  app.get<Req>("/api/installations/:id/history", async (request, reply) => {
    const ctx = context(request.params.id, reply);
    if (!ctx) return reply;
    try {
      const yields = await live.allYields(ctx.database, ctx.system);
      return yieldHistory(yields, live.dayBounds(undefined)!.date);
    } catch (err) {
      return upstream(reply, err);
    }
  });

  /** Yields as a CSV file, per day, month or year. */
  app.get<Req>("/api/installations/:id/export", async (request, reply) => {
    const { period, year } = request.query;
    if (!isExportPeriod(period))
      return reply.code(400).send({ error: "period muss day, month oder year sein" });
    if (year !== undefined && !/^\d{4}$/.test(year))
      return reply.code(400).send({ error: "Ungültiges Jahr, erwartet JJJJ" });
    const ctx = context(request.params.id, reply);
    if (!ctx) return reply;
    try {
      const csv = yieldsCsv(await live.allInverterYields(ctx.database, ctx.system), period, year, ctx.plant);
      const name = encodeURIComponent(exportFileName(ctx.system, period, year)).replace(/['()*]/g, percent);
      return await reply
        .type("text/csv; charset=utf-8")
        .header("content-disposition", `attachment; filename*=UTF-8''${name}`)
        .send(csv);
    } catch (err) {
      return upstream(reply, err);
    }
  });

  /** What is stored since when, and what is missing. */
  app.get<Req>("/api/installations/:id/coverage", async (request, reply) => {
    const ctx = context(request.params.id, reply);
    if (!ctx) return reply;
    try {
      return await live.coverage(ctx.database, ctx.system);
    } catch (err) {
      return upstream(reply, err);
    }
  });

  /** Amounts from all stored daily yields; null until a feed-in tariff is entered. */
  app.get<Req>("/api/installations/:id/revenue", async (request, reply) => {
    const ctx = context(request.params.id, reply);
    if (!ctx) return reply;
    if (ctx.plant?.feedInTariff === undefined) return { revenue: null };
    try {
      const yields = await live.allYields(ctx.database, ctx.system);
      return { revenue: computeRevenue(ctx.plant, yields, live.dayBounds(undefined)!.date) };
    } catch (err) {
      return upstream(reply, err);
    }
  });

  /** Yield per kWp next to other plants and expected values; null without the plant's power. */
  app.get<Req>("/api/installations/:id/comparison", async (request, reply) => {
    const ctx = context(request.params.id, reply);
    if (!ctx) return reply;
    try {
      const { installation, database } = ctx;
      return { comparison: await compare(installation, store.installations, database, live, reference) };
    } catch (err) {
      return upstream(reply, err);
    }
  });
}
