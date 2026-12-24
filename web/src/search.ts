/** Lower case without accents, once as `ü` = `u` and once as `ü` = `ue`. */
function spellings(text: string): string[] {
  const lower = text.normalize("NFC").toLowerCase().replaceAll("ß", "ss");
  const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");
  return [plain(lower), plain(lower.replace(/[äöü]/g, "$&e"))];
}

/** Items whose name contains every word of the query; names that begin with the query come first. */
export function searchByName<T extends { name: string }>(items: T[], query: string): T[] {
  const text = query.trim();
  if (!text) return items;
  const whole = spellings(text);
  const words = text.split(/\s+/).map(spellings);
  const found = items
    .map((item) => ({ item, names: spellings(item.name) }))
    .filter(({ names }) => words.every((word) => names.some((n) => word.some((w) => n.includes(w)))));
  const begins = ({ names }: { names: string[] }) => names.some((n) => whole.some((q) => n.startsWith(q)));
  return [...found.filter(begins), ...found.filter((f) => !begins(f))].map((f) => f.item);
}
