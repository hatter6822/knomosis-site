/*
 * Brings the site up to date with a checkout of the Knomosis repository:
 *
 *   node scripts/sync.mjs ../Knomosis
 *
 * 1. Writes data/map/<lang>.json from codemaps/<lang>/codemap.json. The codemap
 *    lists the bare names a declaration mentions; this script finds which
 *    declaration each name means, using the imports in the source, so that the
 *    browser gets a finished graph.
 * 2. Writes data/facts.json: the version, the commit and the counts the pages quote.
 * 3. Updates every `<data data-fact="…">` in the HTML from those facts.
 *
 * No dependencies. `npm test` checks the result.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PAGES = ["index.html", "map.html"];

/* ── Names, tests and summaries ─────────────────────────────── */

/* `runtime::knomosis-l1::src::watcher` reads better as `knomosis-l1::watcher`. */
export function displayName(lang, module) {
  if (lang === "rust") return module.replace(/^runtime::/, "").replace("::src::", "::");
  return module;
}

export function isTest(file) {
  return /(^|\/)(tests?|Test|fuzz|benches)\//.test(file) || /(^|\/)Tests\.lean$|\.t\.sol$/.test(file);
}

const PLAIN = [
  [/\[([^\]]*)\]\([^)]*\)/g, "$1"], // Markdown links
  [/\[`([^`]*)`\]/g, "$1"], // rustdoc links
  [/`|\*\*/g, ""],
  [/\s*\((?=[^)]*(§|plan|Plan|WU |docs\/|Workstream|unit|[A-Z]{2}\.\d))[^)]*\)/g, ""], // where it is planned
  [/^((G|RH|WS|GP|MV)[-\d.][\w.-]*|§[\d.]+)\s+/, ""], // a plan's code for the work
  [/\s+/g, " "]
];

/* The first sentence of a file's own description, or "" if it has none. */
export function summarize(lang, source, module) {
  let text = "";
  if (lang === "rust") {
    const lines = source.split("\n");
    const start = lines.findIndex((l) => l.startsWith("//!"));
    if (start < 0) return "";
    for (let i = start; i < lines.length && lines[i].startsWith("//!"); i++) text += lines[i].slice(3).replace(/^ /, "") + "\n";
  } else if (lang === "solidity") {
    const m = source.match(/@notice([\s\S]*?)(?:\n\s*\/\/\/\s*(?:@|\n)|\n\s*(?!\/\/\/))/);
    if (!m) return "";
    text = m[1].replace(/\n\s*\/\/\/ ?/g, "\n");
  } else {
    const last = module.split(".").pop();
    const blocks = [...source.matchAll(/\/-!?([\s\S]*?)-\//g)].map((b) => b[1]).filter((b) => !b.includes("ABSOLUTELY NO WARRANTY"));
    const own = blocks[0];
    if (!own || !own.includes(last)) return "";
    text = own.trim().replace(/^#+\s*/, "");
    const title = text.match(/^[\w.«»`-]+\s*(?:—|–|:|-)\s*/);
    if (title) text = text.slice(title[0].length);
    else {
      const paragraphs = text.split(/\n\s*\n/);
      text = paragraphs.slice(1).join("\n\n");
    }
  }
  text = text.trim().split(/\n\s*\n/)[0] || "";
  if (/^#/.test(text)) return "";
  for (const [from, to] of PLAIN) text = text.replace(from, to);
  text = text.replace(/ ([.,;:])/g, "$1").trim();
  const sentence = text.match(/^.*?[^.\d](?:\.|:)(?=\s+[A-Z`]|$)/);
  text = (sentence ? sentence[0] : text).replace(/[.:]$/, "");
  if (/^Workstream|— (RH|WS|GP)-/.test(text)) return "";
  if (text.length > 180) text = text.slice(0, text.lastIndexOf(" ", 177)) + "…";
  return text.length < 8 ? "" : text[0].toUpperCase() + text.slice(1);
}

/* ── Imports ────────────────────────────────────────────────── */

/* For each module, how many import steps away every module it can see is. */
function importDistances(lang, root, modules) {
  const byPath = new Map(modules.map((m, i) => [m.path, i]));
  let direct;
  if (lang === "lean") {
    const byModule = new Map();
    modules.forEach((m, i) => {
      byModule.set(m.module, i);
      byModule.set(m.module.replace(/^verification\./, ""), i);
    });
    direct = modules.map((m) =>
      [...read(root, m.path).matchAll(/^(?:public )?import (?:all )?([\w.«»]+)/gm)].map((x) => byModule.get(x[1].replace(/[«»]/g, ""))));
  } else if (lang === "solidity") {
    direct = modules.map((m) =>
      [...read(root, m.path).matchAll(/^import\s[^;]*?"([^"]+)";/gm)].map((x) => {
        const target = x[1].startsWith(".") ? path.posix.join(path.posix.dirname(m.path), x[1]) : "solidity/" + x[1];
        return byPath.get(target);
      }));
  } else {
    /* Rust: a module sees its own crate, and the crates its manifest names. */
    const crateOf = (p) => p.split("/")[1];
    const crates = new Map();
    modules.forEach((m, i) => {
      const c = crateOf(m.path);
      if (!crates.has(c)) crates.set(c, []);
      crates.get(c).push(i);
    });
    const needs = new Map([...crates.keys()].map((c) => {
      const file = path.join(root, "runtime", c, "Cargo.toml");
      const manifest = existsSync(file) ? readFileSync(file, "utf8") : "";
      return [c, [...crates.keys()].filter((d) => d !== c && new RegExp(`^${d}\\b`, "m").test(manifest))];
    }));
    return modules.map((m) => {
      const c = crateOf(m.path);
      const seen = new Map();
      for (const i of crates.get(c)) if (!isTest(modules[i].path) || modules[i].path === m.path) seen.set(i, 1);
      for (const d of needs.get(c)) for (const i of crates.get(d)) if (!isTest(modules[i].path)) seen.set(i, 2);
      return seen;
    });
  }
  return modules.map((_, start) => {
    const seen = new Map([[start, 0]]);
    let frontier = [start];
    for (let d = 1; frontier.length; d++) {
      const next = [];
      for (const i of frontier) for (const j of direct[i]) if (j !== undefined && !seen.has(j)) { seen.set(j, d); next.push(j); }
      frontier = next;
    }
    return seen;
  });
}

function read(root, file) {
  return readFileSync(path.join(root, file), "utf8");
}

/* ── The graph ──────────────────────────────────────────────── */

/* Which declaration `name` means in module `from`: its own, or the one in the
   module fewest imports away. If two are equally near, none: no edge is better
   than a wrong one. */
export function resolveName(name, from, owners, distances) {
  const candidates = owners.get(name);
  if (!candidates) return -1;
  if (candidates.has(from)) return candidates.get(from);
  let best = -1, bestDistance = Infinity, tied = false;
  for (const [module, id] of candidates) {
    const d = distances[from].get(module);
    if (d === undefined || d > bestDistance) continue;
    tied = d === bestDistance;
    best = id;
    bestDistance = d;
  }
  return tied ? -1 : best;
}

export function buildMap(lang, codemap, root) {
  const { modules } = codemap;
  const distances = importDistances(lang, root, modules);
  const kinds = [];
  const owners = new Map(); // name -> Map(module -> id of its first declaration there)
  let id = 0;
  modules.forEach((m, i) => m.declarations.forEach((d) => {
    if (!owners.has(d.name)) owners.set(d.name, new Map());
    if (!owners.get(d.name).has(i)) owners.get(d.name).set(i, id);
    id++;
  }));
  const names = modules.map((m) => displayName(lang, m.module));
  id = 0;
  return {
    lang,
    kinds,
    /* [name, path, 1 if a test, summary, [[kind, name, line, callee, …], …]];
       a declaration's id is its place in the whole file. */
    modules: modules.map((m, i) => [
      names.indexOf(names[i]) === names.lastIndexOf(names[i]) ? names[i] : `${names[i]} (${m.path})`,
      m.path,
      isTest(m.path) ? 1 : 0,
      summarize(lang, read(root, m.path), m.module),
      m.declarations.map((d) => {
        const self = id++;
        if (!kinds.includes(d.kind)) kinds.push(d.kind);
        const calls = new Set(d.called.map((c) => resolveName(c, i, owners, distances)));
        calls.delete(-1);
        calls.delete(self);
        /* Codemap lines count from 0, GitHub's from 1. */
        return [kinds.indexOf(d.kind), d.name, d.line + 1, ...[...calls].sort((a, b) => a - b)];
      })
    ])
  };
}

/* ── The facts the pages quote ──────────────────────────────── */

export function countFacts(maps) {
  const count = (map, test) => map.modules.reduce((n, m) => n + m[4].filter((d) => test(m, map.kinds[d[0]])).length, 0);
  const theorem = (m, kind) => kind === "theorem";
  return {
    theorems: count(maps.lean, theorem),
    byteTheorems: count(maps.lean, (m, kind) => theorem(m, kind) && m[1].startsWith("verification/")),
    contracts: maps.solidity.modules.filter((m) => m[1].startsWith("solidity/src/contracts/")).length,
    crates: new Set(maps.rust.modules.filter((m) => !m[1].startsWith("runtime/fuzz/")).map((m) => m[1].split("/")[1])).size
  };
}

export function fillFacts(html, facts) {
  return html.replace(/<data data-fact="(\w+)" value="[^"]*">[^<]*<\/data>/g, (whole, key) => {
    if (!(key in facts)) throw new Error(`unknown fact: ${key}`);
    const value = facts[key];
    return `<data data-fact="${key}" value="${value}">${typeof value === "number" ? value.toLocaleString("en-US") : value}</data>`;
  });
}

/* ── Run ────────────────────────────────────────────────────── */

function main(root) {
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  if (git("status", "--porcelain")) throw new Error(`${root} has uncommitted changes: the source links would not match`);
  const maps = {};
  mkdirSync(path.join(SITE, "data/map"), { recursive: true });
  for (const lang of readdirSync(path.join(root, "codemaps")).filter((d) => !d.includes("."))) {
    maps[lang] = buildMap(lang, JSON.parse(read(root, `codemaps/${lang}/codemap.json`)), root);
    writeFileSync(path.join(SITE, `data/map/${lang}.json`), JSON.stringify(maps[lang]) + "\n");
  }
  const kernel = ["LegalKernel/Kernel.lean", "LegalKernel/RBMapLemmas.lean"];
  const facts = {
    version: read(root, "LegalKernel.lean").match(/kernelVersion\s*:\s*String\s*:=\s*"([^"]+)"/)[1],
    commit: git("rev-parse", "HEAD"),
    date: git("log", "-1", "--format=%cs"),
    kernelLines: kernel.reduce((n, f) => n + read(root, f).split("\n").length - 1, 0),
    ...countFacts(maps)
  };
  writeFileSync(path.join(SITE, "data/facts.json"), JSON.stringify(facts, null, 2) + "\n");
  for (const page of PAGES) {
    const file = path.join(SITE, page);
    writeFileSync(file, fillFacts(readFileSync(file, "utf8"), facts));
  }
  console.log(facts);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) {
    console.error("usage: node scripts/sync.mjs <path to a Knomosis checkout>");
    process.exit(2);
  }
  main(path.resolve(process.argv[2]));
}
