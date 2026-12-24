import type { FastifyInstance } from "fastify";
import { ADMIN, type UserStore } from "../../users.ts";
import { SESSION_COOKIE, type Auth } from "../auth.ts";
import { validationReply } from "./installations.ts";

const NOT_FOUND = { error: "Benutzer nicht gefunden" };
const IS_ADMIN = { error: "Der Benutzer „admin“ wird über ADMIN_PASSWORD verwaltet" };

/** /api/users (specs/admin-auth). Only reachable with write access, see registerAuth. */
export function registerUserRoutes(app: FastifyInstance, users: UserStore, auth: Auth): void {
  type ById = { Params: { id: string } };

  app.get("/api/users", async () => [{ ...ADMIN, builtIn: true }, ...users.list]);

  app.post("/api/users", async (request, reply) => {
    try {
      return reply.code(201).send(await users.create(request.body));
    } catch (err) {
      return validationReply(reply, err);
    }
  });

  app.put<ById>("/api/users/:id", async (request, reply) => {
    const { id } = request.params;
    if (id === ADMIN.id) return reply.code(409).send(IS_ADMIN);
    const body = (request.body ?? {}) as { role?: unknown; password?: unknown };
    if (id === request.account!.id && body.role !== undefined && body.role !== request.account!.role)
      return reply.code(409).send({ error: "Du kannst deine eigenen Rechte nicht ändern" });
    try {
      const user = await users.update(id, body);
      if (!user) return reply.code(404).send(NOT_FOUND);
      if (body.password !== undefined) auth.endSessionsOf(id, request.cookies[SESSION_COOKIE]);
      return user;
    } catch (err) {
      return validationReply(reply, err);
    }
  });

  app.delete<ById>("/api/users/:id", async (request, reply) => {
    const { id } = request.params;
    if (id === ADMIN.id) return reply.code(409).send(IS_ADMIN);
    if (id === request.account!.id)
      return reply.code(409).send({ error: "Du kannst dich nicht selbst löschen" });
    if (!(await users.delete(id))) return reply.code(404).send(NOT_FOUND);
    auth.endSessionsOf(id);
    return reply.code(204).send();
  });
}
