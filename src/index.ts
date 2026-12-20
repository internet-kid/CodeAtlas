import { loadAddon } from "./addons.js";
type VectorMode = "semantic" | "hybrid";
import { terms as queryTerms, taskSearch } from "./task.js";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { parse, files, resolver } from "./parser.js";
import { Tiktoken } from "js-tiktoken/lite";
import encoding from "js-tiktoken/ranks/cl100k_base";

type Entry = ReturnType<typeof parse> & {
  file: string;
  hash: string;
  stamp: string;
  targets: Record<string, string>;
  dependencies: string[];
};
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
type SearchMode = "auto" | "task" | "symbol";
function isTask(query: string, mode: SearchMode) {
  return mode === "task" || (mode === "auto" && /\s/u.test(query.trim()));
}
const schemaVersion = "v5";
let encoder: Tiktoken | undefined;

export class CodeAtlas {
  private entries: Entry[] = [];
  private stats = { files: 0, read: 0, parsed: 0, removed: 0 };
  get updateStats() {
    return { ...this.stats };
  }
  private constructor(
    readonly root: string,
    private readonly cacheDir: string,
  ) {}
  static open({
    root = process.cwd(),
    cacheDir = path.join(root, ".codeatlas"),
  } = {}) {
    const atlas = new CodeAtlas(fs.realpathSync(root), path.resolve(cacheDir));
    atlas.update();
    return atlas;
  }
  update() {
    const dir = this.cacheDir;
    fs.mkdirSync(dir, { recursive: true });
    if (fs.lstatSync(dir).isSymbolicLink())
      throw Error("Unsafe index directory");
    const names = files(this.root);
    const resolve = resolver(this.root, names);
    const db = new DatabaseSync(path.join(dir, "index.db"));
    try {
      db.exec(
        "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS entries(file TEXT PRIMARY KEY, data TEXT NOT NULL); BEGIN IMMEDIATE",
      );
      const previous = new Map(
        db
          .prepare("SELECT data FROM entries")
          .all()
          .map((row) => {
            const e = JSON.parse(String(row.data)) as Entry;
            return [e.file, e];
          }),
      );
      const save = db.prepare("INSERT OR REPLACE INTO entries VALUES (?,?)");
      const stats = { files: names.length, read: 0, parsed: 0, removed: 0 };
      let changed = false;
      const next = names.map((file) => {
        const filename = path.join(this.root, file);
        const stat = fs.lstatSync(filename, { bigint: true });
        if (!stat.isFile()) throw Error("Path changed, refresh index");
        const stamp = [
          schemaVersion,
          stat.dev,
          stat.ino,
          stat.size,
          stat.mtimeNs,
          stat.ctimeNs,
        ].join(":");
        const old = previous.get(file);
        previous.delete(file);
        let parsed: ReturnType<typeof parse>;
        let hash = old?.hash ?? "";
        if (old?.forwards && old.stamp === stamp) parsed = old;
        else {
          const source = fs.readFileSync(filename, "utf8");
          stats.read++;
          hash = digest(source);
          if (
            !old?.forwards ||
            !old.stamp?.startsWith(schemaVersion + ":") ||
            old.hash !== hash
          ) {
            stats.parsed++;
            parsed = parse(file, source);
          } else parsed = old;
        }
        // Re-resolve even cached imports: a file or tsconfig may have changed.
        const targets = resolve(file, parsed.imports);
        const dependencies = [
          ...new Set<string>(Object.values(targets)),
        ].sort();
        const entry: Entry = {
          ...parsed,
          file,
          hash,
          stamp,
          targets,
          dependencies,
        };
        if (
          !old ||
          old.stamp !== stamp ||
          JSON.stringify(old.targets) !== JSON.stringify(targets)
        ) {
          changed = true;
          save.run(file, JSON.stringify(entry));
        }
        return entry;
      });
      const remove = db.prepare("DELETE FROM entries WHERE file=?");
      for (const file of previous.keys()) remove.run(file);
      db.exec("COMMIT");
      this.entries = next;
      this.stats = { ...stats, removed: previous.size };
      if (
        !changed &&
        !previous.size &&
        [
          "project-map.json",
          "dependencies.json",
          "symbols.json",
          "architecture.md",
        ].every((name) => fs.existsSync(path.join(dir, name)))
      )
        return next.length;
      const write = (name: string, value: unknown) => {
        const tmp = path.join(dir, randomUUID() + ".tmp");
        fs.writeFileSync(
          tmp,
          typeof value === "string"
            ? value
            : JSON.stringify(value, null, 2) + "\n",
        );
        fs.renameSync(tmp, path.join(dir, name));
      };
      write("project-map.json", this.map());
      write(
        "dependencies.json",
        Object.fromEntries(next.map((e) => [e.file, e.dependencies])),
      );
      write(
        "symbols.json",
        Object.fromEntries(next.map((e) => [e.file, e.symbols])),
      );
      write(
        "architecture.md",
        [
          "# CodeAtlas",
          "",
          ...next.map(
            (e) => "- " + e.file + " → " + (e.dependencies.join(", ") || "—"),
          ),
          "",
        ].join("\n"),
      );
      return next.length;
    } finally {
      db.close();
    }
  }
  map() {
    return this.entries.map(({ file, exports, dependencies }) => ({
      file,
      exports,
      dependencies,
    }));
  }
  private fileKey(file: string) {
    const key = path
      .relative(this.root, path.resolve(this.root, file))
      .split(path.sep)
      .join("/");
    if (!this.entries.some((e) => e.file === key))
      throw Error("File not indexed: " + file);
    return key;
  }
  dependencies(file: string, depth = Infinity) {
    if (depth !== Infinity && (!Number.isSafeInteger(depth) || depth < 0))
      throw Error("Invalid depth");
    const graph = new Map(this.entries.map((e) => [e.file, e.dependencies]));
    const queue = [{ file: this.fileKey(file), depth: 0 }];
    const seen = new Set([queue[0].file]);
    for (const node of queue) {
      if (node.depth >= depth) break;
      for (const dep of graph.get(node.file) ?? []) {
        if (seen.has(dep)) continue;
        seen.add(dep);
        queue.push({ file: dep, depth: node.depth + 1 });
      }
    }
    return queue.slice(1);
  }
  impact(file: string) {
    const key = this.fileKey(file);
    const reverse = new Map<string, string[]>();
    for (const e of this.entries)
      for (const dep of e.dependencies) {
        if (!reverse.has(dep)) reverse.set(dep, []);
        reverse.get(dep)!.push(e.file);
      }
    const seen = new Set([key]);
    for (const name of seen)
      for (const parent of reverse.get(name) ?? []) seen.add(parent);
    return [...seen].slice(1);
  }
  search(query: string, mode: SearchMode = "auto") {
    const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}_$]+/gu))];
    if (!terms.length) throw Error("Empty query");
    if (isTask(query, mode)) return taskSearch(this.entries, query);
    const score = (s: string) =>
      terms.reduce(
        (sum, t) =>
          sum +
          (s.toLowerCase() === t ? 5 : s.toLowerCase().includes(t) ? 1 : 0),
        0,
      );
    return this.entries
      .map((e) => {
        const hits = e.symbols
          .filter((s) => s.kind !== "nested")
          .map((s) => ({
            name: s.name,
            line: s.line,
            end: s.end,
            score: score(s.name),
          }))
          .filter((s) => s.score)
          .sort((a, b) => b.score - a.score);
        return {
          file: e.file,
          score:
            3 * (hits[0]?.score ?? 0) +
            2 * score(e.file) +
            score(e.exports.join(" ")) +
            score(e.imports.join(" ")),
          hits,
        };
      })
      .filter((r) => r.score)
      .sort((a, b) => b.score - a.score);
  }
  private vectorStats = {
    queryTokens: 0,
    passageTokens: 0,
    embedded: 0,
    cached: 0,
  };
  get embeddingStats() {
    return { ...this.vectorStats };
  }
  async searchSemantic(query: string, mode: VectorMode = "hybrid") {
    const snapshot = this.entries;
    const stats = { queryTokens: 0, passageTokens: 0, embedded: 0, cached: 0 };
    const { rank } = await loadAddon("embeddings");
    const rows: ReturnType<CodeAtlas["search"]> = await rank(
      snapshot,
      mode === "hybrid" ? taskSearch(snapshot, query) : [],
      query,
      mode,
      this.cacheDir,
      stats,
    );
    this.vectorStats = stats;
    if (this.entries !== snapshot)
      throw Error("Index changed during retrieval, retry");
    return rows;
  }
  async getSemanticContext({
    query,
    mode = "hybrid",
    ...options
  }: {
    query: string;
    mode?: VectorMode;
    depth?: number;
    maxTokens?: number;
    adaptive?: boolean;
  }) {
    const rows = await this.searchSemantic(query, mode);
    return this.renderContext({ query, ...options, mode: "task" }, rows);
  }
  getContext(options: {
    query: string;
    mode?: SearchMode;
    depth?: number;
    maxTokens?: number;
    adaptive?: boolean;
  }) {
    return this.renderContext(options);
  }
  private renderContext(
    {
      query,
      maxTokens = 4000,
      depth = 1,
      mode = "auto",
      adaptive = true,
    }: {
      query: string;
      maxTokens?: number;
      depth?: number;
      mode?: SearchMode;
      adaptive?: boolean;
    },
    rows?: ReturnType<CodeAtlas["search"]>,
  ) {
    if (!Number.isSafeInteger(maxTokens) || maxTokens < 1)
      throw Error("Expected positive token budget");
    if (!Number.isSafeInteger(depth) || depth < 0) throw Error("Invalid depth");
    const tokenizer = (encoder ??= new Tiktoken(encoding));
    const encode = (s: string) => tokenizer.encode(s, [], []);
    let output = "";
    const indexed = new Map(this.entries.map((e) => [e.file, e]));
    const sections = this.contextSections(query, indexed, depth, mode, rows);
    const sources = new Map<string, string[]>();
    let used = 0;
    const packed = new Set<(typeof sections)[number]>();
    const keys = new Set(queryTerms(query));
    for (const section of sections) {
      if (packed.has(section)) continue;
      packed.add(section);
      const { file, alias } = section;
      let { line, end } = section;
      if (used >= maxTokens) break;
      let header =
        (output ? "\n\n" : "") +
        "// " +
        file +
        ":" +
        line +
        (alias ? " (as " + alias + ")" : "") +
        "\n";
      if (used + encode(header).length >= maxTokens) continue;
      let lines = sources.get(file);
      if (!lines) {
        const filename = path.join(this.root, file);
        if (fs.realpathSync(filename) !== filename)
          throw Error("Path changed, refresh index");
        const source = fs.readFileSync(filename, "utf8");
        if (digest(source) !== indexed.get(file)?.hash)
          throw Error("Source changed, refresh index");
        lines = source.split("\n");
        sources.set(file, lines);
      }
      // Merge neighbouring declarations only across whitespace. Never let a
      // dependency displace the main hit or hide a renamed import.
      if (adaptive && !alias && Number.isFinite(end)) {
        const nearby = sections.filter(
          (s) => s.file === file && !s.alias && s !== section && !packed.has(s),
        );
        for (const other of nearby.sort(
          (a, b) => Math.abs(a.line - line) - Math.abs(b.line - line),
        )) {
          const gap = lines.slice(
            Math.min(end, other.end),
            Math.max(line, other.line) - 1,
          );
          if (gap.length > 3 || gap.some((l) => l.trim())) continue;
          const start = Math.min(line, other.line),
            stop = Math.max(end, other.end);
          const merged =
            (output ? "\n\n" : "") + "// " + file + ":" + start + "\n";
          if (
            encode(output + merged + lines.slice(start - 1, stop).join("\n"))
              .length <= maxTokens
          ) {
            line = start;
            end = stop;
            header = merged;
            packed.add(other);
          }
        }
      }
      const candidate = output + header + lines.slice(line - 1, end).join("\n");
      const tokens = encode(candidate);
      if (tokens.length > maxTokens) {
        // Preserve the signature and the best matching window when an
        // implementation is larger than the remaining budget.
        if (adaptive && end - line > 5) {
          let best = -1,
            score = 0;
          for (let i = line; i < Math.min(end, lines.length); i++) {
            const n = queryTerms(lines[i]).filter((k) => keys.has(k)).length;
            if (n > score) {
              best = i;
              score = n;
            }
          }
          if (best > line + 1) {
            let focused = "";
            for (let radius = 0; radius <= 16; radius++) {
              const start = Math.max(line, best - radius);
              const snippet =
                output +
                header +
                lines[line - 1] +
                "\n// … " +
                file +
                ":" +
                (start + 1) +
                "\n" +
                lines.slice(start, Math.min(end, best + radius + 1)).join("\n");
              if (encode(snippet).length > maxTokens) break;
              focused = snippet;
            }
            if (focused) {
              output = focused;
              used = encode(output).length;
              continue;
            }
          }
        }
        if (output) continue;
        let count = maxTokens;
        while (count > 0) {
          const clipped = tokenizer
            .decode(tokens.slice(0, count))
            .replace(/�+$/u, "");
          if (encode(clipped).length <= maxTokens) return clipped;
          count--;
        }
        return output;
      }
      used = tokens.length;
      output = candidate;
    }
    return output;
  }

  private contextSections(
    query: string,
    indexed: Map<string, Entry>,
    depth: number,
    mode: SearchMode,
    rows = this.search(query, mode),
  ) {
    type SymbolInfo = Entry["symbols"][number];
    type Section = { file: string; line: number; end: number; alias?: string };
    const sections: Section[] = [];
    const queue: { entry: Entry; symbol: SymbolInfo; level: number }[] = [];
    const seen = new Set<SymbolInfo>();
    const ranges = new Map<string, Section[]>();
    function add(
      entry: Entry,
      symbol: SymbolInfo,
      level: number,
      alias?: string,
    ) {
      if (seen.has(symbol)) return;
      seen.add(symbol);
      queue.push({ entry, symbol, level });
      const { line, end } = symbol;
      const existing = ranges.get(entry.file) ?? [];
      if (existing.some((s) => line <= s.end && s.line <= end)) return;
      const section = { file: entry.file, line, end, alias };
      existing.push(section);
      ranges.set(entry.file, existing);
      sections.push(section);
    }
    const task = isTask(query, mode);
    const matches = rows
      .flatMap((row) => row.hits.map((hit) => ({ file: row.file, ...hit })))
      .sort((a, b) => b.score - a.score);
    for (const hit of matches) {
      if (task && queue.length) break;
      const entry = indexed.get(hit.file)!;
      const symbol = entry.symbols.find(
        (s) => s.name === hit.name && s.line === hit.line,
      )!;
      add(entry, symbol, 0);
    }
    if (!matches.length)
      for (const row of rows)
        sections.push({ file: row.file, line: 1, end: Infinity });
    for (const { entry, symbol, level } of queue) {
      if (level >= depth) break;
      const refs = new Set(symbol.references);
      for (const binding of entry.bindings) {
        if (!refs.has(binding.local)) continue;
        const dep = indexed.get(entry.targets[binding.spec]);
        if (!dep) continue;
        for (const target of resolveExport(indexed, dep, binding.imported)) {
          add(
            target.entry,
            target.symbol,
            level + 1,
            binding.local !== target.symbol.name ? binding.local : undefined,
          );
        }
      }
      for (const s of entry.symbols)
        if (s.kind !== "method" && s.kind !== "nested" && refs.has(s.name))
          add(entry, s, level + 1);
    }
    return sections;
  }
}

// Re-exports are transparent to symbol depth. Track (module, export) pairs
// separately because a cycle can revisit a file through a different alias.
function resolveExport(index: Map<string, Entry>, entry: Entry, name: string) {
  const pending = [{ entry, name }];
  const visited = new Set<string>();
  const result: { entry: Entry; symbol: Entry["symbols"][number] }[] = [];
  for (const { entry, name } of pending) {
    const key = entry.file + "\0" + name;
    if (visited.has(key)) continue;
    visited.add(key);
    const explicit = entry.forwards.filter((f) => f.name === name);
    const local = name === "default" ? entry.defaultName : name;
    function follow(original: string, spec?: string) {
      const imported = spec
        ? undefined
        : entry.bindings.find((b) => b.local === original);
      const source = spec ?? imported?.spec;
      if (source) {
        const dep = index.get(entry.targets[source]);
        if (dep)
          pending.push({ entry: dep, name: imported?.imported ?? original });
      } else {
        for (const symbol of entry.symbols)
          if (
            symbol.kind !== "method" &&
            symbol.kind !== "nested" &&
            symbol.name === original
          )
            result.push({ entry, symbol });
      }
    }
    if (explicit.length) for (const f of explicit) follow(f.original, f.spec);
    else if (local && entry.exports.includes(name)) follow(local);
    else if (name !== "default")
      for (const f of entry.forwards) if (f.name === "*") follow(name, f.spec);
  }
  return result;
}
