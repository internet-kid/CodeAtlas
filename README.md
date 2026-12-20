# CodeAtlas

[Website](https://internet-kid.github.io/CodeAtlas/) · [Changelog](https://internet-kid.github.io/CodeAtlas/#changelog)

CodeAtlas builds a local index of JavaScript and TypeScript projects. Find the code behind a task, trace imports, and give a coding assistant the relevant definitions within a token budget. Use the CLI, the JavaScript API, or the optional MCP server.

## Quick start

Use Node.js 24 or later. Run these commands from a checkout of this repository. The unscoped npm package named `codeatlas` belongs to a different project.

```sh
npm ci --workspaces=false
npm run build:cli
node dist/cli.js init
node dist/cli.js map
node dist/cli.js search getContext
node dist/cli.js context getContext --tokens 500
node dist/cli.js impact src/parser.ts
```

To work with another project, put `--root` before the command.

```sh
node dist/cli.js --root /path/to/app update
node dist/cli.js --root /path/to/app search "where is email validated"
node dist/cli.js --root /path/to/app search "authentication" --mode task
node dist/cli.js --root /path/to/app context "remove archived alerts" --depth 2 --tokens 1500
node dist/cli.js --root /path/to/app dependencies src/App.tsx --depth 3
node dist/cli.js --root /path/to/app watch
```

## Packages in 0.2.0

| Package | Provides |
| --- | --- |
| `@internet-kid/codeatlas` | CLI, JavaScript API, index, task search, dependencies and context |
| `@internet-kid/codeatlas-mcp` | Optional stdio server for `codeatlas mcp` |
| `@internet-kid/codeatlas-embeddings` | Optional `codeatlas models` command, semantic and hybrid modes |

Use local tarballs until the scoped packages are published. To build all three from this checkout, run the following commands with npm.

```sh
npm ci
npm run build
npm pack --workspaces --include-workspace-root
```

From your application directory, replace the path with the checkout location. Install either optional package independently alongside the CLI.

```sh
atlas=/absolute/path/to/CodeAtlas
npm install -D "$atlas/internet-kid-codeatlas-0.2.0.tgz"
npx --no-install codeatlas init
# Optional MCP server
npm install -D "$atlas/internet-kid-codeatlas-mcp-0.2.0.tgz"
# Optional local vectors
npm install -D "$atlas/internet-kid-codeatlas-embeddings-0.2.0.tgz"
npx --no-install codeatlas models
```

For development, `npm ci` links both workspaces. Run `npm test` to build and test them. Run `npm run test:packages` to check isolated tarball installs. The CLI-only checkout above skips both workspaces. If upgrading a 0.1 checkout, rerun `npm ci` and `npm run build` to keep all features and the existing Codex command.

## Choosing a search mode

| Mode | Use it for | How it works |
| --- | --- | --- |
| `auto` | Everyday CLI and MCP queries | Uses task search for phrases and symbol search for single words or paths |
| `symbol` | Known names and paths | Matches declarations, paths, exports and imports |
| `task` | Descriptions of changes | Splits identifiers, matches English and Russian terms and ranks results using term rarity, names, paths, source and comments |
| `semantic` | Questions phrased differently from the code | Compares local embeddings using cosine similarity |
| `hybrid` | Combining semantic and keyword matches | Adds up to 0.25 to the similarity score based on the normalized task score |

`search` returns ranked candidates. For task and vector queries, `context` expands the highest-ranked definition, which may be a nested callback. Symbol queries include matching declarations and fall back to matching files when there are no declarations. Task search needs shared terms or known synonyms. Vector search can return a nearest match even when similarity is low.

### Context and dependencies

- `context --depth 0` keeps the original matches. The default depth of 1 adds directly referenced definitions. A depth of 2 follows one more level. Named re-exports and wildcard re-exports do not consume symbol depth. Aliases appear in headers such as `// basket.ts:4 (as useCart)`.
- Adaptive context skips overlapping ranges and combines neighboring declarations separated only by whitespace when they fit. For long sections, it can show the declaration line and a window around the best matching line. The first section may be truncated. Use `--no-adaptive` or `adaptive: false` to disable merging and focused windows.
- `dependencies` traverses local imports breadth-first. It returns each file once with its shortest distance, counting barrel files such as index.ts. By default it follows all levels. Cycles never bring the starting file back into the results.
- `impact` lists direct and transitive importers. It estimates impact at the file level.
- Budgets use cl100k_base. Other tokenizers may produce different counts.

## Index and cache

Each command refreshes the index. CodeAtlas checks device, inode, size, mtime and ctime against SQLite. If metadata changes, it reads the source and compares its hash to decide whether to parse it again. It resolves imports on each refresh to account for deleted files and configuration changes. It verifies source hashes before returning code. Watch mode batches file events. Press Ctrl+C to stop it.

Add `.codeatlas/` to the target project's `.gitignore`. The directory holds `index.db`, `project-map.json`, `symbols.json`, `dependencies.json` and `architecture.md`. Semantic search adds `vectors.db`. The index contains terms from source and comments. Keep it private. After stopping all processes, you can remove the generated index files and rebuild them. Keep downloaded models separately if you want to avoid downloading them again.

## JavaScript API

```js
import { CodeAtlas } from "./dist/index.js";

const atlas = CodeAtlas.open({ root: process.cwd() });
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

The server exposes `map`, `search`, `dependencies`, `impact` and `context`. Search and context accept `mode`. Dependencies and context accept `depth`. Use trusted projects and clients. Clients may forward snippets to external providers. Exclude sensitive files before indexing.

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
git tag -a v0.3.0 -m "Release title" -m "- First change
- Second change"
git push origin refs/tags/v0.3.0
```

The tag message is the source of the changelog. Editing the description of a GitHub Release does not change it. For a manual rebuild, select **Run workflow** on `master`. To reproduce the public build locally, run `CODEATLAS_RELEASES_ONLY=1 npm run site:build` with a full clone.
