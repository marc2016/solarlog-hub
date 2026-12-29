import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { registerPlantInfoRoutes } from "../src/http/routes/plantInfo.ts";
import { runImport } from "../src/import/runImport.ts";
import { parseBaseVars } from "../src/parse/baseVars.ts";
import { moduleFacts, type PlantInfo, PlantInfos, plantInfoFromBaseVars } from "../src/plantInfo.ts";
import { LocalSource } from "../src/source/local.ts";
import { importResult, silentLogger, startTestApp } from "./appHelpers.ts";
import { ROOT_DIR } from "./helpers.ts";
import { memoryConfig } from "./memoryDatabase.ts";

const read = async (dir: string) =>
  plantInfoFromBaseVars(
    parseBaseVars(await new LocalSource(join(ROOT_DIR, "tests", dir)).read("base_vars.js")),
  );

describe("facts from base_vars.js", () => {
  test("described plant", async () => {
    const info = await read("groups");
    expect(info).toMatchObject({
      peakPower: 103.76,
      describedPower: 104.29,
      modules: "Suisse Soleil OKTOLON 190M36V1",
      moduleCount: 546,
      moduleCountEstimated: true,
      moduleWatts: 190,
      orientation: "20 Grad Süd - Südöstlich",
      commissionedOn: "2010-06-26",
      logger: "Solar-Log 1000, Firmware 3.6.0 Build 99",
    });
    expect(info.inverters).toHaveLength(15);
    // Operator and address belong to a person, not to the plant.
    expect(JSON.stringify(info)).not.toMatch(/@|Gbr/);
  });

  test("empty description", async () => {
    const info = await read("pdc_test");
    expect(info).toMatchObject({ peakPower: 78.36, modules: null, moduleCount: null, commissionedOn: null });
    expect(info.inverters[0]).toEqual({ name: "WR 01", type: "PAC7", power: 7800, strings: [] });
  });

  test("strings with names and power", () => {
    const info = plantInfoFromBaseVars(
      parseBaseVars(`var WRInfo=new Array(1)
WRInfo[0]=new Array("Kostal","11",10800,1,"WR11Nord",3)
WRInfo[0][6]=new Array("3 x 12 Module","","1 x 12 Module")
WRInfo[0][9]=new Array(8100,0,2700)`),
    );
    expect(info.inverters[0]!.strings).toEqual([
      { name: "3 x 12 Module", power: 8100 },
      { name: "1 x 12 Module", power: 2700 },
    ]);
  });

  test("power and date only as text", () => {
    const vars = { HPLeistung: "ca. 9,9 kWp", HPInbetrieb: "Juni 2010" };
    expect(plantInfoFromBaseVars(vars)).toMatchObject({
      peakPower: 9.9,
      describedPower: null,
      commissioning: "Juni 2010",
      commissionedOn: null,
      inverters: [],
    });
  });

  test("a file without any of it", () => {
    expect(plantInfoFromBaseVars({})).toMatchObject({ peakPower: null, moduleCount: null, inverters: [] });
  });
});

describe("modules", () => {
  // text, kWp, number, estimated, W
  test.each([
    ["ABC 2100, 225Wp_334 Module", 75.15, 334, false, 225],
    ["42 x Sharp NU-180E1", 7.56, 42, false, 180],
    ["40 Stück Solarworld", 9.2, 40, false, 230],
    ["Sharp ND-175E1", 17.5, 100, true, 175],
    ["Trina 400 W", 10, 25, true, 400],
    ["Trina 400 W", null, null, false, 400],
    ["60 Zellen, 1650 x 992 mm", 10, null, false, null],
    ["100 x 225 Wp, 50 x 230 Wp", 34, null, false, null],
    ["225 Module", 900, null, false, null], // 4 kW per module cannot be
    ["", 10, null, false, null],
  ])("%s", (text, kwp, moduleCount, moduleCountEstimated, moduleWatts) => {
    expect(moduleFacts(text, kwp)).toEqual({ moduleCount, moduleCountEstimated, moduleWatts });
  });
});

test("an import passes the facts on", async () => {
  let info: PlantInfo | undefined;
  const installation = {
    id: "i1",
    name: "Dach",
    enabled: true,
    intervalSeconds: 600,
    source: { type: "local" as const, directory: join(ROOT_DIR, "tests/assets") },
  };
  await runImport(installation, [memoryConfig("plant-info").config], {
    zone: "Europe/Berlin",
    logger: silentLogger,
    onPlantInfo: (i) => (info = i),
  });
  expect(info).toMatchObject({ peakPower: 10, modules: "example module", commissionedOn: "2010-01-01" });
});

test("API", async () => {
  const infos = new PlantInfos();
  const t = await startTestApp(
    async () => importResult(),
    (app, store) => registerPlantInfoRoutes(app, store, infos),
  );
  try {
    const { id } = await t.store.createInstallation({
      name: "Dach",
      source: { type: "local", directory: "/x" },
    });
    const get = (i: string) => t.api({ method: "GET", url: `/api/installations/${i}/plant-info` });
    expect((await get(id)).json()).toEqual({ info: null });
    const info = await read("groups");
    infos.set(id, info);
    expect((await get(id)).json()).toEqual({ info });
    expect((await get("nope")).statusCode).toBe(404);
    expect((await t.app.inject({ url: `/api/installations/${id}/plant-info` })).statusCode).toBe(401);
    await t.store.deleteInstallation(id);
    expect(infos.get(id)).toBeNull();
  } finally {
    await t.close();
  }
});
