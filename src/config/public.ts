import { getDriver } from "../database/registry.ts";
import type { EmailSettings, Notifications, PushoverSettings } from "./notifications.ts";
import type { DatabaseConfig, Installation } from "./schema.ts";

/** Installation as returned by the API: no password, only whether one is set. */
export type PublicInstallation = Omit<Installation, "source"> & {
  source:
    | { type: "ftp"; host: string; port: number; username: string; directory: string; passwordSet: boolean }
    | { type: "local"; directory: string }
    | { type: "http"; url: string };
};

/** Database as returned by the API: secrets only as the keys that are set. */
export type PublicDatabase = DatabaseConfig & { secretsSet: string[] };

/** Recipients as returned by the API. */
export interface PublicNotifications {
  email: (Omit<EmailSettings, "password"> & { passwordSet: boolean }) | null;
  pushover: (Omit<PushoverSettings, "token" | "userKey"> & { tokenSet: boolean; userKeySet: boolean }) | null;
}

export function publicNotifications({ email, pushover }: Notifications): PublicNotifications {
  const withoutPassword = (e: EmailSettings) => {
    const { password, ...rest } = e;
    return { ...rest, passwordSet: password !== "" };
  };
  return {
    email: email ? withoutPassword(email) : null,
    pushover: pushover
      ? {
          enabled: pushover.enabled,
          tokenSet: pushover.token !== "",
          userKeySet: pushover.userKey !== "",
        }
      : null,
  };
}

export function publicInstallation(i: Installation): PublicInstallation {
  if (i.source.type === "ftp") {
    const { password, ...rest } = i.source;
    return { ...i, source: { ...rest, passwordSet: password !== "" } };
  }
  return { ...i, source: { ...i.source } };
}

export function publicDatabase(d: DatabaseConfig): PublicDatabase {
  const settings: Record<string, string> = {};
  const secretsSet: string[] = [];
  for (const { key, kind } of getDriver(d.type).fields) {
    const value = d.settings[key] ?? "";
    if (kind !== "secret") settings[key] = value;
    else if (value) secretsSet.push(key);
  }
  return { ...d, settings, secretsSet };
}
