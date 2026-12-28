import { isObject, type FieldErrors } from "./validation.ts";

export const SMTP_SECURITY = ["starttls", "tls", "none"] as const;
export type SmtpSecurity = (typeof SMTP_SECURITY)[number];

export interface EmailSettings {
  /** Send warnings. */
  enabled: boolean;
  /** Send the monthly report, also when `enabled` is false. */
  monthlyReport: boolean;
  host: string;
  port: number;
  /** starttls: required upgrade after connecting. tls: encrypted from the start. */
  security: SmtpSecurity;
  /** Empty for servers without login. */
  username: string;
  password: string;
  from: string;
  to: string[];
}
export interface PushoverSettings {
  enabled: boolean;
  /** API token of the application registered at Pushover. */
  token: string;
  userKey: string;
}

/** Where warnings and reports are sent. Channels that were never set up are missing. */
export interface Notifications {
  email?: EmailSettings;
  pushover?: PushoverSettings;
}

export const MAX_RECIPIENTS = 20;
const DEFAULT_PORT: Record<SmtpSecurity, number> = { starttls: 587, tls: 465, none: 25 };

/** Deliberately simple: also keeps separators and line breaks out of mail headers. */
const isAddress = (v: string) => /^[^\s@,;:<>()"\\]+@[^\s@,;:<>()"\\]+$/.test(v);

/**
 * Validates channel settings and merges them over `existing`. A channel that is left out is
 * kept, `null` removes it. Secrets: left out = keep, "" = clear.
 */
export function buildNotifications(
  input: unknown,
  existing: Notifications,
  errors: FieldErrors,
): Notifications {
  if (!isObject(input)) {
    errors._ = "Ungültige Daten";
    return existing;
  }
  const channel = <T>(key: keyof Notifications, build: (data: Record<string, unknown>) => T) => {
    const data = input[key];
    if (data === undefined) return existing[key] as T | undefined;
    if (data === null) return undefined;
    if (isObject(data)) return build(data);
    errors[key] = "Ungültige Daten";
    return undefined;
  };
  const email = channel("email", (data) => buildEmail(data, existing.email, errors));
  const pushover = channel("pushover", (data) => buildPushover(data, existing.pushover, errors));
  return { ...(email && { email }), ...(pushover && { pushover }) };
}

function reader(channel: string, data: Record<string, unknown>, errors: FieldErrors) {
  const fail = (key: string, message: string) => (errors[`${channel}.${key}`] ??= message);
  return {
    fail,
    text(key: string, previous: string | undefined): string {
      const v = data[key] ?? previous ?? "";
      if (typeof v === "string") return v;
      fail(key, "Muss Text sein");
      return "";
    },
    flag(key: string, previous: boolean | undefined, fallback: boolean): boolean {
      const v = data[key] ?? previous ?? fallback;
      if (typeof v !== "boolean") fail(key, "Muss ja oder nein sein");
      return v === true;
    },
  };
}

function buildEmail(
  data: Record<string, unknown>,
  existing: EmailSettings | undefined,
  errors: FieldErrors,
): EmailSettings {
  const { fail, text, flag } = reader("email", data, errors);
  const enabled = flag("enabled", existing?.enabled, true);
  const monthlyReport = flag("monthlyReport", existing?.monthlyReport, false);
  const used = enabled || monthlyReport;

  const host = text("host", existing?.host).trim();
  if (used && !host) fail("host", "Server ist erforderlich");
  else if (/[\s/:]/.test(host))
    fail("host", "Server ohne Protokoll und Port angeben, z. B. smtp.example.org");

  const security = (data.security ?? existing?.security ?? "starttls") as SmtpSecurity;
  if (!SMTP_SECURITY.includes(security)) fail("security", "Unbekannte Verschlüsselung");

  const rawPort = data.port === undefined ? existing?.port : data.port;
  let port = DEFAULT_PORT[security] ?? DEFAULT_PORT.starttls;
  if (rawPort !== undefined && rawPort !== null && rawPort !== "") {
    port = typeof rawPort === "string" ? Number(rawPort) : (rawPort as number);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      fail("port", "Port muss zwischen 1 und 65535 liegen");
  }

  const username = text("username", existing?.username).trim();
  const password = text("password", existing?.password);

  const from = text("from", existing?.from).trim();
  if (used && !from) fail("from", "Absender ist erforderlich");
  else if (from && !isAddress(from)) fail("from", "Ungültige E-Mail-Adresse");

  const rawTo = data.to ?? existing?.to ?? [];
  const list = typeof rawTo === "string" ? rawTo.split(/[,;\s]+/) : rawTo;
  let to: string[] = [];
  if (!Array.isArray(list) || list.some((v) => typeof v !== "string")) fail("to", "Muss Text sein");
  else to = [...new Set((list as string[]).map((v) => v.trim()).filter(Boolean))];
  const invalid = to.find((v) => !isAddress(v));
  if (invalid !== undefined) fail("to", `Ungültige E-Mail-Adresse: ${invalid}`);
  else if (to.length > MAX_RECIPIENTS) fail("to", `Höchstens ${MAX_RECIPIENTS} Adressen`);
  else if (used && to.length === 0) fail("to", "Mindestens eine Adresse ist erforderlich");

  return { enabled, monthlyReport, host, port, security, username, password, from, to };
}

function buildPushover(
  data: Record<string, unknown>,
  existing: PushoverSettings | undefined,
  errors: FieldErrors,
): PushoverSettings {
  const { fail, text, flag } = reader("pushover", data, errors);
  const enabled = flag("enabled", existing?.enabled, true);
  const key = (name: "token" | "userKey", label: string) => {
    const value = text(name, existing?.[name]).trim();
    if (enabled && !value) fail(name, `${label} ist erforderlich`);
    else if (value && !/^[A-Za-z0-9]{30}$/.test(value))
      fail(name, `${label} besteht aus 30 Buchstaben und Ziffern`);
    return value;
  };
  return { enabled, token: key("token", "Token"), userKey: key("userKey", "Benutzerschlüssel") };
}
