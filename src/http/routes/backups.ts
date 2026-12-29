import type { FastifyInstance, FastifyReply } from "fastify";
import { backupKind, findBackups } from "../../backups.ts";
import type { ConfigStore } from "../../config/store.ts";
import { openImportSource } from "../../import/importSource.ts";
import type { Logger } from "../../log.ts";
import { SourceFileError, type Source } from "../../source/types.ts";
import { attachment } from "../attachment.ts";

export interface BackupRouteOptions {
  store: ConfigStore;
  timezone: string;
  logger: Logger;
  /** How long to wait for a connection while imports use the FTP server. */
  waitMs?: number;
}

/** Backups a Solar-Log saved next to its export files (specs/backup-files). Nothing is ever changed. */
export function registerBackupRoutes(
  app: FastifyInstance,
  { store, timezone, logger, waitMs = 30_000 }: BackupRouteOptions,
): void {
  /** Runs `use` with the opened source of an installation and answers the errors. */
  async function withSource(id: string, reply: FastifyReply, use: (source: Source) => Promise<unknown>) {
    const installation = store.getInstallation(id);
    if (!installation) return reply.code(404).send({ error: "Anlage nicht gefunden" });
    if (installation.source.type === "http")
      return reply.code(400).send({ error: "Über HTTP lassen sich keine Sicherungen auflisten" });
    const signal = AbortSignal.timeout(waitMs);
    let source: Source;
    try {
      // Shares the limit of connections with the imports. The user is waiting: no retries.
      source = await openImportSource(installation.source, { logger, signal, tries: 1 });
    } catch (err) {
      const error = signal.aborted
        ? "Der FTP-Server ist gerade mit Importen beschäftigt. Bitte versuche es gleich noch einmal."
        : `Keine Verbindung zum FTP-Server: ${message(err)}`;
      return reply.code(502).send({ error });
    }
    try {
      return await use(source);
    } catch (err) {
      if (err instanceof SourceFileError)
        return reply.code(404).send({ error: "Die Datei gibt es nicht mehr, oder sie ist nicht lesbar" });
      return reply.code(502).send({ error: `Verzeichnis nicht lesbar: ${message(err)}` });
    } finally {
      await source.close().catch(() => undefined);
    }
  }

  app.get<{ Params: { id: string } }>("/api/installations/:id/backups", (request, reply) =>
    withSource(request.params.id, reply, async (source) => findBackups(await source.listFiles!(), timezone)),
  );

  app.get<{ Params: { id: string; name: string } }>(
    "/api/installations/:id/backups/:name",
    async (request, reply) => {
      const { id, name } = request.params;
      if (backupKind(name) === null) return reply.code(404).send({ error: "Nicht gefunden" });
      return withSource(id, reply, async (source) => {
        // ISO-8859-1 maps every byte to one character, so this restores the file exactly.
        const content = Buffer.from(await source.read(name), "latin1");
        return reply
          .type("application/octet-stream")
          .header("content-disposition", attachment(name))
          .header("cache-control", "no-store")
          .send(content);
      });
    },
  );
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
