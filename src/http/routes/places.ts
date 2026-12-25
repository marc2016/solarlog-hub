import type { FastifyInstance } from "fastify";
import type { Places } from "../../places.ts";

const MAX_QUERY = 200;
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Search for the map of a plant (specs/plant-map). */
export function registerPlaceRoutes(app: FastifyInstance, places: Places): void {
  app.get<{ Querystring: { q?: unknown } }>("/api/places", async (request, reply) => {
    const { q } = request.query;
    const query = typeof q === "string" ? q.trim() : "";
    if (!query || query.length > MAX_QUERY)
      return reply
        .code(400)
        .send({ error: `Bitte eine Adresse mit höchstens ${MAX_QUERY} Zeichen eingeben` });
    try {
      return { places: await places.search(query) };
    } catch (err) {
      return reply.code(502).send({ error: message(err) });
    }
  });

  app.get<{ Querystring: { latitude?: string; longitude?: string } }>(
    "/api/places/region",
    async (request, reply) => {
      const latitude = parseFloat(request.query.latitude ?? "");
      const longitude = parseFloat(request.query.longitude ?? "");
      if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180))
        return reply.code(400).send({ error: "Ungültiger Standort" });
      try {
        return { region: await places.region({ latitude, longitude }) };
      } catch (err) {
        return reply.code(502).send({ error: message(err) });
      }
    },
  );
}
