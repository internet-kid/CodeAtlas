import { russianAliases } from "../dist/locales/ru.js";
import { reactProject } from "./react.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { getEncoding } from "js-tiktoken";
import { CodeAtlas } from "../dist/index.js";

function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, src) => fs.writeFileSync(path.join(root, file), src);
  fs.mkdirSync(path.join(root, "src"));
  write(".gitignore", "private.js\n");
  write("private.js", "export const hidden = 1");
  write(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } },
    }),
  );
  write(
    "src/auth.ts",
    "import './barrel'\nexport function useAuth(){return 'Hello 🌎'}\nexport const unrelated = 42",
  );
  write("src/barrel.ts", "export {useAuth} from './auth.js'");
  write(
    "app.tsx",
    "import {useAuth} from '@/barrel'\nexport const App=()=> <div>{useAuth()}</div>",
  );
  write("load.js", "const load=()=>import('./app')");
  return { root, write };
}
test("aliases, re-exports, dynamic imports, cycles and ignore rules", (t) => {
  const { root } = project(t);
  const atlas = CodeAtlas.open({ root });
  assert.equal(atlas.map().length, 4);
  assert.deepEqual(atlas.impact("src/auth.ts"), [
    "src/barrel.ts",
    "app.tsx",
    "load.js",
  ]);
  assert.equal(atlas.search("useAuth")[0].file, "src/auth.ts");
  assert.deepEqual(atlas.search("hidden"), []);
  assert.throws(() => atlas.impact("../other.js"));
});
test("updates remove stale symbols and dependencies", (t) => {
  const { root, write } = project(t);
  const atlas = CodeAtlas.open({ root });
  write("src/auth.ts", "export class Account {login(){}}");
  assert.throws(() => atlas.getContext({ query: "useAuth" }));
  atlas.update();
  assert.equal(atlas.search("login")[0].hits[0].name, "login");
  fs.unlinkSync(path.join(root, "src/auth.ts"));
  atlas.update();
  const reopened = CodeAtlas.open({ root });
  assert.deepEqual(reopened.search("login"), []);
  assert.deepEqual(
    reopened.map().find((e) => e.file === "src/barrel.ts").dependencies,
    [],
  );
});
test("context respects budget and symbol boundaries", (t) => {
  const { root } = project(t);
  const atlas = CodeAtlas.open({ root });
  const encoding = getEncoding("cl100k_base");
  for (const maxTokens of [1, 12, 17, 20, 22, 25, 40]) {
    const result = atlas.getContext({ query: "useAuth", maxTokens });
    assert.ok(encoding.encode(result).length <= maxTokens);
    assert.ok(!result.includes("�"));
  }
  const full = atlas.getContext({ query: "useAuth" });
  assert.match(full, /Hello/);
  assert.doesNotMatch(full, /unrelated/);
  assert.throws(() => atlas.getContext({ query: "test", maxTokens: -1 }));
});
test("CLI supports explicit root", (t) => {
  const { root } = project(t);
  const result = execFileSync(process.execPath, [
    "dist/cli.js",
    "--root",
    root,
    "impact",
    "app.tsx",
  ]);
  assert.deepEqual(JSON.parse(result), ["load.js"]);
});
test("MCP stdio lists tools and returns source", async (t) => {
  const { root } = project(t);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["dist/cli.js", "--root", root, "mcp"],
    }),
  );
  try {
    assert.deepEqual(
      (await client.listTools()).tools.map((t) => t.name).sort(),
      ["context", "dependencies", "impact", "map", "search"],
    );
    const result = await client.callTool({
      name: "context",
      arguments: { query: "useAuth" },
    });
    assert.match(result.content[0].text, /Hello/);
    const deps = await client.callTool({
      name: "dependencies",
      arguments: { file: "app.tsx", depth: 2 },
    });
    assert.deepEqual(JSON.parse(deps.content[0].text), [
      { file: "src/barrel.ts", depth: 1 },
      { file: "src/auth.ts", depth: 2 },
    ]);
    const task = await client.callTool({
      name: "context",
      arguments: { query: "authentication", mode: "task", depth: 0 },
    });
    assert.match(task.content[0].text, /Hello/);
  } finally {
    await client.close();
  }
});

test("React context follows aliases and default imports, excluding consumers and transitive dependencies", (t) => {
  const { root, write } = project(t);
  const sources = reactProject(root);
  const atlas = CodeAtlas.open({ root });
  const context = atlas.getContext({ query: "CartSummary" });
  assert.ok(context.includes("basket.ts:4 (as useCart)"));
  assert.ok(context.includes("Money.tsx:1 (as Price)"));
  for (const name of [
    "function CartSummary",
    "function Money",
    "function useBasket",
    "type Props",
  ])
    assert.equal(context.split(name).length, 2);
  assert.doesNotMatch(
    context,
    /CartIcon|CartDrawer|Checkout|itemCount|createContext/,
  );
  write("basket.ts", sources["basket.ts"].replace("subtotal", "total"));
  assert.throws(
    () => atlas.getContext({ query: "CartSummary" }),
    /Source changed/,
  );
});

test("persistent index skips unchanged sources and re-resolves imports", (t) => {
  const { root, write } = project(t);
  const atlas = CodeAtlas.open({ root });
  assert.equal(atlas.updateStats.parsed, 4);
  const reopened = CodeAtlas.open({ root });
  assert.deepEqual(reopened.updateStats, {
    files: 4,
    read: 0,
    parsed: 0,
    removed: 0,
  });
  write("tsconfig.json", "{}");
  reopened.update();
  assert.equal(reopened.updateStats.read, 0);
  assert.deepEqual(reopened.impact("src/barrel.ts"), ["src/auth.ts"]);
  write("load.js", "const edit=()=>import('./app')");
  fs.utimesSync(path.join(root, "load.js"), 1, 1);
  reopened.update();
  assert.equal(reopened.updateStats.parsed, 1);
  assert.equal(reopened.search("edit")[0].file, "load.js");
});

test("context omits overlapping methods and fits smaller dependencies after large ones", (t) => {
  const { root, write } = project(t);
  write("widget.ts", "export class Widget {\n  renderWidget(){return 1}\n}");
  write("large.ts", "export const large = [" + "1,".repeat(500) + "]");
  write("small.ts", "export const small = 1");
  write(
    "view.ts",
    "import {large} from './large'\nimport {small} from './small'\nexport const view = [large, small]",
  );
  const atlas = CodeAtlas.open({ root });
  assert.equal(
    atlas.getContext({ query: "Widget" }).split("renderWidget").length,
    2,
  );
  const result = atlas.getContext({ query: "view", maxTokens: 60 });
  assert.match(result, /const small/);
  assert.doesNotMatch(result, /const large/);
});

test("task ranking handles Russian, synonyms, comments and nested callbacks", (t) => {
  const { root, write } = project(t);
  write(
    "settings.tsx",
    `export function Preferences(){
  const handleRemoveAccount = () => fetch("/profile", { method:"DELETE" });
  return <button onClick={handleRemoveAccount}>Delete</button>;
 }`,
  );
  write("notes.ts", "// delete account\nexport const theme = 'dark'");
  const atlas = CodeAtlas.open({ root });
  for (const query of [
    "Delete account",
    "erase user",
    "remove account",
    russianAliases.delete.split(" ")[1] +
      " " +
      russianAliases.account.split(" ")[1],
  ]) {
    assert.equal(atlas.search(query)[0].hits[0].name, "handleRemoveAccount");
    assert.match(atlas.getContext({ query }), /method:"DELETE"/);
  }
  assert.equal(atlas.search("erase", "task")[0].file, "settings.tsx");
  assert.deepEqual(atlas.search("erase", "symbol"), []);
  assert.deepEqual(atlas.search("noSuchTopic unknownThing"), []);
  assert.throws(() => atlas.search("  "));
});

test("symbol depth, cyclic reexports, renamed default and tsconfig project references", (t) => {
  const { root, write } = project(t);
  write(
    "tsconfig.json",
    JSON.stringify({
      files: [],
      references: [{ path: "./tsconfig.app.json" }],
    }),
  );
  write(
    "tsconfig.app.json",
    JSON.stringify({
      compilerOptions: { paths: { "@/*": ["./src/*"] } },
      include: ["**/*.ts", "**/*.tsx"],
    }),
  );
  write(
    "view.tsx",
    "import {lookup as load} from '@/entry'\nexport const Dashboard=()=>load()",
  );
  write("src/entry.ts", "export * from './bridge'");
  write(
    "src/bridge.ts",
    "export * from './entry'\nexport {default as lookup} from './service'",
  );
  write(
    "src/service.ts",
    "import {client} from './transport'\nexport default function request(){return client()}",
  );
  write(
    "src/transport.ts",
    "import {lookup} from './entry'\nexport const client=()=>lookup",
  );
  const a = CodeAtlas.open({ root });
  assert.deepEqual(
    a.dependencies("view.tsx"),
    ["entry", "bridge", "service", "transport"].map((name, i) => ({
      file: "src/" + name + ".ts",
      depth: i + 1,
    })),
  );
  assert.deepEqual(a.dependencies("view.tsx", 0), []);
  assert.throws(() => a.dependencies("missing.ts"));
  assert.throws(() => a.dependencies("view.tsx", -1));
  const context = (depth) => a.getContext({ query: "Dashboard", depth });
  assert.doesNotMatch(context(0), /function request/);
  assert.match(context(1), /function request/);
  assert.doesNotMatch(context(1), /const client/);
  assert.match(context(2), /const client/);
  assert.equal(context(2), context(20));
  assert.throws(() => context(-1));
  const cli = (...args) =>
    execFileSync(process.execPath, ["dist/cli.js", "--root", root, ...args], {
      encoding: "utf8",
    });
  assert.deepEqual(
    JSON.parse(cli("dependencies", "view.tsx", "--depth", "2")),
    a.dependencies("view.tsx", 2),
  );
  assert.equal(cli("context", "Dashboard", "--depth", "2"), context(2));
});

test("read-only target and persistent cached task metadata", (t) => {
  const { root } = project(t);
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-cache-"));
  t.after(() => fs.rmSync(cacheDir, { recursive: true, force: true }));
  const a = CodeAtlas.open({ root, cacheDir });
  const b = CodeAtlas.open({ root, cacheDir });
  assert.equal(b.updateStats.read, 0);
  assert.equal(b.search("authentication", "task")[0].file, "src/auth.ts");
  assert.deepEqual(a.search("auth login"), b.search("auth login"));
  assert.ok(!fs.existsSync(path.join(root, ".codeatlas")));
});

test("adaptive context packs neighbours and focuses on a match beyond the cutoff", (t) => {
  const { root, write } = project(t);
  write(
    "compact.ts",
    "const limit = 3;\n\nexport const readLimit = () => limit;",
  );
  write(
    "large.ts",
    [
      "export function processOrder(){",
      ...Array.from({ length: 80 }, (_, i) => "  log(" + i + ");"),
      "  return refundTransaction();",
      "}",
    ].join("\n"),
  );
  const atlas = CodeAtlas.open({ root });
  const merged = atlas.getContext({ query: "readLimit" });
  assert.match(merged, /const limit = 3/);
  assert.equal(merged.match(/compact.ts:/g).length, 1);
  const separate = atlas.getContext({ query: "readLimit", adaptive: false });
  assert.equal(separate.match(/compact.ts:/g).length, 2);
  const args = { query: "refund transaction", maxTokens: 60 };
  const focused = atlas.getContext(args);
  assert.match(focused, /processOrder/);
  assert.match(focused, /refundTransaction/);
  assert.doesNotMatch(
    atlas.getContext({ ...args, adaptive: false }),
    /refundTransaction/,
  );
  assert.ok(getEncoding("cl100k_base").encode(focused).length <= 60);
});

test(
  "local multilingual vectors, persistent reuse and incremental changes",
  {
    skip: !fs.existsSync(
      process.env.CODEATLAS_MODEL ?? ".codeatlas/models/embedding",
    ),
  },
  async (t) => {
    const { root, write } = project(t);
    write("animals.ts", "export function feedCat(){return 'kitten food'}");
    write("finance.ts", "export function sumInvoice(){return 42}");
    const atlas = CodeAtlas.open({ root });
    const rows = await atlas.searchSemantic("food for a kitten", "semantic");
    assert.equal(rows[0].file, "animals.ts");
    assert.ok(atlas.embeddingStats.embedded >= 2);
    const next = CodeAtlas.open({ root });
    const context = await next.getSemanticContext({
      query: "feed cat",
      maxTokens: 45,
    });
    assert.match(context, /feedCat/);
    assert.equal(next.embeddingStats.embedded, 0);
    assert.ok(next.embeddingStats.cached >= 2);
    write("animals.ts", "export function feedDog(){return 'dog food'}");
    next.update();
    const updated = await next.searchSemantic("dog food");
    assert.equal(updated[0].hits[0].name, "feedDog");
    assert.equal(next.embeddingStats.embedded, 1);
    await assert.rejects(next.searchSemantic("  "), /Empty query/);
  },
);

test("Codex stdio uses cwd, lazy indexing and a separate cache per workspace", async (t) => {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-mcp-"));
  t.after(() => fs.rmSync(cache, { recursive: true, force: true }));
  for (const name of ["Alpha", "Beta"]) {
    const { root, write } = project(t);
    write("marker.ts", "export const workspace" + name + "=true");
    const client = new Client({ name: "codex-test", version: "1" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.resolve("dist/cli.js"), "mcp"],
        cwd: root,
        env: { CODEATLAS_CACHE_BASE: cache },
      }),
    );
    try {
      const tools = (await client.listTools()).tools;
      assert.ok(
        tools.every(
          (tool) =>
            tool.annotations?.readOnlyHint &&
            tool.annotations.openWorldHint === false,
        ),
      );
      assert.equal(fs.readdirSync(cache).length, name === "Alpha" ? 0 : 1);
      const context = async () =>
        (
          await client.callTool({
            name: "context",
            arguments: { query: "workspace" },
          })
        ).content[0].text;
      assert.match(await context(), new RegExp("workspace" + name));
      write("marker.ts", "export const workspaceEdited=true");
      assert.match(await context(), /workspaceEdited/);
      assert.equal(fs.existsSync(path.join(root, ".codeatlas")), false);
    } finally {
      await client.close();
    }
  }
  assert.equal(fs.readdirSync(cache).length, 2);
});
