/* The pages against the data they were made from: every link into the map finds
   its target, every number is the counted one, every file named is there. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { LANGS, readGraph } from "../assets/js/graph.js";
import { stamp } from "../scripts/stamp.mjs";
import { PAGES, countFacts, fillFacts } from "../scripts/sync.mjs";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const there = (file) => existsSync(new URL("../" + file, import.meta.url));
const pages = Object.fromEntries([...PAGES, "404.html"].map((p) => [p, read(p)]));
const facts = JSON.parse(read("data/facts.json"));
const raw = Object.fromEntries(Object.keys(LANGS).map((l) => [l, JSON.parse(read(`data/map/${l}.json`))]));
const graphs = Object.fromEntries(Object.entries(raw).map(([l, r]) => [l, readGraph(r)]));
const attributes = (html, name) => [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, "g"))].map((m) => m[1].replaceAll("&amp;", "&"));

test("each language has one map", () => {
  assert.deepEqual(readdirSync(new URL("../data/map", import.meta.url)).sort(), Object.keys(LANGS).map((l) => `${l}.json`).sort());
});

test("every link into the map finds its module and declaration", () => {
  let links = 0;
  for (const html of Object.values(pages)) for (const href of attributes(html, "href")) {
    if (!/^(map\.html)?\?/.test(href)) continue;
    const query = new URLSearchParams(href.slice(href.indexOf("?")));
    const graph = graphs[query.get("codebase")];
    assert.ok(graph, href);
    if (!query.has("module")) continue;
    const module = graph.modules.find((m) => m.name === query.get("module"));
    assert.ok(module, href);
    if (query.has("decl")) assert.ok(module.decls.some((d) => graph.decls[d].name === query.get("decl")), href);
    links++;
  }
  assert.ok(links > 20);
});

test("a link to a theorem shows the theorem's name", () => {
  for (const [, href, text] of pages["index.html"].matchAll(/<a class="thm" href="([^"]+)">([^<]+)</g)) {
    const decl = new URLSearchParams(href.replaceAll("&amp;", "&").split("?")[1]).get("decl");
    assert.ok(decl === text || decl.endsWith("." + text), href);
    const { lean } = graphs;
    assert.equal(lean.decls.find((d) => d.name === decl).kind, "theorem", decl);
  }
});

test("the suggested starting points exist", () => {
  for (const [lang, { start }] of Object.entries(LANGS)) for (const [name] of start) assert.ok(graphs[lang].modules.some((m) => m.name === name), name);
});

test("the numbers on the pages are the counted ones", () => {
  for (const [key, value] of Object.entries(countFacts(raw))) assert.equal(facts[key], value, key);
  for (const page of PAGES) assert.equal(fillFacts(pages[page], facts), pages[page], page);
});

test("module names are unique, and the shipped code uses no test", () => {
  for (const { modules, decls } of Object.values(graphs)) {
    assert.equal(new Set(modules.map((m) => m.name)).size, modules.length);
    for (const m of modules) if (!m.test) for (const to of m.uses.keys()) assert.ok(!modules[to].test, `${m.name} uses ${modules[to].name}`);
    for (const d of decls) assert.ok(d.line >= 1);
  }
});

test("every file, anchor and page that the site names is there", () => {
  const ids = Object.fromEntries(Object.entries(pages).map(([p, html]) => [p, attributes(html, "id")]));
  for (const [page, html] of Object.entries(pages)) {
    const srcset = attributes(html, "srcset").flatMap((s) => s.split(",").map((x) => x.trim().split(" ")[0]));
    const own = attributes(html, "content").filter((c) => c.startsWith("https://knomosis.org/"));
    for (const link of [...attributes(html, "href"), ...attributes(html, "src"), ...srcset, ...own]) {
      const url = new URL(link, `https://knomosis.org/${page}`);
      if (url.host !== "knomosis.org") { assert.equal(url.protocol, "https:", link); continue; }
      const file = url.pathname.slice(1) || "index.html";
      assert.ok(there(file), `${page}: ${link}`);
      if (url.hash) assert.ok(ids[file].includes(url.hash.slice(1)), `${page}: ${link}`);
    }
    assert.equal(new Set(ids[page]).size, ids[page].length, `${page} repeats an id`);
  }
  for (const [, file] of read("assets/css/style.css").matchAll(/url\("\.\.\/([^"?]+)/g)) assert.ok(there(`assets/${file}`), file);
  for (const [, loc] of read("sitemap.xml").matchAll(/<loc>https:\/\/knomosis\.org\/(.*?)<\/loc>/g)) assert.ok(there(loc || "index.html"), loc);
});

test("every page has the same policy, and nothing in it that the policy blocks", () => {
  const policies = Object.values(pages).map((html) => html.match(/Content-Security-Policy" content="([^"]+)"/)[1]);
  assert.equal(new Set(policies).size, 1);
  assert.doesNotMatch(policies[0], /unsafe|\*/);
  for (const [page, html] of Object.entries(pages)) {
    assert.doesNotMatch(html, /\s(style|on\w+)="|<style|<script(?![^>]*\ssrc=)/, page);
  }
});

test("every stylesheet, script and font has the address of its current content", () => {
  for (const [file, text] of stamp((f) => readFileSync(new URL("../" + f, import.meta.url)))) {
    assert.ok(text === read(file), `${file} names an old version: run npm run stamp`);
  }
});
