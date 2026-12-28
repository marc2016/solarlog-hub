import nodemailer from "nodemailer";
import type { EmailSettings, Notifications, PushoverSettings } from "../config/notifications.ts";

export interface Message {
  title: string;
  text: string;
  /** Shown instead of `text` by mail programs that can. */
  html?: string;
}
export type Channel = keyof Notifications;
export const CHANNELS: readonly Channel[] = ["email", "pushover"];

/** Delivers a message or throws an error with a German text that holds no secrets. */
export type Send = (channel: Channel, settings: Notifications, message: Message) => Promise<void>;

const TIMEOUT_MS = 15_000;
const PUSHOVER_URL = "https://api.pushover.net/1/messages.json";
const PUSHOVER_MAX_TEXT = 1024;

export const createSend =
  (pushoverUrl = PUSHOVER_URL): Send =>
  async (channel, settings, message) => {
    if (channel === "email") await sendEmail(settings.email!, message);
    else await sendPushover(pushoverUrl, settings.pushover!, message);
  };

/** Services do not repeat secrets in their errors as a rule; this makes sure of it. */
function describe(err: unknown, secrets: string[]): string {
  let text = err instanceof Error ? err.message : String(err);
  for (const secret of secrets) if (secret) text = text.replaceAll(secret, "***");
  return text;
}

async function sendEmail(s: EmailSettings, message: Message): Promise<void> {
  const transport = nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.security === "tls",
    requireTLS: s.security === "starttls",
    ignoreTLS: s.security === "none",
    ...(s.username && { auth: { user: s.username, pass: s.password } }),
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  });
  let rejected: unknown[] = [];
  let error: string | undefined;
  try {
    ({ rejected } = await transport.sendMail({
      from: { name: "Solarlog Hub", address: s.from },
      to: s.to,
      subject: message.title,
      text: message.text,
      html: message.html,
    }));
  } catch (err) {
    const login = Buffer.from(`\0${s.username}\0${s.password}`).toString("base64");
    const secrets = [s.password, Buffer.from(s.password).toString("base64"), login];
    error = describe(err, secrets);
  } finally {
    transport.close();
  }
  if (error !== undefined) throw new Error(`E-Mail wurde nicht angenommen: ${error}`);
  if (rejected.length > 0) throw new RejectedRecipients(rejected.map(String));
}

/** The mail server took the message, but not for everyone. */
export class RejectedRecipients extends Error {
  override name = "RejectedRecipients";
  constructor(addresses: string[]) {
    super(`Der Mailserver hat diese Adressen abgelehnt: ${addresses.join(", ")}`);
  }
}

async function sendPushover(url: string, s: PushoverSettings, message: Message): Promise<void> {
  const text =
    message.text.length > PUSHOVER_MAX_TEXT
      ? `${message.text.slice(0, PUSHOVER_MAX_TEXT - 1)}…`
      : message.text;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      body: new URLSearchParams({ token: s.token, user: s.userKey, title: message.title, message: text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Error("Pushover ist nicht erreichbar");
  }
  const body = (await response.json().catch(() => null)) as { status?: unknown; errors?: unknown } | null;
  if (response.ok && body?.status === 1) return;
  const reason = Array.isArray(body?.errors) ? body.errors.join("; ") : `HTTP ${response.status}`;
  throw new Error(`Pushover meldet: ${describe(reason, [s.token, s.userKey])}`);
}
