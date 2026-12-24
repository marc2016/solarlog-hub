import type { FastifyInstance } from "fastify";
import { CHANNELS, createSend, type Channel, type Send } from "../../alerts/channels.ts";
import type { AlertMonitor } from "../../alerts/monitor.ts";
import { publicNotifications } from "../../config/public.ts";
import { parseNotifications } from "../../config/schema.ts";
import type { ConfigStore } from "../../config/store.ts";
import { validationReply } from "./installations.ts";

export interface AlertRouteOptions {
  store: ConfigStore;
  monitor: AlertMonitor;
  send?: Send;
}

const TEST_MESSAGE = {
  title: "Solarlog Hub: Testnachricht",
  text: "Der Versand funktioniert. Warnungen zu deinen Anlagen kommen auf diesem Weg an.",
};

/** Current warnings and their recipients (specs/alerts). */
export function registerAlertRoutes(
  app: FastifyInstance,
  { store, monitor, send = createSend() }: AlertRouteOptions,
): void {
  app.get("/api/alerts", async () => ({ alerts: monitor.active, deliveryErrors: monitor.deliveryErrors }));

  app.get("/api/notifications", async () => publicNotifications(store.notifications));

  app.put("/api/notifications", async (request, reply) => {
    try {
      return publicNotifications(await store.updateNotifications(request.body));
    } catch (err) {
      return validationReply(reply, err);
    }
  });

  app.post("/api/notifications/test", async (request, reply) => {
    const body = (request.body ?? {}) as { channel?: unknown; settings?: unknown };
    const channel = CHANNELS.find((c) => c === body.channel) as Channel | undefined;
    if (!channel) return reply.code(400).send({ error: "Unbekannter Weg" });
    let settings;
    try {
      // Checked like an enabled channel would be; left-out secrets are the stored ones.
      const input = { ...(body.settings as object | undefined), enabled: true };
      settings = parseNotifications({ [channel]: input }, store.notifications);
    } catch (err) {
      return validationReply(reply, err);
    }
    try {
      await send(channel, settings, TEST_MESSAGE);
      return { ok: true, message: "Testnachricht verschickt" };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}
