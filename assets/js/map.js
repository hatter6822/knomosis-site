/* The code map page: one module or declaration in the middle, what it uses on
   the left, what uses it on the right. Every step is a link with its own URL. */
import {
  LANGS, declNeighbours, groupDecls, moduleNeighbours, readGraph, resolveView, search, sourceUrl, viewQuery
} from "./graph.js?v=6b8c7e58";

const LIMIT = 12; // neighbours shown on a side before "show all"
const $ = (id) => document.getElementById(id);
const ui = {
  status: $("map-status"), langs: $("map-langs"), starts: $("map-starts"), tests: $("map-tests"),
  form: $("map-search"), input: $("map-query"), options: $("map-options"),
  graph: $("map-graph"), edges: $("map-edges"), uses: $("map-uses"), focus: $("map-focus"), usedBy: $("map-used-by")
};
const graphs = new Map(); // language -> promise of its graph
let facts;
let view; // { graph, module, decl, expanded, query }
let options = [];
let active = -1;

/* ── Small helpers ──────────────────────────────────────────── */

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== undefined && value !== false) node.setAttribute(key, value);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

const plural = (n, one) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;
const kindName = (kind) => kind.replace("_", " ");

/* A long name with places where it may break. */
function breakable(name) {
  return name.split(/(?<=[._:])(?=[^._:])|(?<=[a-z0-9])(?=[A-Z])/).flatMap((part, i) => (i ? [el("wbr"), part] : [part]));
}

/* "no-cache" asks the server whether a kept copy is still the current one. */
function getJson(url) {
  return fetch(url, { cache: "no-cache" }).then((r) => {
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  });
}

function loadGraph(lang) {
  if (!graphs.has(lang)) {
    const loading = getJson(`data/map/${lang}.json`).then(readGraph);
    loading.catch(() => graphs.delete(lang)); // so that another try can succeed
    graphs.set(lang, loading);
  }
  return graphs.get(lang);
}

/* ── Drawing ────────────────────────────────────────────────── */

function card(graph, module, decl, note) {
  return el("a", { class: "node", href: viewQuery(graph.lang, module, decl) },
    el("span", { class: "node-name" }, ...breakable(decl ? decl.name : module.name)),
    el("span", { class: "node-note" }, note));
}

function drawSide(target, side, title, empty) {
  const { graph, module, decl } = view;
  const tests = ui.tests.checked;
  const cards = decl
    ? declNeighbours(graph, decl, side === "uses" ? "calls" : "callers", tests).map((d) => () =>
      card(graph, graph.modules[d.module], d, d.module === decl.module ? kindName(d.kind) : `${kindName(d.kind)} in ${graph.modules[d.module].name}`))
    : moduleNeighbours(graph, module, side, tests).map((n) => () =>
      card(graph, n.module, null, plural(n.count, "reference")));
  const shown = view.expanded.has(side) ? cards : cards.slice(0, LIMIT);
  target.replaceChildren(
    el("h2", {}, title, " ", el("span", { class: "count" }, cards.length.toLocaleString("en-US"))),
    ...(cards.length ? shown.map((make) => make()) : [el("p", { class: "node-empty" }, empty)]));
  if (cards.length > LIMIT) {
    const button = el("button", { type: "button", class: "btn", "data-expand": side },
      view.expanded.has(side) ? "Show fewer" : `Show all ${cards.length.toLocaleString("en-US")}`);
    target.append(button);
  }
  return cards.length;
}

function drawDecls(list) {
  const { graph, module, query } = view;
  const groups = groupDecls(graph, module, query);
  list.replaceChildren(...groups.flatMap((g) => [
    el("h3", {}, g.label, " ", el("span", { class: "count" }, g.decls.length.toLocaleString("en-US"))),
    el("ul", {}, ...g.decls.map((d) => el("li", {}, el("a", { href: viewQuery(graph.lang, module, d) }, ...breakable(d.name)))))
  ]));
  if (!groups.length) list.append(el("p", { class: "node-empty" }, query ? "No declaration matches." : "This file has no named declarations."));
}

function drawFocus() {
  const { graph, module, decl } = view;
  const source = el("a", { href: sourceUrl(facts.commit, module, decl), class: "source" }, decl ? `${module.path}, line ${decl.line}` : module.path);
  if (decl) {
    ui.focus.replaceChildren(
      el("p", { class: "crumb" }, el("a", { href: viewQuery(graph.lang, module) }, ...breakable(module.name))),
      el("h2", {}, ...breakable(decl.name)),
      el("p", {}, `A ${kindName(decl.kind)} in this module.`.replace(/^A (?=[aeio])/, "An ")),
      source);
    return;
  }
  const list = el("div", { class: "decls" });
  const filter = el("input", { type: "search", id: "map-filter", placeholder: "Filter declarations", "aria-label": "Filter the declarations of this module", autocomplete: "off", spellcheck: "false" });
  filter.value = view.query; // it outlives a redraw
  filter.addEventListener("input", () => { view.query = filter.value; drawDecls(list); drawEdges(); });
  ui.focus.replaceChildren(
    el("h2", {}, ...breakable(module.name)),
    module.summary ? el("p", {}, module.summary + (module.summary.endsWith("…") ? "" : ".")) : "",
    source,
    module.decls.length > LIMIT ? filter : "",
    list);
  drawDecls(list);
}

/* Lines from the middle card to its neighbours, where the three stand side by side. */
function drawEdges() {
  ui.edges.replaceChildren();
  if (!view || getComputedStyle(ui.edges).display === "none") return;
  const box = ui.graph.getBoundingClientRect();
  const mid = ui.focus.getBoundingClientRect();
  ui.edges.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
  for (const [side, name] of [[ui.uses, "uses"], [ui.usedBy, "used-by"]]) {
    const cards = [...side.querySelectorAll(".node")];
    cards.forEach((node, i) => {
      const r = node.getBoundingClientRect();
      const left = name === "uses";
      const x1 = (left ? mid.left : mid.right) - box.left;
      const x2 = (left ? r.right : r.left) - box.left;
      const y2 = r.top + r.height / 2 - box.top;
      const y1 = mid.top - box.top + 32 + Math.min(mid.height - 64, 160) * (cards.length > 1 ? i / (cards.length - 1) : 0.2);
      const bend = (x1 + x2) / 2;
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", `M${x1} ${y1}C${bend} ${y1} ${bend} ${y2} ${x2} ${y2}`);
      path.setAttribute("class", name);
      ui.edges.append(path);
    });
  }
}

function draw() {
  const { graph, module, decl } = view;
  const name = decl ? decl.name : module.name;
  const uses = decl
    ? drawSide(ui.uses, "uses", "Refers to", "It names no other declaration.")
    : drawSide(ui.uses, "uses", "Uses", "It uses no other module.");
  const usedBy = decl
    ? drawSide(ui.usedBy, "usedBy", "Referred to by", "No other declaration names it.")
    : drawSide(ui.usedBy, "usedBy", "Used by", "No other module uses it.");
  drawFocus();
  drawEdges();
  for (const a of ui.langs.querySelectorAll("a")) {
    if (a.dataset.lang === graph.lang) a.setAttribute("aria-current", "true");
    else a.removeAttribute("aria-current");
  }
  ui.starts.replaceChildren(...LANGS[graph.lang].start.map(([target, label]) => {
    const m = graph.modules.find((x) => x.name === target);
    return el("li", {}, el("a", { href: viewQuery(graph.lang, m), "aria-current": m === module && !decl && "true" }, label));
  }));
  document.title = `${name} – Knomosis code map`;
  ui.status.textContent = `${name}: ${decl ? `refers to ${uses}, referred to by ${usedBy}` : `uses ${plural(uses, "module")}, used by ${usedBy}`}.`;
}

/* ── Moving about ───────────────────────────────────────────── */

let request = 0;
async function show(query) {
  const mine = ++request;
  const params = new URLSearchParams(query);
  const lang = Object.hasOwn(LANGS, params.get("codebase") || "") ? params.get("codebase") : "lean";
  if (!graphs.has(lang)) ui.status.textContent = `Loading the ${LANGS[lang].label} map…`;
  try {
    facts = facts || await getJson("data/facts.json");
    const graph = await loadGraph(lang);
    if (mine !== request) return;
    view = { graph, ...resolveView(graph, params), expanded: new Set(), query: "" };
    ui.graph.hidden = false;
    draw();
  } catch (error) {
    if (mine !== request) return;
    ui.status.textContent = `The map did not load (${error.message}). Reload the page to try again.`;
  }
}

function go(href) {
  history.pushState(null, "", href);
  show(location.search).then(() => {
    ui.focus.focus({ preventScroll: true });
    if (ui.graph.getBoundingClientRect().top < 0) ui.graph.scrollIntoView();
  });
}

$("map-app").addEventListener("click", (event) => {
  const expand = event.target.closest("[data-expand]");
  if (expand) {
    const side = expand.dataset.expand;
    if (!view.expanded.delete(side)) view.expanded.add(side);
    draw();
    document.querySelector(`[data-expand="${side}"]`).focus({ preventScroll: true });
    return;
  }
  const link = event.target.closest('a[href^="?"]');
  if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  go(link.getAttribute("href"));
});
window.addEventListener("popstate", () => show(location.search));
ui.tests.addEventListener("change", () => view && draw());
new ResizeObserver(drawEdges).observe(ui.graph);

/* ── Search ─────────────────────────────────────────────────── */

function setOptions(hits) {
  options = hits;
  setActive(-1);
  ui.options.replaceChildren(...hits.map((hit, i) => el("li", { role: "option", id: `map-option-${i}`, "aria-selected": "false" },
    el("span", { class: "node-name" }, hit.decl ? hit.decl.name : hit.module.name),
    el("span", { class: "node-note" }, hit.decl ? `${kindName(hit.decl.kind)} in ${hit.module.name}` : "module"))));
  ui.options.hidden = !hits.length;
  ui.input.setAttribute("aria-expanded", String(hits.length > 0));
}

function setActive(index) {
  active = index;
  [...ui.options.children].forEach((li, i) => {
    li.setAttribute("aria-selected", String(i === index));
    if (i === index) li.scrollIntoView({ block: "nearest" });
  });
  if (index < 0) ui.input.removeAttribute("aria-activedescendant");
  else ui.input.setAttribute("aria-activedescendant", `map-option-${index}`);
}

function choose(hit) {
  if (!hit) return;
  ui.input.value = "";
  setOptions([]);
  go(viewQuery(view.graph.lang, hit.module, hit.decl));
}

function suggest() {
  if (!view) return;
  const hits = search(view.graph, ui.input.value);
  setOptions(hits);
  if (ui.input.value.trim()) ui.status.textContent = hits.length ? `${hits.length} ${hits.length === 1 ? "match" : "matches"}.` : `Nothing in the ${LANGS[view.graph.lang].label} code is called “${ui.input.value.trim()}”.`;
}

ui.input.addEventListener("input", suggest);
ui.input.addEventListener("focus", suggest);
ui.input.addEventListener("blur", () => setOptions([]));
ui.input.addEventListener("keydown", (event) => {
  if (event.key === "Escape") setOptions([]);
  if (!options.length || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
  event.preventDefault();
  const step = event.key === "ArrowDown" ? 1 : -1;
  setActive(active < 0 && step < 0 ? options.length - 1 : (active + step + options.length) % options.length);
});
ui.form.addEventListener("submit", (event) => {
  event.preventDefault();
  choose(options[Math.max(active, 0)]);
});
/* On mousedown, because the input's blur closes the list before a click. */
ui.options.addEventListener("mousedown", (event) => {
  event.preventDefault();
  const li = event.target.closest("li");
  if (li) choose(options[[...ui.options.children].indexOf(li)]);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.target.closest("input, select, textarea")) return;
  event.preventDefault();
  ui.input.focus();
});

show(location.search);
