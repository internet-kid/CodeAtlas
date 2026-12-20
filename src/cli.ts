#!/usr/bin/env node
import { Command, Option } from "commander";
import { loadAddon } from "./addons.js";
import type { CodeAtlas } from "./index.js";

import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { createHash } from "node:crypto";

const program = new Command()
  .name("codeatlas")
  .version("0.2.0")
  .description("Search JS/TS projects and extract code within a token budget")
  .option("--root <dir>", "project directory", process.cwd());
let core: typeof CodeAtlas;
program.hook("preAction", async (_, cmd) => {
  if (cmd.name() !== "models") core = (await import("./index.js")).CodeAtlas;
});
const open = () => core.open({ root: program.opts().root });
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));
for (const cmd of ["init", "update"])
  program
    .command(cmd)
    .description("Refresh .codeatlas index")
    .action(() => {
      print({ files: open().map().length });
    });
program
  .command("map")
  .description("List exports and local imports")
  .action(() => print(open().map()));
const modeOption = () =>
  new Option("--mode <mode>", "query interpretation")
    .choices(["auto", "symbol", "task", "semantic", "hybrid"])
    .default("auto");
program
  .command("search <query>")
  .description("Rank files and symbols by name or task")
  .addOption(modeOption())
  .action(async (q, opts) => {
    const atlas = open();
    print(
      opts.mode === "semantic" || opts.mode === "hybrid"
        ? (await atlas.searchSemantic(q, opts.mode))
            .slice(0, 20)
            .map((row) => ({ ...row, hits: row.hits.slice(0, 5) }))
        : atlas.search(q, opts.mode),
    );
  });
program
  .command("dependencies <file>")
  .description("Trace imports by distance")
  .option("--depth <count>", "maximum import distance", Number)
  .action((file, opts) => print(open().dependencies(file, opts.depth)));
program
  .command("impact <file>")
  .description("Find transitive importers")
  .action((f) => print(open().impact(f)));
program
  .command("context <query>")
  .description("Print focused source with paths and line numbers")
  .addOption(modeOption())
  .option("--depth <count>", "symbol dependency depth", Number, 1)
  .option("--tokens <count>", "cl100k_base budget", "4000")
  .option("--no-adaptive", "keep separate snippets and truncate from the start")
  .action(async (query, options) => {
    const atlas = open();
    const args = {
      query,
      mode: options.mode,
      depth: options.depth,
      maxTokens: Number(options.tokens),
      adaptive: options.adaptive,
    };
    process.stdout.write(
      options.mode === "semantic" || options.mode === "hybrid"
        ? await atlas.getSemanticContext(args)
        : atlas.getContext(args),
    );
  });
program
  .command("watch")
  .description("Refresh the index after edits")
  .action(async () => {
    const { excluded } = await import("./parser.js");
    const { watch } = await import("chokidar");
    const atlas = open();
    const watcher = watch(atlas.root, {
      ignoreInitial: true,
      followSymlinks: false,
      ignored: (p) =>
        path
          .relative(atlas.root, p)
          .split(path.sep)
          .some((part) => excluded.includes(part)),
    });
    let timer: NodeJS.Timeout;
    function refresh() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          print({ files: atlas.update() });
        } catch (err) {
          console.error(err);
        }
      }, 150);
    }
    watcher.on("ready", refresh).on("all", refresh);
  });
program
  .command("models")
  .description("Download E5 weights for the optional embeddings package")
  .action(async () => {
    const { downloadModel } = await loadAddon("embeddings");
    await downloadModel();
  });
program
  .command("mcp")
  .description("Start the optional MCP server on stdio")
  .action(async () => {
    const { serve } = await loadAddon("mcp");
    // Codex starts stdio servers in the active workspace. Never index a
    // default home directory just because the client discovers tools.
    await serve(() => {
      const root = fs.realpathSync(program.opts().root);
      if (
        root === path.parse(root).root ||
        root === fs.realpathSync(os.homedir())
      )
        throw Error("Open a project directory before using CodeAtlas");
      const base = process.env.CODEATLAS_CACHE_BASE;
      const cacheDir = base
        ? path.join(base, createHash("sha256").update(root).digest("hex"))
        : undefined;
      return core.open({ root, cacheDir });
    });
  });
try {
  await program.parseAsync();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
