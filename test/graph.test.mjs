/* The queries behind the code map, on a small graph made here. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { declNeighbours, groupDecls, moduleNeighbours, readGraph, resolveView, search, sourceUrl, viewQuery } from "../assets/js/graph.js";

const graph = readGraph({
  lang: "rust",
  kinds: ["fn", "struct", "mystery"],
  modules: [
    ["knomosis-host::kernel", "runtime/knomosis-host/src/kernel.rs", 0, "Runs it.", [
      [0, "new", 5, 2], // 0
      [0, "new", 9, 3], // 1
      [1, "Kernel", 1]]], // 2
    ["knomosis-l1::watcher", "runtime/knomosis-l1/src/watcher.rs", 0, "", [
      [0, "watch", 3, 0, 1, 2], // 3
      [2, "odd", 4]]], // 4
    ["knomosis-host::tests::kernel", "runtime/knomosis-host/tests/kernel.rs", 1, "", [
      [0, "kernel_runs", 2, 0]]] // 5
  ]
});
const [kernel, watcher, tests] = graph.modules;

test("a module's neighbours come with a count, and without tests unless asked", () => {
  assert.deepEqual([...watcher.uses], [[0, 3]]);
  const usedBy = (withTests) => moduleNeighbours(graph, kernel, "usedBy", withTests).map((n) => [n.module.name, n.count]);
  assert.deepEqual(usedBy(false), [["knomosis-l1::watcher", 3]]);
  assert.deepEqual(usedBy(true), [["knomosis-l1::watcher", 3], ["knomosis-host::tests::kernel", 1]]);
});

test("a test module shows its neighbours in any case", () => {
  assert.equal(moduleNeighbours(graph, tests, "uses", false).length, 1);
});

test("a declaration's neighbours", () => {
  const names = (id, side, all) => declNeighbours(graph, graph.decls[id], side, all).map((d) => d.name);
  assert.deepEqual(names(0, "calls", false), ["Kernel"]);
  assert.deepEqual(names(2, "callers", false), ["new", "watch"]);
  assert.deepEqual(names(0, "callers", true), ["kernel_runs", "watch"]);
});

test("declarations are grouped, filtered, and none is lost", () => {
  assert.deepEqual(groupDecls(graph, watcher).map((g) => g.label), ["Functions", "Other"]);
  assert.deepEqual(groupDecls(graph, kernel, " KERN ").map((g) => g.decls.length), [1]);
  assert.deepEqual(groupDecls(graph, kernel, "nothing"), []);
});

test("search puts exact names first and tests last", () => {
  const hits = search(graph, "kernel").map((h) => (h.decl ? h.decl.name : h.module.name));
  assert.deepEqual(hits, ["knomosis-host::kernel", "Kernel", "knomosis-host::tests::kernel", "kernel_runs"]);
  assert.deepEqual(search(graph, "  "), []);
  assert.equal(search(graph, "e", 2).length, 2);
});

test("every declaration has a link of its own, two of one name included", () => {
  for (const decl of graph.decls) {
    const query = viewQuery("rust", graph.modules[decl.module], decl);
    assert.equal(resolveView(graph, new URLSearchParams(query)).decl, decl, query);
  }
});

test("links from the old site still work, and a bad one goes to the start", () => {
  const view = (query) => resolveView(graph, new URLSearchParams(query));
  assert.equal(view("module=runtime::knomosis-l1::src::watcher").module, watcher);
  assert.equal(view("decl=runtime::knomosis-l1::src::watcher.watch").decl.name, "watch");
  assert.equal(view("decl=Gone.watch").decl.name, "watch");
  assert.equal(view("module=no-such&decl=watch").decl.name, "watch");
  assert.deepEqual(view("module=no-such&decl=none"), { module: kernel, decl: null });
});

test("source links name the commit and the line", () => {
  assert.equal(sourceUrl("abc", watcher, graph.decls[3]), "https://github.com/swva-technologies/Knomosis/blob/abc/runtime/knomosis-l1/src/watcher.rs#L3");
});
