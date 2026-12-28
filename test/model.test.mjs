/* The rules behind the front page's examples. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AFTER, BEFORE, DEAL, POOL, START, YOURS, foldRoot, inRound, keccak256, oneByOne, openCells, pay, refute, root, settleDeal
} from "../assets/js/model.js";

test("keccak-256 gives the published values", () => {
  assert.equal(keccak256(""), "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  assert.equal(keccak256("abc"), "4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45");
  assert.equal(keccak256("transfer(address,uint256)").slice(0, 8), "a9059cbb");
  assert.equal(new Set([134, 135, 136, 137, 272].map((n) => keccak256("a".repeat(n)))).size, 5);
});

test("a payment moves money only when every check passes", () => {
  const good = { from: "ada", to: "ben", amount: 3, nonce: 0, signer: "ada" };
  const first = pay(START, good);
  assert.deepEqual(first.ledger, { balances: { ada: 7, ben: 8 }, nonces: { ada: 1, ben: 0 } });
  for (const [ledger, action] of [[START, { ...good, amount: 11 }], [START, { ...good, amount: 0 }], [START, { ...good, signer: "ben" }], [first.ledger, good]]) {
    const refused = pay(ledger, action);
    assert.equal(refused.allowed, false);
    assert.equal(refused.ledger, ledger);
  }
});

test("opened cells lead to the root of the whole tree", () => {
  for (const cells of [[0], [3], [0, 1, 2], [0, 1, 2, 3]]) assert.equal(foldRoot(openCells(BEFORE, cells)), root(BEFORE));
});

test("a refutation deletes a claim exactly when the claim is false", () => {
  assert.equal(refute(root(AFTER), false).computed, root(AFTER));
  assert.equal(refute(root(AFTER), false).deleted, false);
  for (const lie of [[7, 1, 8, 100], [10, 1, 8, 0], BEFORE]) assert.equal(refute(root(lie), false).deleted, true);
});

test("a forged proof does nothing, whatever the claim says", () => {
  for (const claim of [AFTER, [7, 1, 8, 100]]) assert.deepEqual([refute(root(claim), true).opens, refute(root(claim), true).deleted], [false, false]);
});

test("trading around you pays on an ordinary exchange and costs money in a round", () => {
  for (let bold = 1000; bold <= YOURS; bold += 1000) {
    assert.ok(oneByOne(bold).mallory > 0);
    assert.ok(oneByOne(bold).you < oneByOne(0).you);
    assert.ok(inRound(bold).mallory < 0);
    assert.ok(Math.abs(inRound(bold).you - inRound(0).you) < 0.0005);
  }
});

test("the round's price is the one the pool stands at afterwards, inside the band", () => {
  const { price, you } = inRound(0);
  assert.ok(Math.abs((POOL.bold + YOURS) / (POOL.eth - you / 0.997) - price) < 1e-6);
  assert.ok((POOL.bold + 4 * YOURS) / POOL.eth <= 1.02 * (POOL.bold / POOL.eth), "both orders of one side fit in the band");
});

test("a deal pays what the design's own example says", () => {
  /* docs/planning/jury_design.md, section 6: 3,000 with offers of 900 and 2,100. */
  assert.deepEqual(settleDeal(900, 2100, ["payee", "payer", "payee"]), { winner: "payee", payee: 2100, payer: 3000 - 2220, jurors: 120 });
  assert.deepEqual(settleDeal(900, 2100, ["payer", "payer", "payee"]), { winner: "payer", payee: 780, payer: 2100, jurors: 120 });
});

test("a deal pays out exactly its amount, and a deposit covers what a side owes", () => {
  for (let offered = 0; offered <= 3000; offered += 100) for (let asked = 0; asked <= 3000; asked += 100) for (const vote of ["payer", "payee"]) {
    const { payee, payer, jurors } = settleDeal(offered, asked, [vote, vote, vote]);
    assert.equal(payee + payer + jurors, DEAL.amount);
    if (Math.min(payee, payer) < 0) assert.ok(jurors <= 300, "the deposit covers it");
  }
});
