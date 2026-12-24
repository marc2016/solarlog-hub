import { expect, test } from "@playwright/test";
import { FakeApi } from "./fakeApi.ts";

const TEXT = "Wechselrichter WR 1 liefert nichts, während die anderen Strom erzeugen.";

test("active warnings appear in the overview, at the plant and on the warnings page", async ({ page }) => {
  const api = new FakeApi();
  const roof = api.addInstallation({ name: "Dach" });
  const barn = api.addInstallation({ name: "Scheune" });
  api.alerts.alerts = [
    {
      installationId: roof.id,
      installation: "Dach",
      kind: "inverter",
      text: TEXT,
      since: "2024-06-21T10:00:00.000Z",
    },
  ];
  api.alerts.deliveryErrors = { email: "E-Mail wurde nicht angenommen: Login" };
  await api.install(page);
  const warnings = page.getByRole("region", { name: "Aktuelle Warnungen" });
  await page.goto("/");
  await expect(warnings).toContainText(`Dach: ${TEXT}`);
  await page.goto(`/installations/${roof.id}`);
  await expect(warnings).toContainText(TEXT);
  await page.goto(`/installations/${barn.id}`);
  await expect(page.getByRole("heading", { name: "Scheune" })).toBeVisible();
  await expect(warnings).toHaveCount(0);
  await page.getByRole("link", { name: "Warnungen" }).click();
  await expect(warnings).toContainText("21.06.2024, 12:00");
  await expect(page.getByText(/Letzter Versand fehlgeschlagen/)).toBeVisible();
});

test("set up e-mail and Pushover and send test messages", async ({ page }) => {
  const api = new FakeApi();
  api.on("POST /api/notifications/test", (_route, body) =>
    (body as { channel: string }).channel === "email"
      ? { ok: true, message: "Testnachricht verschickt" }
      : { ok: false, error: "Pushover meldet: application token is invalid" },
  );
  api.on("PUT /api/notifications", () => ({
    email: {
      enabled: true,
      host: "smtp.example.org",
      port: 465,
      security: "tls",
      username: "ich",
      passwordSet: true,
      from: "hub@example.org",
      to: ["a@example.org", "b@example.org"],
    },
    pushover: { enabled: true, tokenSet: true, userKeySet: true },
  }));
  await api.install(page);
  await page.goto("/alerts");
  await expect(page.getByText("Zurzeit gibt es keine Warnungen.")).toBeVisible();
  await page.getByLabel("Warnungen per E-Mail schicken").check();
  await page.getByLabel("Empfänger", { exact: true }).fill("a@example.org, b@example.org");
  await page.getByLabel("Absender").fill("hub@example.org");
  await page.getByLabel("Mailserver (SMTP)").fill("smtp.example.org");
  await page.getByLabel("Verschlüsselung").selectOption("TLS");
  await expect(page.getByLabel("Port")).toHaveValue("465");
  await page.getByLabel("Benutzer", { exact: true }).fill("ich");
  await page.getByLabel("Passwort").fill("geheim");
  await page.getByRole("button", { name: "Testnachricht senden" }).click();
  await expect(page.getByText("Testnachricht verschickt")).toBeVisible();

  await page.getByLabel("Warnungen über Pushover schicken").check();
  await page.getByLabel(/Benutzerschlüssel/).fill("u");
  await page.getByLabel(/Token der Anwendung/).fill("t");
  await page.getByRole("button", { name: "Testnachricht senden" }).last().click();
  await expect(page.getByText("application token is invalid")).toBeVisible();

  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Gespeichert.")).toBeVisible();
  await expect(page.getByText("•••••••• gespeichert")).toHaveCount(3);
  expect(api.calls.find((c) => c.method === "PUT")?.body).toEqual({
    email: {
      enabled: true,
      host: "smtp.example.org",
      port: "465",
      security: "tls",
      username: "ich",
      password: "geheim",
      from: "hub@example.org",
      to: "a@example.org, b@example.org",
    },
    pushover: { enabled: true, userKey: "u", token: "t" },
  });
});

test("warning settings of a plant: off for observed ones until chosen", async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);
  await page.goto("/installations/new");
  const box = page.getByLabel("Bei starken Abweichungen warnen");
  await expect(box).toBeChecked();
  await page.getByLabel(/Fremde Anlage/).check();
  await expect(box).not.toBeChecked();
  await box.check();
  await page.getByLabel(/Schwelle/).fill("40");
  await page.getByLabel("Name", { exact: true }).fill("Nachbar");
  await page.getByRole("button", { name: "Anlage anlegen" }).click();
  await expect.poll(() => api.count("POST", "/api/installations")).toBe(1);
  expect(api.calls.find((c) => c.method === "POST")?.body).toMatchObject({
    alerts: { enabled: true, threshold: "40" },
  });
});
