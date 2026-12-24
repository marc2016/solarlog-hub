import { describe, expect, it } from "vitest";
import { searchByName } from "../web/src/search.ts";

const plants = ["Altes Scheunendach", "Scheune", "Müller Süd", "Mueller Nord", "Straße 5"].map((name) => ({
  name,
}));
const find = (query: string) => searchByName(plants, query).map((p) => p.name);

describe("searchByName", () => {
  it("lists everything in the given order without a query", () => {
    expect(find("  ")).toEqual(plants.map((p) => p.name));
  });

  it("puts names that begin with the query first", () => {
    expect(find("SCHEUNE")).toEqual(["Scheune", "Altes Scheunendach"]);
  });

  it("needs every word, in any order", () => {
    expect(find("süd müll")).toEqual(["Müller Süd"]);
    expect(find("scheune nord")).toEqual([]);
  });

  it("finds umlauts in every spelling", () => {
    expect(find("muller")).toEqual(["Müller Süd"]);
    expect(find("mueller")).toEqual(["Müller Süd", "Mueller Nord"]);
    expect(find("müller")).toEqual(["Müller Süd", "Mueller Nord"]);
    expect(find("mu\u0308ller")).toEqual(["Müller Süd", "Mueller Nord"]);
    expect(find("strasse")).toEqual(["Straße 5"]);
  });
});
