/* The code map's data and its queries, without the page. `scripts/sync.mjs`
   writes the files that `readGraph` takes. */

export const LANGS = {
  lean: { label: "Lean", start: [
    ["LegalKernel.Kernel", "The trusted kernel"],
    ["LegalKernel.Authority.Action", "Every action the ledger knows"],
    ["LegalKernel.FaultProof.Refutation", "When a claimed root is false"],
    ["LegalKernel.FaultProof.ClaimChainProofs", "Why settled roots are true"],
    ["LegalKernel.Deals.Book", "A deal and its jury"],
    ["LegalKernel.Bridge.RuntimeAccounting", "Why the bridge stays solvent"],
    ["verification.Knomosis.Contract", "The proof about the deployed bytes"]] },
  solidity: { label: "Solidity", start: [
    ["KnomosisBridge", "Deposits and withdrawals"],
    ["KnomosisInbox", "What each turn runs"],
    ["KnomosisSequencerBond", "Whose turn it is"],
    ["KnomosisClaimChain", "Claims and settled roots"],
    ["KnomosisRefuter", "Re-runs a disputed segment"],
    ["KnomosisStepVMRoot", "The root after one action"]] },
  rust: { label: "Rust", start: [
    ["knomosis-host::kernel", "Hands actions to the ledger"],
    ["knomosis-l1::follower", "Follows L1, turn by turn"],
    ["knomosis-l1::poster", "Posts a sequencer's turns"],
    ["knomosis-l1::watcher", "Refutes false claims"],
    ["knomosis-indexer::indexer", "Balances and events"],
    ["knomosis-gateway::http::handler", "The HTTP API"]] }
};

const GROUPS = [
  ["Theorems", ["theorem"]],
  ["Types", ["structure", "inductive", "class", "struct", "enum", "type", "trait", "contract", "interface", "library", "abstract_contract"]],
  ["Functions", ["def", "abbrev", "fn", "function", "constructor", "receive", "modifier", "opaque"]],
  ["Constants", ["const", "static"]],
  ["Events and errors", ["event", "error"]],
  ["Instances", ["instance", "impl"]],
  ["Namespaces", ["namespace", "mod"]]
];

/* Builds the graph from a data file. Ids are places in `modules` and `decls`. */
export function readGraph(raw) {
  const decls = [];
  const modules = raw.modules.map(([name, path, test, summary, list], id) => {
    const seen = new Map();
    return {
      id, name, path, test: test === 1, summary,
      decls: list.map(([kind, declName, line, ...calls]) => {
        const nth = (seen.get(declName) || 0) + 1; // a Rust file can have ten functions called `new`
        seen.set(declName, nth);
        const decl = { id: decls.length, module: id, kind: raw.kinds[kind], name: declName, nth, line, calls, callers: [] };
        decls.push(decl);
        return decl.id;
      }),
      uses: new Map(), usedBy: new Map() // module id -> number of references
    };
  });
  const add = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  for (const decl of decls) {
    for (const callee of decl.calls) {
      const to = decls[callee].module;
      decls[callee].callers.push(decl.id);
      if (to !== decl.module) {
        add(modules[decl.module].uses, to);
        add(modules[to].usedBy, decl.module);
      }
    }
  }
  return { lang: raw.lang, modules, decls };
}

/* A module's neighbours on one side, the ones with most references first. */
export function moduleNeighbours(graph, module, side, withTests) {
  return [...module[side]]
    .map(([id, count]) => ({ module: graph.modules[id], count }))
    .filter((n) => withTests || module.test || !n.module.test)
    .sort((a, b) => b.count - a.count || a.module.name.localeCompare(b.module.name));
}

/* A declaration's neighbours, those of its own module first. */
export function declNeighbours(graph, decl, side, withTests) {
  const own = graph.modules[decl.module];
  return decl[side]
    .map((id) => graph.decls[id])
    .filter((d) => withTests || own.test || !graph.modules[d.module].test)
    .sort((a, b) => (b.module === decl.module) - (a.module === decl.module) || a.name.localeCompare(b.name));
}

/* The declarations of a module under the headings above, `query` applied. */
export function groupDecls(graph, module, query = "") {
  const q = query.trim().toLowerCase();
  const wanted = module.decls.map((id) => graph.decls[id]).filter((d) => d.name.toLowerCase().includes(q));
  const known = new Set(GROUPS.flatMap(([, kinds]) => kinds));
  return [...GROUPS.map(([label, kinds]) => [label, (d) => kinds.includes(d.kind)]), ["Other", (d) => !known.has(d.kind)]]
    .map(([label, belongs]) => ({ label, decls: wanted.filter(belongs) }))
    .filter((g) => g.decls.length);
}

/* Modules and declarations whose name contains `query`, best match first. */
export function search(graph, query, limit = 12) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rank = (name) => {
    const n = name.toLowerCase();
    const last = n.split(/::|\./).pop();
    if (n === q || last === q) return 0;
    if (last.startsWith(q)) return 1;
    return n.includes(q) ? 2 : -1;
  };
  const hits = [];
  for (const m of graph.modules) {
    const r = rank(m.name);
    if (r >= 0) hits.push({ module: m, decl: null, order: r * 4 + (m.test ? 2 : 0), size: m.name.length });
  }
  for (const d of graph.decls) {
    const m = graph.modules[d.module];
    const r = Math.max(rank(d.name), rank(m.name + "." + d.name) === 0 ? 0 : -1);
    if (r >= 0) hits.push({ module: m, decl: d, order: r * 4 + 1 + (m.test ? 2 : 0), size: d.name.length });
  }
  return hits.sort((a, b) => a.order - b.order || a.size - b.size).slice(0, limit);
}

/* What a link's parameters point at. Unknown names fall back to the module, and
   that to the start of the map. Links from before 2027 still work: they wrote
   Rust modules in full, and could name a declaration as `Module.declaration`. */
export function resolveView(graph, params) {
  const current = (name) => name.replace(/^runtime::/, "").replace("::src::", "::");
  const name = current(params.get("module") || "");
  const wanted = params.get("decl") || "";
  let module = graph.modules.find((m) => m.name === name);
  let decl = null;
  if (wanted) {
    const full = current(wanted);
    const bare = wanted.split(".").pop();
    const inModule = (d) => !module || d.module === module.id;
    const matches = [
      (d) => d.name === wanted && inModule(d),
      (d) => full === `${graph.modules[d.module].name}.${d.name}`,
      (d) => d.name === bare && inModule(d)
    ].map((test) => graph.decls.filter(test)).find((found) => found.length) || [];
    decl = matches.find((d) => d.nth === Number(params.get("n"))) || matches[0] || null;
    if (decl) module = graph.modules[decl.module];
  }
  const start = LANGS[graph.lang].start[0][0];
  return { module: module || graph.modules.find((m) => m.name === start) || graph.modules[0], decl };
}

export function viewQuery(lang, module, decl) {
  const params = new URLSearchParams({ codebase: lang });
  if (module) params.set("module", module.name);
  if (decl) params.set("decl", decl.name);
  if (decl && decl.nth > 1) params.set("n", decl.nth);
  return "?" + params;
}

export function sourceUrl(commit, module, decl) {
  const path = module.path.split("/").map(encodeURIComponent).join("/");
  return `https://github.com/swva-technologies/Knomosis/blob/${commit}/${path}${decl ? `#L${decl.line}` : ""}`;
}
