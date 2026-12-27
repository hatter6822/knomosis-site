/* The rules by which scripts/sync.mjs reads the Knomosis repository. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { displayName, fillFacts, isTest, resolveName, summarize } from "../scripts/sync.mjs";

test("a name means the module's own declaration, then the nearest import's", () => {
  const owners = new Map([["f", new Map([[0, 10], [1, 11], [2, 12], [3, 13]])], ["g", new Map([[1, 21], [2, 22]])]]);
  const sees = (...pairs) => [new Map(pairs)];
  assert.equal(resolveName("f", 0, owners, sees([0, 0], [1, 1])), 10);
  assert.equal(resolveName("g", 0, owners, sees([0, 0], [1, 2], [2, 1])), 22);
  assert.equal(resolveName("g", 0, owners, sees([0, 0], [1, 1], [2, 1])), -1, "two are equally near");
  assert.equal(resolveName("g", 0, owners, sees([0, 0])), -1, "neither is imported");
  assert.equal(resolveName("h", 0, owners, sees([0, 0])), -1);
});

test("test files are known by their path", () => {
  for (const f of ["LegalKernel/Test/Kernel.lean", "Tests.lean", "solidity/test/Bridge.t.sol", "runtime/a/tests/b.rs", "runtime/fuzz/src/x.rs"]) assert.ok(isTest(f), f);
  for (const f of ["LegalKernel/Kernel.lean", "solidity/src/contracts/KnomosisInbox.sol", "runtime/a/src/attestation.rs"]) assert.ok(!isTest(f), f);
});

test("Rust modules lose the parts that every one has", () => {
  assert.equal(displayName("rust", "runtime::knomosis-l1::src::watcher"), "knomosis-l1::watcher");
  assert.equal(displayName("lean", "LegalKernel.Kernel"), "LegalKernel.Kernel");
});

test("a summary is the first sentence of the file's own description", () => {
  assert.equal(summarize("rust", "// licence\n//! The [`Host`] runs it (§3.2). More.\n", "x"), "The Host runs it");
  assert.equal(summarize("rust", "fn main() {}", "x"), "");
  assert.equal(summarize("solidity", "/// @title A\n/// @notice Holds the\n/// money.\n/// @dev Not this.\ncontract A {}", "A"), "Holds the money");
  assert.equal(summarize("lean", "/-\n ABSOLUTELY NO WARRANTY -/\n/-!\nLegalKernel.Kernel — the trusted core.\n-/", "LegalKernel.Kernel"), "The trusted core");
});

test("facts replace what the page said, and an unknown one is an error", () => {
  const html = '<data data-fact="theorems" value="1">1</data>';
  assert.equal(fillFacts(html, { theorems: 2790 }), '<data data-fact="theorems" value="2790">2,790</data>');
  assert.throws(() => fillFacts(html, {}), /unknown fact/);
});
