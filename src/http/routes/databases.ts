import type { FastifyInstance } from "fastify";
import { publicDatabase } from "../../config/public.ts";
import { buildDatabase } from "../../config/schema.ts";
import type { ConfigStore } from "../../config/store.ts";
import { allDrivers } from "../../database/registry.ts";
import { testDatabase } from "../../database/test.ts";
import { validationReply } from "./installations.ts";

const NOT_FOUND = { error: "Datenbank nicht gefunden" };

export interface DatabaseRouteOptions {
  store: ConfigStore;
  testTimeoutMs?: number;
}

/** /api/databases and /api/database-types (specs/databases). */
export function registerDatabaseRoutes(
  app: FastifyInstance,
  { store, testTimeoutMs = 15_000 }: DatabaseRouteOptions,
): void {
  type ById = { Params: { id: string } };

  app.get("/api/database-types", async () =>
    allDrivers().map(({ type, label, fields }) => ({ type, label, fields })),
  );

  app.get("/api/databases", async () => store.databases.map(publicDatabase));

  app.post("/api/databases", async (request, reply) => {
    try {
      return reply.code(201).send(publicDatabase(await store.createDatabase(request.body)));
    } catch (err) {
      return validationReply(reply, err);
    }
  });

  // A fixed path wins over /:id, so "test" is not taken for an id.
  app.post("/api/databases/test", async (request, reply) => {
    const body = (request.body ?? {}) as { databaseId?: unknown; type?: unknown; settings?: unknown };
    const existing = typeof body.databaseId === "string" ? store.getDatabase(body.databaseId) : undefined;
    if (typeof body.databaseId === "string" && !existing) return reply.code(404).send(NOT_FOUND);
    let database;
    try {
      // Validated like a save would be; left-out secrets are the stored ones.
      database = buildDatabase(
        { name: "test", type: body.type, settings: body.settings },
        existing,
        [],
        "test",
      );
    } catch (err) {
      return validationReply(reply, err);
    }
    return testDatabase(database, testTimeoutMs);
  });

  app.get<ById>("/api/databases/:id", async (request, reply) => {
    const database = store.getDatabase(request.params.id);
    return database ? publicDatabase(database) : reply.code(404).send(NOT_FOUND);
  });

  app.put<ById>("/api/databases/:id", async (request, reply) => {
    try {
      const database = await store.updateDatabase(request.params.id, request.body);
      return database ? publicDatabase(database) : reply.code(404).send(NOT_FOUND);
    } catch (err) {
      return validationReply(reply, err);
    }
  });

  app.delete<ById>("/api/databases/:id", async (request, reply) =>
    (await store.deleteDatabase(request.params.id))
      ? reply.code(204).send()
      : reply.code(404).send(NOT_FOUND),
  );
}
