import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "@ui-sdk/react/button";
import { Tabs, TabsList, TabsTab, TabsPanel } from "@ui-sdk/react/tabs";
import {
  Accordion,
  AccordionItem,
  AccordionHeader,
  AccordionTrigger,
  AccordionPanel,
} from "@ui-sdk/react/accordion";
import { Toggle } from "@ui-sdk/react/toggle";
import { createAgent, registerTools } from "@ui-sdk/react/agent";
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  GitCommitHorizontal,
  Layers,
  Map as MapIcon,
  Moon,
  ScanSearch,
  Sun,
  Terminal,
  Waypoints,
} from "lucide-react";
import { Metrics } from "./Metrics";
import { Terrain } from "./Terrain";
import "./style.css";

declare const __RELEASES__: {
  tag: string;
  sha: string;
  date: string;
  title: string;
  notes: string[];
}[];
const releases = __RELEASES__;
const repo = "https://github.com/internet-kid/CodeAtlas";
const agent = createAgent();
const dispose = registerTools(agent, {
  allow: (step) =>
    step.action !== "press" ||
    confirm("Allow the agent to press this control?"),
});
if (import.meta.hot) import.meta.hot.dispose(dispose);
if (import.meta.env.DEV) Object.assign(window, { agent });
const examples = [
  {
    id: "context",
    label: "Context",
    icon: Layers,
    cmd: 'codeatlas context "useAuth" --tokens 500',
    code: `// src/hooks/useAuth.ts:4
export function useAuth() {
  const session = useContext(AuthContext)
  return session.user
}`,
  },
  {
    id: "map",
    label: "Map",
    icon: MapIcon,
    cmd: "codeatlas map",
    code: `[
  {
    "file": "src/hooks/useAuth.ts",
    "exports": ["useAuth"],
    "dependencies": ["src/auth/context.ts"]
  }
]`,
  },
  {
    id: "search",
    label: "Search",
    icon: ScanSearch,
    cmd: 'codeatlas search "useAuth"',
    code: `[
  {
    "file": "src/hooks/useAuth.ts",
    "score": 22,
    "hits": [{ "name": "useAuth", "line": 4, "end": 7, "score": 5 }]
  }
]`,
  },
  {
    id: "impact",
    label: "Impact",
    icon: Waypoints,
    cmd: "codeatlas impact src/hooks/useAuth.ts",
    code: `[
  "src/components/AccountMenu.tsx",
  "src/pages/Profile.tsx",
  "src/App.tsx"
]`,
  },
];
function CopyCommand({ value, label }: { value: string; label: string }) {
  const [state, set] = useState("idle");
  useEffect(() => {
    if (state !== "idle") {
      const id = setTimeout(() => set("idle"), 2000);
      return () => clearTimeout(id);
    }
  }, [state]);
  return (
    <Button
      className="copy"
      aria-label={"Copy " + label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("copied");
        } catch {
          set("failed");
        }
      }}
    >
      {state === "copied" ? <Check /> : <Copy />}
      <span aria-live="polite">
        {state === "copied"
          ? "Copied"
          : state === "failed"
            ? "Copy unavailable"
            : ""}
      </span>
    </Button>
  );
}
function Brand() {
  return (
    <a className="brand" href="#top">
      <img alt="" src="./mark.svg" />
      CodeAtlas
    </a>
  );
}
function Syntax({ code }: { code: string }) {
  const parts = code.split(
    /(\/\/[^\n]*|"[^"]*"|\b(?:export|const|function|return|useAuth|useContext)\b)/g,
  );
  let offset = 0;
  return (
    <code>
      {parts.filter(Boolean).map((s) => {
        const start = offset;
        offset += s.length;
        return (
          <span
            key={start}
            className={
              s.startsWith("//")
                ? "comment"
                : s.startsWith('"')
                  ? "string"
                  : s.startsWith("use")
                    ? "call"
                    : /^(export|const|function|return)$/.test(s)
                      ? "keyword"
                      : ""
            }
          >
            {s}
          </span>
        );
      })}
    </code>
  );
}
function Examples() {
  return (
    <section id="commands" aria-label="Command examples">
      <Tabs defaultValue="context" className="terminal">
        <div className="bar">
          <TabsList aria-label="CLI examples">
            {examples.map(({ id, icon: Icon, label }) => (
              <TabsTab key={id} value={id}>
                <Icon />
                {label}
              </TabsTab>
            ))}
          </TabsList>
          <span className="terminal-label">
            <Terminal /> CLI EXAMPLES
          </span>
        </div>
        {examples.map(({ id, cmd, code, label }) => (
          <TabsPanel value={id} key={id}>
            <div className="cmd">
              <code>
                <b>$</b> {cmd}
              </code>
              <CopyCommand value={cmd} label={label + " command"} />
            </div>
            <pre>
              <Syntax code={code} />
            </pre>
          </TabsPanel>
        ))}
      </Tabs>
    </section>
  );
}
const install = [
  {
    label: "CLI",
    description:
      "Install the CLI in your project with Node.js 24 or later. The first query builds a local index.",
    cmd: `npm install -D @internet-kid/codeatlas
npx codeatlas "validate email before submitting a form"`,
  },
  {
    label: "Agents",
    description:
      "After installing the CLI, connect Codex, Claude Code and Cursor. Agents start a local daemon on demand. It exits after five idle minutes. If the sandbox blocks socket creation, the daemon can exchange requests through private files in .codeatlas.",
    cmd: `npx codeatlas setup --agents all
npx codeatlas edit "fix article pagination" --auto-daemon`,
  },
  {
    label: "MCP",
    description:
      "Build the optional MCP server from source and connect it to Codex.",
    cmd: `git clone --branch v0.5.0 ${repo}.git
cd CodeAtlas
npm ci
npm run build
codex mcp add codeatlas -- "$(command -v node)" "$PWD/dist/cli.js" mcp`,
  },
  {
    label: "Embeddings",
    description:
      "Build the optional embeddings package from source and download the local E5 model once. Queries run offline.",
    cmd: `git clone --branch v0.5.0 ${repo}.git
cd CodeAtlas
npm ci
npm run build
npm run models
node dist/cli.js search "validate email" --mode hybrid`,
  },
];
function QuickStart() {
  return (
    <section id="quickstart" className="split">
      <div>
        <h2>Quickstart</h2>
        <p>
          Start with the CLI. Add an MCP server or local embeddings when you
          need them.
        </p>
        <a className="inline" href={repo + "#quick-start"}>
          Read the docs <ArrowUpRight />
        </a>
      </div>
      <Tabs defaultValue="CLI" className="setup">
        <TabsList aria-label="Setup instructions">
          {install.map(({ label }) => (
            <TabsTab key={label} value={label}>
              {label}
            </TabsTab>
          ))}
        </TabsList>
        {install.map(({ label, description, cmd }) => (
          <TabsPanel key={label} value={label}>
            <p>{description}</p>
            <div className="block">
              <pre>
                <code>{cmd}</code>
              </pre>
              <CopyCommand value={cmd} label={label + " setup"} />
            </div>
          </TabsPanel>
        ))}
      </Tabs>
    </section>
  );
}
function Changelog() {
  return (
    <section id="changelog" className="split">
      <div>
        <h2>Changelog</h2>
        <p>Release notes from the Git history.</p>
        <a className="inline" href={repo + "/tags"}>
          All tags <ArrowUpRight />
        </a>
      </div>
      <Accordion
        aria-label="Release notes"
        defaultValue={[releases[0].tag]}
        multiple
      >
        {releases.map(({ tag, sha, title, date, notes }) => (
          <AccordionItem key={tag} value={tag}>
            <AccordionHeader>
              <AccordionTrigger>
                {tag}
                <time dateTime={date}>{date || "Unreleased"}</time>
                <ChevronDown />
              </AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel>
              <h3>{title}</h3>
              {notes.length > 0 && (
                <ul>
                  {notes.map((note, index) => (
                    <li key={index}>{note}</li>
                  ))}
                </ul>
              )}
              {sha && (
                <a href={repo + "/commit/" + sha} className="inline">
                  <GitCommitHorizontal />
                  {sha.slice(0, 7)}
                  <ArrowUpRight />
                </a>
              )}
            </AccordionPanel>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}
function App() {
  const [dark, setDark] = useState(
    () => localStorage.getItem("atlas-theme") === "dark",
  );
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("atlas-theme", dark ? "dark" : "light");
  }, [dark]);
  return (
    <div id="top">
      <header>
        <div className="wrap">
          <Brand />
          <nav>
            <a href="#commands">Commands</a>
            <a href="#benchmarks">Benchmarks</a>
            <a href="#quickstart">Quickstart</a>
            <a href="#changelog">Changelog</a>
          </nav>
          <div className="tools">
            <a className="inline" href={repo}>
              GitHub <ArrowUpRight />
            </a>
            <Toggle
              aria-label="Dark theme"
              pressed={dark}
              onPressedChange={setDark}
            >
              {dark ? <Sun /> : <Moon />}
            </Toggle>
          </div>
        </div>
      </header>
      <main className="wrap">
        <section className="hero">
          <div className="intro">
            <a href="#changelog" className="release">
              <i />
              {releases[0].tag} {releases[0].sha ? "released" : "preview"}
              <ArrowUpRight />
            </a>
            <h1>CodeAtlas</h1>
            <p>
              Map your codebase, trace dependencies, and give AI agents focused
              context. All locally.
            </p>
            <div className="actions">
              <a href="#quickstart" className="primary">
                Get started <ArrowDown />
              </a>
              <a className="inline" href={repo + "#readme"}>
                Documentation <ArrowUpRight />
              </a>
            </div>
          </div>
          <Terrain dark={dark} />
        </section>
        <Examples />
        <Metrics />
        <QuickStart />
        <Changelog />
      </main>
      <footer className="wrap">
        <Brand />
        <a href="#top">Back to top ↑</a>
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
