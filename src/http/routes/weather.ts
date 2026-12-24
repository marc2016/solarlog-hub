import type { FastifyInstance } from "fastify";
import type { ConfigStore } from "../../config/store.ts";
import type { LiveData } from "../../live.ts";
import { locationOf, type WeatherData } from "../../weather.ts";
import type { WeatherRecorder } from "../../weatherRecorder.ts";

type Req = { Params: { id: string }; Querystring: { date?: string } };

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Weather and yield forecast of an installation (specs/weather). */
export function registerWeatherRoutes(
  app: FastifyInstance,
  {
    store,
    live,
    weather,
    recorder,
  }: { store: ConfigStore; live: LiveData; weather: WeatherData; recorder: Pick<WeatherRecorder, "error"> },
): void {
  app.get<Req>("/api/installations/:id/weather", async (request, reply) => {
    const bounds = live.dayBounds(request.query.date);
    if (!bounds) return reply.code(400).send({ error: "Ungültiges Datum, erwartet JJJJ-MM-TT" });
    const installation = store.getInstallation(request.params.id);
    if (!installation) return reply.code(404).send({ error: "Anlage nicht gefunden" });
    const location = locationOf(installation.plant);
    if (!location) return { weather: null };
    try {
      const hours = await weather.hours(location, bounds.start, bounds.stop);
      return {
        weather: {
          date: bounds.date,
          hours: hours.map((h) => ({ ...h, time: h.time.toUTC().toISO()! })),
          /** Why the weather is currently missing in a database. */
          storeError: recorder.error(installation.id),
        },
      };
    } catch (err) {
      return reply.code(502).send({ error: message(err) });
    }
  });

  app.get<Req>("/api/installations/:id/forecast", async (request, reply) => {
    const installation = store.getInstallation(request.params.id);
    if (!installation) return reply.code(404).send({ error: "Anlage nicht gefunden" });
    try {
      return { forecast: await weather.forecast(installation.plant, live.dayBounds(undefined)!.start) };
    } catch (err) {
      return reply.code(502).send({ error: message(err) });
    }
  });
}
