import type { FastifyInstance, FastifyReply } from "fastify";
import { buildInstallation, ValidationError } from "../../config/schema.ts";
import { publicInstallation } from "../../config/public.ts";
import type { ConfigStore } from "../../config/store.ts";
import { testSource } from "../../source/test.ts";

export function validationReply(reply: FastifyReply, err: unknown) {
  if (err instanceof ValidationError) {
    return reply.code(400).send({ error: "Ungültige Eingaben", fields: err.fields });
  }
  throw err;
}

export const renameWarning = (from: string, to: string) =>
  `Neue Daten werden unter system="${to}" geschrieben. Bisherige Daten bleiben unter system="${from}".`;

export interface ConfigRouteOptions {
  store: ConfigStore;
  testTimeoutMs?: number;
}

/** /api/installations (specs/installation-config). */
export function registerInstallationRoutes(
  app: FastifyInstance,
  { store, testTimeoutMs = 15_000 }: ConfigRouteOptions,
): void {
  app.get("/api/installations", async () => store.installations.map(publicInstallation));

  app.post("/api/installations", async (request, reply) => {
    try {
      const installation = await store.createInstallation(request.body);
      return reply.code(201).send(publicInstallation(installation));
    } catch (err) {
      return validationReply(reply, err);
    }
  });

  // Registered before /:id so "test" is not taken for an id.
  app.post("/api/installations/test", async (request, reply) => {
    const body = (request.body ?? {}) as { installationId?: unknown; source?: unknown };
    const existing =
      typeof body.installationId === "string" ? store.getInstallation(body.installationId) : undefined;
    if (typeof body.installationId === "string" && !existing)
      return reply.code(404).send({ error: "Anlage nicht gefunden" });
    let source;
    try {
      // Validate the source like a save would; a left-out password uses the stored one.
      source = buildInstallation({ name: "test", source: body.source }, existing, [], "test").source;
    } catch (err) {
      return validationReply(reply, err);
    }
    return testSource(source, testTimeoutMs);
  });

  app.get<{ Params: { id: string } }>("/api/installations/:id", async (request, reply) => {
    const installation = store.getInstallation(request.params.id);
    if (!installation) return reply.code(404).send({ error: "Anlage nicht gefunden" });
    return publicInstallation(installation);
  });

  app.put<{ Params: { id: string } }>("/api/installations/:id", async (request, reply) => {
    try {
      const result = await store.updateInstallation(request.params.id, request.body);
      if (!result) return reply.code(404).send({ error: "Anlage nicht gefunden" });
      const renamed = result.previous.name !== result.installation.name;
      return {
        ...publicInstallation(result.installation),
        warning: renamed ? renameWarning(result.previous.name, result.installation.name) : undefined,
      };
    } catch (err) {
      return validationReply(reply, err);
    }
  });

  app.put<{ Params: { id: string } }>("/api/installations/:id/location", async (request, reply) => {
    const { latitude, longitude } = (request.body ?? {}) as { latitude?: unknown; longitude?: unknown };
    const missing = Object.entries({ latitude, longitude })
      .filter(([, value]) => value === undefined || value === null || value === "")
      .map(([key]) => [`plant.${key}`, "Bitte ausfüllen"]);
    if (missing.length > 0)
      return reply.code(400).send({ error: "Ungültige Eingaben", fields: Object.fromEntries(missing) });
    try {
      const installation = await store.setLocation(request.params.id, { latitude, longitude });
      if (!installation) return reply.code(404).send({ error: "Anlage nicht gefunden" });
      return publicInstallation(installation);
    } catch (err) {
      return validationReply(reply, err);
    }
  });

  app.delete<{ Params: { id: string } }>("/api/installations/:id", async (request, reply) => {
    const deleted = await store.deleteInstallation(request.params.id);
    if (!deleted) return reply.code(404).send({ error: "Anlage nicht gefunden" });
    return reply.code(204).send();
  });
}
