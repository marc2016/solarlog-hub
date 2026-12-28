import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { DatabaseConfig, Installation } from "../../config/schema.ts";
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
      if (s.installationId === null) return { ...answer(s), installation: null };
      const installation = names.get(s.installationId);
      return installation === undefined ? [] : { ...answer(s), installation };
    });
  });

  app.post("/api/shares", async (request, reply) => {
    const body = (request.body ?? {}) as { installationId?: unknown; name?: unknown; expiresOn?: unknown };
    const { installationId } = body;
    const installation =
      typeof installationId === "string" ? store.getInstallation(installationId) : undefined;
    // Never everything by accident: that takes an explicit null.
    if (!installation && installationId !== null)
      return reply.code(404).send({ error: "Anlage nicht gefunden" });
    try {
      const share = await shares.create(installation?.id ?? null, body, today());
      return reply.code(201).send({ ...answer(share), installation: installation?.name ?? null });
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

  type Public = { Params: { token: string; plant?: string }; Querystring: { date?: string } };

  /** The installations a valid link is for; undefined when the link does not work. */
  const released = (token: string): { all: boolean; plants: Installation[] } | undefined => {
    const share = shares.byToken(token);
    if (!share || isExpired(share, today())) return undefined;
    // Observed plants belong to somebody else.
    if (share.installationId === null)
      return { all: true, plants: store.installations.filter((i) => !i.observed) };
    const installation = store.getInstallation(share.installationId);
    return installation && { all: false, plants: [installation] };
  };
  const invalid = (reply: FastifyReply) => reply.code(404).send({ error: "Dieser Link ist nicht gültig" });

  app.get<Public>(PUBLIC_PREFIX + "/:token", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const link = released(request.params.token);
    if (!link) return invalid(reply);
    if (link.all) return { timezone, plants: link.plants.map(({ id, name }) => ({ id, name })) };
    return { timezone, name: link.plants[0]!.name };
  });

  /** One plant is reached directly below the token, one of all plants by its id. */
  const plantOf = ({ token, plant }: Public["Params"]): Installation | undefined => {
    const link = released(token);
    if (link?.all !== (plant !== undefined)) return undefined;
    return link.all ? link.plants.find((i) => i.id === plant) : link.plants[0];
  };

  const values = (
    path: string,
    load: (database: DatabaseConfig, system: string, date?: string) => unknown,
  ) => {
    const handler = async (request: FastifyRequest<Public>, reply: FastifyReply) => {
      reply.header("cache-control", "no-store");
      const name = plantOf(request.params)?.name;
      if (name === undefined) return invalid(reply);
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
    };
    app.get<Public>(`${PUBLIC_PREFIX}/:token/${path}`, handler);
    app.get<Public>(`${PUBLIC_PREFIX}/:token/plants/:plant/${path}`, handler);
  };

  values("live", (database, system) => live.live(database, system));
  values("power", (database, system, date) => live.power(database, system, date));
  values("yield", (database, system) => live.yield(database, system, 30));
  values("history", async (database, system) =>
    yieldHistory(await live.allYields(database, system), today()),
  );
}
