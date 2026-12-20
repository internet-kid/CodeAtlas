import { russianAliases, russianStopWords } from "./locales/ru.js";
// Canonical concepts for common product and programming terms. Unknown
// vocabulary still participates through project-specific words and IDF.
const groups = [
  "auth authentication authorization login signin authenticate",
  "logout signout",
  "register registration signup",
  "account user",
  "profile",
  "password",
  "email",
  "valid validate validation verify check",
  "error failed failure exception",
  "create add new",
  "edit update change",
  "delete remove destroy erase trash",
  "save persist",
  "search find lookup",
  "filter",
  "sort order",
  "send submit",
  "form",
  "fetch request",
  "response",
  "loading loader spinner pending",
  "page pagination paginated",
  "limit",
  "button",
  "icon",
  "dialog modal popup",
  "drawer sidebar",
  "channel",
  "input",
  "notification alert",
  "archived archive",
  "settings preferences",
  "cart basket",
  "payment pay checkout",
  "price cost",
  "file",
  "size",
  "upload",
  "download",
  "comment",
  "article post",
  "message",
  "websocket ws socket",
  "subscribe subscription",
  "debounce delay",
  "event",
  "date",
  "time",
  "theme",
  "dark",
  "light",
  "language locale",
  "route router routing",
  "navigation navbar",
  "token",
  "refresh reload",
  "cache",
  "image picture",
  "sound audio",
  "list",
];
const concepts = new Map<string, string>();
const stems: [string, string][] = [];
for (const group of groups) {
  const [key, ...aliases] = group.split(" ");
  for (const word of [key, ...aliases, ...russianAliases[key].split(" ")]) {
    concepts.set(word, key);
    if (/^\p{Script=Cyrillic}/u.test(word)) stems.push([word, key]);
  }
}
stems.sort((a, b) => b[0].length - a[0].length);
const stop = new Set([
  ...russianStopWords.split(" "),
  ..."a an and the of to on from for in is with how where when do does can fix implement handle use get set function const return export default react component ts tsx js jsx src".split(
    " ",
  ),
]);
function normalize(word: string) {
  if (concepts.has(word)) return concepts.get(word)!;
  if (/^\p{Script=Cyrillic}/u.test(word))
    return stems.find(([prefix]) => word.startsWith(prefix))?.[1] ?? word;
  const singular = word.replace(/ies$/, "y").replace(/([^s])s$/, "$1");
  return concepts.get(singular) ?? singular;
}
export function terms(text: string) {
  const words =
    text
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  return [
    ...new Set(
      words.filter((w) => w.length > 1 && !stop.has(w)).map(normalize),
    ),
  ];
}

type Document = {
  file: string;
  symbols: {
    kind: string;
    name: string;
    line: number;
    end: number;
    keywords: string[];
    comments: string[];
  }[];
};
export function taskSearch(entries: Document[], query: string) {
  const keys = terms(query);
  if (!keys.length) return [];
  const frequency = new Map<string, number>();
  const docs = entries.map((e) => {
    const path = new Set(terms(e.file));
    const words = new Set(path);
    for (const s of e.symbols) for (const k of s.keywords) words.add(k);
    for (const k of keys)
      if (words.has(k)) frequency.set(k, (frequency.get(k) ?? 0) + 1);
    return { e, path };
  });
  const weights = keys.map((k) =>
    Math.log(1 + (entries.length + 1) / ((frequency.get(k) ?? 0) + 1)),
  );
  return docs
    .map(({ e, path }) => {
      const hits = e.symbols
        .map(({ name, line, end, keywords, comments, kind }) => {
          const title = new Set(terms(name));
          let score = 0,
            matched = 0;
          keys.forEach((k, i) => {
            const strength = title.has(k)
              ? 6
              : keywords.includes(k)
                ? 2
                : comments.includes(k)
                  ? 0.8
                  : 0;
            if (strength) matched++;
            score += weights[i] * (strength + (path.has(k) ? 1 : 0));
          });
          // Prefer implementations over constants and types mentioning the same words.
          const factor =
            ["interface", "typealias"].includes(kind) || /^[A-Z_]+$/.test(name)
              ? 0.55
              : 1;
          return {
            name,
            line,
            end,
            score: matched
              ? (score * matched * factor) /
                Math.pow(1 + (end - line) / 40, 0.28)
              : 0,
          };
        })
        .filter((h) => h.score > 0)
        .sort((a, b) => b.score - a.score);
      return { file: e.file, hits, score: hits[0]?.score ?? 0 };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}
