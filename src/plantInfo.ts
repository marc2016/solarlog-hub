import { DateTime } from "luxon";
import { normaliseInverterName } from "./model.ts";
import type { BaseVars, JsValue } from "./parse/baseVars.ts";

export interface InverterFacts {
  name: string;
  type: string | null;
  /** Power of the connected modules in W. */
  power: number | null;
  /** Strings with a name of their own; `power` in W. */
  strings: { name: string; power: number | null }[];
}

/** What the Solar-Log knows about a plant. Texts were typed in by whoever installed it. */
export interface PlantInfo {
  /** Installed power in kWp. */
  peakPower: number | null;
  /** The described power in kWp, only when it differs from `peakPower`. */
  describedPower: number | null;
  modules: string | null;
  moduleCount: number | null;
  /** The number was calculated from the power and is not in the text. */
  moduleCountEstimated: boolean;
  /** Power of one module in W. */
  moduleWatts: number | null;
  inverterText: string | null;
  orientation: string | null;
  commissioning: string | null;
  /** yyyy-MM-dd, when `commissioning` is a full date. */
  commissionedOn: string | null;
  site: string | null;
  /** Model and firmware of the Solar-Log. */
  logger: string | null;
  inverters: InverterFacts[];
}

const text = (value: JsValue | undefined): string | null =>
  typeof value === "string" || typeof value === "number" ? String(value).trim() || null : null;
const positive = (value: JsValue | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
const list = (value: JsValue | undefined): JsValue[] => (Array.isArray(value) ? value : []);

export function plantInfoFromBaseVars(vars: BaseVars): PlantInfo {
  const watts = positive(vars.AnlagenKWP);
  const described = parsePower(text(vars.HPLeistung));
  const peakPower = watts === null ? described : watts / 1000;
  const differs = described !== null && peakPower !== null && Math.abs(described / peakPower - 1) > 0.001;
  const modules = text(vars.HPModul);
  const commissioning = text(vars.HPInbetrieb);
  const model = text(vars.SLTyp);
  const firmware = text(vars.Firmware);
  return {
    peakPower,
    describedPower: differs ? described : null,
    modules,
    ...moduleFacts(modules ?? "", peakPower),
    inverterText: text(vars.HPWR),
    orientation: text(vars.HPAusricht),
    commissioning,
    commissionedOn: parseDate(commissioning),
    site: text(vars.HPStandort),
    logger:
      [model && `Solar-Log ${model}`, firmware && `Firmware ${firmware}`].filter(Boolean).join(", ") || null,
    inverters: inverterFacts(vars),
  };
}

function inverterFacts(vars: BaseVars): InverterFacts[] {
  return list(vars.WRInfo).flatMap((entry, index) => {
    if (!Array.isArray(entry)) return [];
    const powers = list(entry[9]);
    return [
      {
        name: normaliseInverterName(text(entry[4]) ?? `WR ${index + 1}`),
        type: text(entry[0]),
        power: positive(entry[2]),
        strings: list(entry[6]).flatMap((value, i) => {
          const name = text(value);
          return name ? [{ name, power: positive(powers[i]) }] : [];
        }),
      },
    ];
  });
}

type ModuleFacts = Pick<PlantInfo, "moduleCount" | "moduleCountEstimated" | "moduleWatts">;

/** Number and power of the modules from a free text such as "ABC 2100, 225Wp_334 Module". */
export function moduleFacts(modules: string, peakPower: number | null): ModuleFacts {
  const none: ModuleFacts = { moduleCount: null, moduleCountEstimated: false, moduleWatts: null };
  const find = (pattern: RegExp) => [...new Set([...modules.matchAll(pattern)].map((m) => Number(m[1])))];
  const watts = find(/(?<![\d.,])(\d{2,3})\s*wp?(?![a-zäöü])/gi).filter(isModulePower);
  const counts = [
    ...new Set([
      ...find(/(?<![\d.,])(\d{1,6})\s*(?:stück|stk|st\.|(?:pv-?|solar-?)?modul)/gi),
      ...find(/^\s*(\d{1,6})\s*[x×*](?![a-z])/gi),
    ]),
  ];
  // Several kinds of modules: no single number would be right.
  if (watts.length > 1 || counts.length > 1) return none;

  const total = peakPower === null ? null : peakPower * 1000;
  const count = counts[0];
  if (count && (total === null || isModulePower(total / count)))
    return {
      moduleCount: count,
      moduleCountEstimated: false,
      moduleWatts: watts[0] ?? (total === null ? null : Math.round(total / count)),
    };

  // Type names mostly contain the power, such as "190M36V1" or "NU-180E1".
  const inType = find(/(?<![\d.,])(\d{3})(?![\d.,]*\d)/g).filter((n) => n >= 100 && n <= 750);
  const typeWatts = count === undefined && inType.length === 1 ? inType[0]! : null;
  const moduleWatts = watts[0] ?? typeWatts;
  if (moduleWatts === null) return none;
  const estimate = total === null ? 0 : Math.round(total / moduleWatts);
  return { moduleCount: estimate || null, moduleCountEstimated: estimate > 0, moduleWatts };
}

const isModulePower = (watts: number) => watts >= 50 && watts <= 800;

/** "75,15 kWp" -> 75.15 */
function parsePower(value: string | null): number | null {
  const match = /^\D*?(\d+(?:[.,]\d+)?)\s*kwp?/i.exec(value ?? "");
  return (match && Number(match[1]!.replace(",", "."))) || null;
}

/** "26. 6. 2010" -> "2010-06-26" */
function parseDate(value: string | null): string | null {
  const date = DateTime.fromFormat((value ?? "").replace(/\s/g, ""), "d.M.yyyy", { zone: "utc" });
  return date.isValid ? date.toISODate() : null;
}

/** The facts of every installation from its last import. */
export class PlantInfos {
  private readonly infos = new Map<string, PlantInfo>();

  get(id: string): PlantInfo | null {
    return this.infos.get(id) ?? null;
  }
  set(id: string, info: PlantInfo): void {
    this.infos.set(id, info);
  }
  delete(id: string): void {
    this.infos.delete(id);
  }
}
