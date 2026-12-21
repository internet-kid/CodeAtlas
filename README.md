# CodeAtlas

[Website](https://codeatlas.internetkid.me/) · [Changelog](https://codeatlas.internetkid.me/#changelog)

CodeAtlas builds a local index of JavaScript and TypeScript projects. Find the code behind a task, trace imports, and give a coding assistant the relevant definitions within a token budget. Use the CLI, the JavaScript API, or the optional MCP server.

## Quick start

Use Node.js 24 or later. Install the [scoped CLI](https://www.npmjs.com/package/@internet-kid/codeatlas) in your JavaScript or TypeScript project. The unscoped npm package named `codeatlas` belongs to a different project.

```sh
npm install -D @internet-kid/codeatlas
npx codeatlas "rank search results"
```

With Yarn, use `yarn add -D @internet-kid/codeatlas` and `yarn codeatlas "rank search results"`.

With the CLI on your PATH, just describe the task from your project directory.

```sh
codeatlas "validate email before submitting a form"
```

The default command is `brief`. It refreshes the index automatically. It accepts a description, symbol or indexed file path, and returns code with locations, a confidence label and direct importers including test files when available. The default 1,500-token budget covers the whole response. Small budgets drop hints first. Quote descriptions that start with a command name, or use `codeatlas brief "search for users"`.

Use `--pick 2` to choose another ranked file when the answer shows alternatives. A runner-up within 15% of the leading score is marked ambiguous. Other labels reflect name matches and query coverage. These are heuristics, not probabilities. File imports do not prove that a particular symbol is used. `context` gives source alone, `search` returns the ranking, and `--mode hybrid` opts into local vectors.

To work with another project, put `--root` before the command.

```sh
npx codeatlas --root /path/to/app "validate email"
npx codeatlas --root /path/to/app search "where is email validated"
npx codeatlas --root /path/to/app search "authentication" --mode task
npx codeatlas --root /path/to/app context "remove archived alerts" --depth 2 --tokens 1500
npx codeatlas --root /path/to/app dependencies src/App.tsx --depth 3
npx codeatlas --root /path/to/app watch
```

## Packages in 0.5.0

| Package | Provides |
| --- | --- |
| `@internet-kid/codeatlas` | CLI, JavaScript API, index, task search, dependencies and context |
| `@internet-kid/codeatlas-mcp` | Optional stdio server for `codeatlas mcp` |
| `@internet-kid/codeatlas-embeddings` | Optional `codeatlas models` command, semantic and hybrid modes |

Only the CLI is published on npm. MCP and embeddings are optional source builds. To build local packages, clone the matching version and run the following commands.

```sh
git clone --branch v0.5.0 https://github.com/internet-kid/CodeAtlas.git
cd CodeAtlas
npm ci
npm run build
npm pack --workspaces --include-workspace-root
```

From your application directory, replace the path with the checkout location. Install either optional package independently alongside the CLI.

```sh
atlas=/absolute/path/to/CodeAtlas
npm install -D "$atlas/internet-kid-codeatlas-0.5.0.tgz"
npx --no-install codeatlas "validate email"
# Optional MCP server
npm install -D "$atlas/internet-kid-codeatlas-mcp-0.5.0.tgz"
# Optional local vectors
npm install -D "$atlas/internet-kid-codeatlas-embeddings-0.5.0.tgz"
npx --no-install codeatlas models
```

For development, `npm ci` links both workspaces. Run `npm test` to build and test them. Run `npm run test:packages` to check isolated tarball installs. The npm CLI install skips both workspaces. If upgrading an older checkout, rerun `npm ci` and `npm run build` to keep all features and the existing Codex command.

## Connect coding agents

After installing the CLI as a development dependency, run this once from the project root and open a fresh agent session.

```sh
npx --no-install codeatlas setup
```

Setup detects executables on PATH, project instruction files and local agent configuration directories. A directory can outlive an installation. Use `--dry-run` to see the proposed files or explicitly select agents.

| Agent | Project instructions |
| --- | --- |
| [Codex](https://developers.openai.com/codex/guides/agents-md/) | `AGENTS.md`, or a nonempty `AGENTS.override.md` when present |
| [Claude Code](https://code.claude.com/docs/en/memory) | `CLAUDE.md` |
| [Cursor](https://cursor.com/docs/context/rules) | `.cursor/rules/codeatlas.mdc` with `alwaysApply: true` |

```sh
npx --no-install codeatlas setup --dry-run
npx --no-install codeatlas setup --agents all
npx --no-install codeatlas setup --agents codex,claude
npx --no-install codeatlas setup --remove
```

Setup adds a marked block asking agents to run `codeatlas edit` for cross-file edits, skip it for known single-file edits and read only missing lines. Rerun setup to update older blocks. The agent decides whether to follow the instructions. Setup uses the CLI installed in the target project's node_modules, the built CLI inside the CodeAtlas checkout, or `codeatlas` on PATH. It leaves global configuration and existing MCP registrations alone. No model or MCP server is required.

Rerunning updates the managed block. Keep personal instructions outside the markers. Setup refuses a conflicting Cursor rule or malformed markers. Removal preserves other text and deletes generated instruction files if nothing else remains. Add `.codeatlas/` to your ignore rules before committing project changes. Review instruction files before sharing them with your team.

## Editing by task

```sh
codeatlas edit "allow changing the shopping cart quantity"
codeatlas edit "add checkout validation" --tokens 1200 --session checkout
```

The edit command is read-only with respect to source files. It ranks the task, resolves related imports through re-exports, collects declarations, imports, callers and uses of returned values, and looks for adjacent barrels, types, tests and component or route registries. A `possible` header marks a predicted companion. Verify these suggestions before editing. The default edit budget starts at 900 cl100k_base tokens. For a single focus file, it falls toward 360 as more selected lines overlap with earlier responses. Use `--tokens` to set a fixed ceiling. Use `--pick 2` for an alternative.

In 0.5.0, try `codeatlas edit "make order selection accessible"`. Task ranking uses nearby directory names to distinguish similar modules such as `orders/index.tsx` and `cart/index.tsx`. For supported UI requests, the index records JSX controls and ranks the files that implement the behavior. It looks for event bindings, related inputs and filtering callbacks, and follows simple prop forwarding across imports and named re-exports. It reserves space for different requested controls before adding alternatives. A different request in the same session can restore a previously shown handler.

These are static heuristics. Spread props, computed bindings and runtime wrappers can hide relationships. A `// Partial results` warning indicates missing roles or truncated blocks when the budget allows a warning. Verify surrounding code even when no warning appears. The first update rebuilds older indexes automatically.

For requests such as `codeatlas edit "cart panel and invoice panel actions"`, CodeAtlas looks for up to four distinct JSX views. When it can identify multiple views, it reserves space for each one. Short views can fit in full. Longer views contribute complete syntax blocks, including handlers and JSX controls. Follow-ups can repeat a small amount of surrounding syntax to keep a changed tag or method readable. A coverage heuristic flags missing high-priority blocks with `// Partial results` when space permits. If the views are ambiguous or the budget cannot accommodate a block from each file, the regular reference search is available as a fallback.

Rerun `codeatlas setup` to update existing agent instructions. Codex, Claude Code and Cursor are prompted to use `codeatlas edit "short task" --auto-daemon`. It reuses the project daemon or starts a detached worker on demand. A new worker receives the first edit over its private parent channel and answers from the index it just opened. Later requests refresh the index. An automatically started daemon stops after five idle minutes. On Unix, a denied socket listen (EPERM or EACCES) switches the worker to private files under `.codeatlas/`. The child keeps its sandbox restrictions. If neither transport works, automatic mode runs the same query in the CLI. Set `CODEATLAS_DAEMON=0` to skip automatic startup or `CODEATLAS_TRACE=1` to print the chosen transport to stderr. Ordinary `edit` stays standalone.

Keep `.codeatlas/` out of version control. The file transport writes query and response text to a worker-specific directory (0700) using unique files (0600) and atomic rename. It removes messages after exchange and removes the worker directory on normal shutdown. Abrupt termination can leave files behind. Clients ignore stale worker heartbeats. Use only trusted worktrees.

To verify reuse, issue two requests in the same project with tracing enabled. The second successful response should have the same worker ID and a higher sequence number. Diagnostics go to stderr, leaving source output unchanged.

```sh
CODEATLAS_TRACE=1 codeatlas edit "cart validation" --auto-daemon
CODEATLAS_TRACE=1 codeatlas edit "checkout form" --auto-daemon
```

For manual control, keep one terminal running `codeatlas daemon` in the project directory. In another terminal run `codeatlas edit "add checkout validation" --daemon`. Ctrl+C stops the process. This opt-in process keeps the tokenizer and TypeScript language service in memory and checks for changes on each request. The first request initializes the program. It uses local IPC. On Unix, keep the project path short enough for the socket and restrict write access to the owner of `.codeatlas`. Ordinary CLI usage needs no background service.

## Multi-file work

```sh
codeatlas "refactor useSession across consumers"
codeatlas "fix useSession" --session issue-12
codeatlas refs src/hooks/useSession.ts useSession
codeatlas changes
codeatlas changes origin/main
```

Descriptions select lookup, fix or refactor. Use `--intent` to override. Lookup keeps the fast index path. Fix and refactor use the TypeScript language service for a matched symbol, with wider consumer windows for refactors. Names such as `useSession` guide ranking. The source headers show the actual line ranges. A limited budget may omit uses. `--compact` also drops confident lookup hints. The `--depth` setting applies to lookup expansion.

The language service follows the indexed import targets, including local aliases and re-exports. It runs on demand and is invalidated on index changes. It does not load external library declarations or plugins. Dynamic runtime references can be missed. `refs` distinguishes import, re-export and use lines. Use `--line` to choose between declarations with the same name.

For successive fix and refactor queries, reuse a unique `--session` value to suppress previously returned unchanged lines. CodeAtlas stores up to 8,000 fingerprints per session in the local cache. With `edit --auto-daemon`, the CLI automatically uses `CODEX_THREAD_ID` when available. An explicit `--session` takes precedence. Run plain `edit` without either flag for a full response, for example after context compaction. Use a fresh session value for an unrelated conversation.

Editing sessions fingerprint each line with its neighbors. An insertion can shift a block without causing the entire block to reappear. Changed lines and adjacent boundaries in the selected ranges become eligible again. Repeated windows also use their position. Ordinary `brief` sessions invalidate the entire file on change.

For natural-language edits, CodeAtlas gives a 25% ranking bonus to previously returned files whose contents have since changed among the first ten candidates. This includes changes from other processes. Explicit paths, identifiers and numbered selections keep their priority. Repeat queries require stronger matches before including speculative alternatives. The session cache contains hashed file identifiers, request hashes, content hashes and line fingerprints. It does not store raw code in the session file.

`changes` compares the working tree with HEAD or the given commit. It includes staged and unstaged edits and untracked indexed files. It reports changed ranges, overlapping symbols and transitive importers in the current file graph. Deleted symbols and broken imports may have no remaining edges. This file-level estimate is separate from TypeScript references.

## Choosing a search mode

| Mode | Use it for | How it works |
| --- | --- | --- |
| `auto` | Everyday CLI and MCP queries | Uses task search for phrases and symbol search for single words or paths |
| `symbol` | Known names and paths | Matches declarations, paths, exports and imports |
| `task` | Descriptions of changes | Uses weighted BM25 over names, code and comments with path boosts, English and Russian concepts and import graph evidence |
| `semantic` | Questions phrased differently from the code | Compares local embeddings using cosine similarity |
| `hybrid` | Combining semantic and keyword matches | Combines BM25, import graph and E5 rankings with weighted reciprocal rank fusion, then reranks by identifier matches |

`search` returns ranked candidates. For task and vector queries, adaptive context can expand a nested callback to its enclosing function or short React hook. It skips long imported definitions with weak query overlap and compares the token cost of separate sections with a whole small file including location headers. `--no-adaptive` disables these decisions. Symbol queries include matching declarations and fall back to matching files when there are no declarations. Task search needs shared terms or known synonyms. Vector search can return a nearest match even when similarity is low.

### Context and dependencies

- `context --depth 0` keeps the original matches. The default depth of 1 adds directly referenced definitions. A depth of 2 follows one more level. Named re-exports and wildcard re-exports do not consume symbol depth. Aliases appear in headers such as `// basket.ts:4 (as useCart)`.
- Adaptive context skips overlapping ranges and combines neighboring declarations separated only by whitespace when they fit. For long sections, it can show the declaration line and a window around the best matching line. The first section may be truncated. Use `--no-adaptive` or `adaptive: false` to disable merging and focused windows.
- `dependencies` traverses local imports breadth-first. It returns each file once with its shortest distance, counting barrel files such as index.ts. By default it follows all levels. Cycles never bring the starting file back into the results.
- `impact` lists direct and transitive importers. It estimates impact at the file level.
- Budgets use cl100k_base. Other tokenizers may produce different counts.

## Index and cache

Each command refreshes the index. CodeAtlas checks device, inode, size, mtime and ctime against SQLite. If metadata changes, it reads the source and compares its hash to decide whether to parse it again. The index caches module resolution probes. A change to the indexed file set or a probed path, including inherited configuration files, invalidates the cache. Unchanged maps can load without importing TypeScript. It verifies source hashes before returning code. Watch mode batches file events. Press Ctrl+C to stop it.

Add `.codeatlas/` to the target project's `.gitignore`. The directory holds `index.db`, `project-map.json`, `symbols.json`, `dependencies.json` and `architecture.md`. Semantic search adds `vectors.db`. The index contains terms from source and comments. Keep it private. After stopping all processes, you can remove the generated index files and rebuild them. Keep downloaded models separately if you want to avoid downloading them again.

## JavaScript API

```js
import { CodeAtlas } from "./dist/index.js";

const atlas = CodeAtlas.open({ root: process.cwd() });
const edit = await atlas.edit({ query: "add checkout validation" });
const brief = await atlas.brief({ query: "remove account" });
const results = atlas.search("remove account", "task");
const source = atlas.getContext({
  query: "remove account", mode: "task", depth: 2, maxTokens: 1500
});
const imports = atlas.dependencies("src/index.ts", 3);

// Refresh after editing the project.
atlas.update();
console.log(atlas.updateStats); // files, read, parsed, removed
```

Pass a dedicated `cacheDir` to `CodeAtlas.open` to keep the index outside the project. Give each project a separate cache directory.

## Local embeddings

With the embeddings workspace built, download the pinned multilingual-e5-small q8 model with curl. The files take about 130 MiB under `.codeatlas/models/embedding`. Search runs offline. If you launch from another directory, set `CODEATLAS_MODEL` to the absolute model directory in your shell or MCP configuration.

```sh
npm run models
node dist/cli.js --root /path/to/app search "switch languages" --mode semantic
node dist/cli.js --root /path/to/app context "delete notifications" --mode hybrid --depth 2 --tokens 800
```

```js
const rows = await atlas.searchSemantic("cancel a subscription", "semantic");
const context = await atlas.getSemanticContext({
  query: "where are payments processed", mode: "hybrid", maxTokens: 800
});
console.log(atlas.embeddingStats);
```

CodeAtlas embeds a symbol's name, path and selected terms from comments and code. The cache key combines model metadata with the description. The first query embeds every distinct description. Later queries reuse unchanged vectors. The asynchronous API defaults to hybrid search. CLI and MCP users select vector modes explicitly. The default auto mode does not load a model.

## Codex and MCP

After building the MCP workspace, register the server from the CodeAtlas checkout. Skip registration if the server is already configured. The model path is optional and only needed for semantic and hybrid queries.

```sh
codex mcp add codeatlas --env CODEATLAS_MODEL="$PWD/.codeatlas/models/embedding" --env CODEATLAS_CACHE_BASE="$PWD/.codeatlas/workspaces" -- "$(command -v node)" "$PWD/dist/cli.js" mcp
codex mcp get codeatlas
```

The server uses the client's working directory and starts indexing on the first tool call. `CODEATLAS_CACHE_BASE` keeps each project's cache in a separate directory. In a new project session, ask Codex to call `codeatlas.context` in auto mode. To unregister the server, run `codex mcp remove codeatlas`. See the [Codex MCP guide](https://developers.openai.com/codex/mcp/).

Other stdio clients can use an explicit project root.

```json
{
  "mcpServers": {
    "codeatlas": {
      "command": "node",
      "args": ["/path/to/CodeAtlas/dist/cli.js", "--root", "/path/to/app", "mcp"]
    }
  }
}
```

The server exposes `brief`, `map`, `search`, `dependencies`, `impact` and `context`. Search and context accept `mode`. Dependencies and context accept `depth`. Use trusted projects and clients. Clients may forward snippets to external providers. Exclude sensitive files before indexing.

## Benchmarks

```sh
npm run benchmark
npm run benchmark:project -- infra /path/to/Infra/ui
npm run benchmark:project -- conduit /path/to/react-redux-realworld-example-app
npm run benchmark:project -- redux /path/to/redux-essentials-example-app
```

The first command creates a six-file React fixture, refreshes the index twice and asks for CartSummary with a 4,000-token budget. It checks for CartSummary, Props, useBasket and Money. The cold and warm counters cover indexing only.

| Input | Tokens | Definitions found |
| --- | ---: | ---: |
| All source files joined with two newlines | 415 | 4/4 |
| Original 0.1.0 archive, historical result | 227 | 1/4 |
| Current adaptive context | 181 | 4/4 |

The project benchmark creates a temporary external index. For each [task](test/tasks.json), it compares one known target file against the complete returned context including headers and dependencies. It uses task mode with adaptation disabled, depth 2 and a budget of 2,000 cl100k_base tokens. Both markers must occur in excerpts from the target file. A missed task suppresses the aggregate savings figure.

| Project and revision | Hits | Full files | Context | Savings |
| --- | ---: | ---: | ---: | ---: |
| Infra/ui 4b466c7, local checkout required | 8/8 | 1,679 | 1,436 | 14.5% |
| [Conduit](https://github.com/gothinkster/react-redux-realworld-example-app/tree/ee72eba4056392c95a27bc48d385d3f54ba38a18) | 5/5 | 2,362 | 1,245 | 47.3% |
| [Redux Essentials](https://github.com/reduxjs/redux-essentials-example-app/tree/0d6135aa4889c0495a79c9edcd282e93abc73fcc) | 5/5 | 909 | 874 | 3.9% |
| Total | 18/18 | 4,950 | 3,555 | 28.2% |

The English queries reproduced the original retrieval totals. Earlier versions of these tasks informed ranking adjustments. Eight contexts were longer than their target files and one was the same length. Extracting EditProfileSettings from Profile.js accounted for 835 tokens saved. These figures measure retrieval only. See the [local model study](BENCHMARK.md) and [Codex editing study](CODEX-BENCHMARK.md) for separate measurements.

## Limitations

CodeAtlas indexes TS, JS, TSX, JSX, CJS, MJS, CTS and MTS. It supports root tsconfig.json or jsconfig.json, first-level project references within the root, relative paths and literal imports. It skips symbolic links, common build folders, node_modules and ignored paths. Computed paths, bundler plugins and some CommonJS exports remain unresolved. Shadowed names can cause false matches. Namespace imports appear in the file graph but do not expand into individual definitions. Large-repository scan performance remains unmeasured.

## Project website

The React and UI SDK site uses a separate dependency tree. From a full Git checkout with tags, run the following commands.

```sh
git fetch --tags
npm --prefix website ci
npm run site
```

`npm run site:build` type-checks and generates a static site in `website/dist`. The changelog reads `vX.Y.Z` tags at build time. Use an annotated tag with a title and one change per line. Entries without notes fall back to commit subjects. Dates come from the tagged commits. An untagged package version appears as a preview. Restart the dev server or rebuild after tagging.

Run `npm --prefix website exec -- playwright install chromium --only-shell` and `npm run site:test` for browser checks. Set `CHROMIUM_PATH` to use an existing Chromium executable.

### Publishing the changelog

[GitHub Actions](https://github.com/internet-kid/CodeAtlas/actions/workflows/pages.yml) deploys the site from `master` on website changes, version tag pushes and GitHub release publication. The Pages build fetches all tags and excludes untagged previews. Only the static output of `website/dist` is published.

After merging the release commit and updating the package versions, tag that commit. Replace the example version and notes below with the actual changes.

```sh
git tag -a v0.5.0 -m "Release title" -m "- First change
- Second change"
git push origin refs/tags/v0.5.0
```

The tag message is the source of the changelog. Editing the description of a GitHub Release does not change it. For a manual rebuild, select **Run workflow** on `master`. To reproduce the public build locally, run `CODEATLAS_RELEASES_ONLY=1 npm run site:build` with a full clone.
