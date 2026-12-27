import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { DatabaseConfig } from "../../config/schema.ts";
import type { ConfigStore } from "../../config/store.ts";
import { yieldHistory } from "../../history.ts";
import { liveDatabase, type LiveData } from "../../live.ts";
import { isExpired, type Share, type ShareStore } from "../../shares.ts";
import { PUBLIC_PREFIX } from "../auth.ts";
import { validationReply } from "./installations.ts";

export interface ShareRouteOptions {
  store: ConfigStore;
  shares: ShareStore;
  live: LiveData;
  timezone: string;
}

/**
 * Managing public links (write access only, see registerAuth) and what they
 * show (specs/public-links). Everything below PUBLIC_PREFIX is readable for anyone
 * with the link: return only values that are listed in the specification.
 */
export function registerShareRoutes(
  app: FastifyInstance,
  { store, shares, live, timezone }: ShareRouteOptions,
): void {
  const today = () => live.dayBounds(undefined)!.date;
  const answer = (share: Share) => ({ ...share, expired: isExpired(share, today()) });

  app.get("/api/shares", async () => {
    const names = new Map(store.installations.map((i) => [i.id, i.name]));
    return shares.list.flatMap((s) => {
      const installation = names.get(s.installationId);
      return installation === undefined ? [] : { ...answer(s), installation };
    });
  });

  app.post("/api/shares", async (request, reply) => {
    const body = (request.body ?? {}) as { installationId?: unknown; name?: unknown; expiresOn?: unknown };
    const installation =
      typeof body.installationId === "string" ? store.getInstallation(body.installationId) : undefined;
    if (!installation) return reply.code(404).send({ error: "Anlage nicht gefunden" });
    try {
      const share = await shares.create(installation.id, body, today());
      return reply.code(201).send({ ...answer(share), installation: installation.name });
    } catch (err) {
      return validationReply(reply, err);
    }
  });

  app.delete<{ Params: { id: string } }>("/api/shares/:id", async (request, reply) => {
    if (!(await shares.delete(request.params.id)))
      return reply.code(404).send({ error: "Link nicht gefunden" });
    return reply.code(204).send();
  });

  store.on("installationRemoved", ({ id }) => {
    shares.deleteOf(id).catch((err: unknown) => app.log.error({ err }, "Cannot remove the public links"));
  });

  type Public = { Params: { token: string }; Querystring: { date?: string } };

  /** Name of the installation of a valid link, or undefined after answering with 404. */
  const released = (request: FastifyRequest<Public>, reply: FastifyReply): string | undefined => {
    reply.header("cache-control", "no-store");
    const share = shares.byToken(request.params.token);
    const installation = share && !isExpired(share, today()) && store.getInstallation(share.installationId);
    if (installation) return installation.name;
    void reply.code(404).send({ error: "Dieser Link ist nicht gültig" });
    return undefined;
  };

  app.get<Public>(PUBLIC_PREFIX + "/:token", async (request, reply) => {
    const name = released(request, reply);
    return name === undefined ? reply : { name, timezone };
  });

  const values = (path: string, load: (database: DatabaseConfig, system: string, date?: string) => unknown) =>
    app.get<Public>(`${PUBLIC_PREFIX}/:token/${path}`, async (request, reply) => {
      const name = released(request, reply);
      if (name === undefined) return reply;
      const { date } = request.query;
      if (live.dayBounds(date) === null)
        return reply.code(400).send({ error: "Ungültiges Datum, erwartet JJJJ-MM-TT" });
      const database = liveDatabase(store.databases);
      try {
        if (!database) throw new Error("No database is set up");
        return await load(database, name, date);
      } catch (err) {
        // The original message can contain addresses.
        request.log.warn({ err }, "Public link: query failed");
        return reply.code(502).send({ error: "Die Daten sind gerade nicht verfügbar" });
      }
    });

  values("live", (database, system) => live.live(database, system));
  values("power", (database, system, date) => live.power(database, system, date));
  values("yield", (database, system) => live.yield(database, system, 30));
  values("history", async (database, system) =>
    yieldHistory(await live.allYields(database, system), today()),
  );
}
