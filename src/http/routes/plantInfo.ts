import type { FastifyInstance } from "fastify";
import type { ConfigStore } from "../../config/store.ts";
import type { PlantInfos } from "../../plantInfo.ts";

/** What the source says about a plant (specs/installation-config). */
export function registerPlantInfoRoutes(app: FastifyInstance, store: ConfigStore, infos: PlantInfos): void {
  store.on("installationRemoved", ({ id }) => infos.delete(id));

  app.get<{ Params: { id: string } }>("/api/installations/:id/plant-info", async (request, reply) => {
    const { id } = request.params;
    if (!store.getInstallation(id)) return reply.code(404).send({ error: "Anlage nicht gefunden" });
    return { info: infos.get(id) };
  });
}
