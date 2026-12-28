import type { FastifyInstance } from "fastify";
import type { Scheduler } from "../../import/scheduler.ts";

/** Import status and manual trigger (specs/import-scheduling). */
export function registerStatusRoutes(app: FastifyInstance, scheduler: Scheduler): void {
  app.get("/api/status", async () => Object.fromEntries(scheduler.allStatus().map((s) => [s.id, s])));

  app.get<{ Params: { id: string } }>("/api/installations/:id/status", async (request, reply) => {
    const status = scheduler.status(request.params.id);
    if (!status) return reply.code(404).send({ error: "Anlage nicht gefunden" });
    return status;
  });

  app.post<{ Params: { id: string } }>("/api/installations/:id/import", async (request, reply) => {
    const result = scheduler.trigger(request.params.id);
    if (result === "unknown") return reply.code(404).send({ error: "Anlage nicht gefunden" });
    if (result === "busy") return reply.code(409).send({ error: "Ein Import dieser Anlage läuft bereits" });
    return reply.code(202).send(scheduler.status(request.params.id));
  });

  app.post<{ Params: { id: string } }>("/api/installations/:id/refill", async (request, reply) => {
    const result = scheduler.refill(request.params.id);
    if (result === "unknown") return reply.code(404).send({ error: "Anlage nicht gefunden" });
    if (result === "busy") return reply.code(409).send({ error: "Ein Import dieser Anlage läuft bereits" });
    return reply.code(202).send(scheduler.status(request.params.id));
  });
}
