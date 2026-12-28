/* The rules behind the examples on the front page, without the page. Each is a
   small copy of a rule of the ledger; the comments name the Lean source. */

/* ── keccak-256, the hash of the ledger's state root ────────── */

const MASK = (1n << 64n) - 1n;
const rotl = (x, n) => ((x << BigInt(n)) | (x >> BigInt(64 - n))) & MASK;
const ROUNDS = (() => { // the round constants, from their shift register
  const out = [];
  for (let round = 0, r = 1; round < 24; round++) {
    let c = 0n;
    for (let j = 0; j < 7; j++) {
      if (r & 1) c |= 1n << BigInt((1 << j) - 1);
      r = (r << 1) ^ (r & 0x80 ? 0x171 : 0);
    }
    out.push(c);
  }
  return out;
})();

function permute(a) {
  for (const constant of ROUNDS) {
    const c = [0, 1, 2, 3, 4].map((x) => a[x] ^ a[x + 5] ^ a[x + 10] ^ a[x + 15] ^ a[x + 20]);
    for (let i = 0; i < 25; i++) a[i] ^= c[(i + 4) % 5] ^ rotl(c[(i + 1) % 5], 1);
    let x = 1, y = 0, moving = a[1];
    for (let t = 1; t <= 24; t++) {
      [x, y] = [y, (2 * x + 3 * y) % 5];
      const next = a[x + 5 * y];
      a[x + 5 * y] = rotl(moving, ((t * (t + 1)) / 2) % 64);
      moving = next;
    }
    for (let row = 0; row < 25; row += 5) {
      const b = a.slice(row, row + 5);
      for (let i = 0; i < 5; i++) a[row + i] = b[i] ^ (~b[(i + 1) % 5] & MASK & b[(i + 2) % 5]);
    }
    a[0] ^= constant;
  }
}

/* The hash of a text, as 64 hexadecimal digits. */
export function keccak256(text) {
  const rate = 136;
  const input = new TextEncoder().encode(text);
  const padded = new Uint8Array((Math.floor(input.length / rate) + 1) * rate);
  padded.set(input);
  padded[input.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const state = new Array(25).fill(0n);
  const view = new DataView(padded.buffer);
  for (let block = 0; block < padded.length; block += rate) {
    for (let i = 0; i < rate / 8; i++) state[i] ^= view.getBigUint64(block + 8 * i, true);
    permute(state);
  }
  return state.slice(0, 4).map((lane) => {
    const bytes = lane.toString(16).padStart(16, "0").match(/../g);
    return bytes.reverse().join("");
  }).join("");
}

/* ── A payment: Authority/SignedAction.lean, Laws/Transfer.lean ── */

export const START = { balances: { ada: 10, ben: 5 }, nonces: { ada: 0, ben: 0 } };

/* What the ledger checks, and the ledger afterwards: the same object if any
   check fails. `action` is { from, to, amount, nonce, signer }. */
export function pay(ledger, action) {
  const checks = {
    signed: action.signer === action.from,
    fresh: action.nonce === ledger.nonces[action.from],
    covered: action.amount > 0 && action.amount <= ledger.balances[action.from]
  };
  const allowed = checks.signed && checks.fresh && checks.covered;
  if (!allowed) return { allowed, checks, ledger };
  const { from, to, amount } = action;
  const balances = { ...ledger.balances };
  balances[from] -= amount;
  balances[to] += amount;
  return { allowed, checks, ledger: { balances, nonces: { ...ledger.nonces, [from]: ledger.nonces[from] + 1 } } };
}

/* ── A state root and its refutation: FaultProof/Smt.lean, Refutation.lean ── */

/* The cells are Ada's balance, Ada's counter, Ben's balance and Mallory's balance. */
const PLACES = 8; // places in the example's tree; a cell sits at every second one
const placeOf = (cell) => 2 * cell;

const leaf = (place, value) => keccak256(`leaf ${place} ${value}`);
const node = (left, right) => keccak256(`node ${left} ${right}`);

/* All levels of the tree over the four cells' values, leaves first. */
function tree(values) {
  let level = Array.from({ length: PLACES }, (_, p) => leaf(p, p % 2 ? "" : values[p / 2]));
  const levels = [level];
  while (level.length > 1) {
    level = Array.from({ length: level.length / 2 }, (_, i) => node(level[2 * i], level[2 * i + 1]));
    levels.push(level);
  }
  return levels;
}

export const root = (values) => tree(values).at(-1)[0];

/* The cells `cells` with the hashes beside their paths: all that L1 is sent. */
export function openCells(values, cells) {
  const levels = tree(values);
  const siblings = {};
  let known = cells.map(placeOf);
  for (let height = 0; height < levels.length - 1; height++) {
    for (const i of known) if (!known.includes(i ^ 1)) siblings[`${height}.${i ^ 1}`] = levels[height][i ^ 1];
    known = [...new Set(known.map((i) => i >> 1))];
  }
  return { cells: Object.fromEntries(cells.map((c) => [c, values[c]])), siblings };
}

/* The root that opened cells lead to. It sees nothing but the proof. */
export function foldRoot({ cells, siblings }) {
  let known = new Map(Object.entries(cells).map(([c, value]) => [placeOf(c), leaf(placeOf(c), value)]));
  for (let height = 0; 1 << height < PLACES; height++) {
    const at = (i) => known.get(i) ?? siblings[`${height}.${i}`];
    known = new Map([...known.keys()].map((i) => [i >> 1, node(at(i & ~1), at(i | 1))]));
  }
  return known.get(0);
}

/* The disputed action: Ada pays Ben 3. */
export const BEFORE = [10, 0, 5, 0];
export const AFTER = [7, 1, 8, 0];
const TOUCHED = [0, 1, 2];

/* What L1 does with a refutation of `claimed`, as the steps it takes.
   `forged` is a proof whose sender changed Ada's balance. */
export function refute(claimed, forged) {
  const start = root(BEFORE);
  const proof = openCells(BEFORE, TOUCHED);
  if (forged) proof.cells[0] = 50;
  const opened = foldRoot(proof);
  if (opened !== start) return { start, opened, opens: false, deleted: false };
  const result = pay(
    { balances: { ada: proof.cells[0], ben: proof.cells[2] }, nonces: { ada: proof.cells[1], ben: 0 } },
    { from: "ada", to: "ben", amount: 3, nonce: 0, signer: "ada" }
  );
  const { balances, nonces } = result.ledger;
  const computed = foldRoot({ cells: { 0: balances.ada, 1: nonces.ada, 2: balances.ben }, siblings: proof.siblings });
  return { start, opened, opens: true, allowed: result.allowed, computed, deleted: computed !== claimed };
}

/* ── A swap round: Swaps/Round.lean ─────────────────────────── */

export const POOL = { eth: 1000, bold: 3_000_000 };
export const YOURS = 15_000; // BOLD that you swap for ETH
const PAID = 0.997; // the fee is 0.30%

/* Mallory buys with `bold` just before you and sells just after you, on an
   exchange that takes one trade after the other (x · y stays the same). */
export function oneByOne(bold) {
  let { eth: x, bold: y } = POOL;
  const prices = [y / x];
  const buy = (q) => { const out = (x * q * PAID) / (y + q * PAID); x -= out; y += q; prices.push(y / x); return out; };
  const sell = (q) => { const out = (y * q * PAID) / (x + q * PAID); y -= out; x += q; prices.push(y / x); return out; };
  const hers = buy(bold);
  const you = buy(YOURS);
  return { you, mallory: sell(hers) - bold, prices };
}

/* The same three orders in one round. `price` is `Round.num / Round.den`. */
export function inRound(bold) {
  let hers = 0, price = 0;
  for (let i = 0; i < 40; i++) { // she sells what she is paid, which depends on the price
    price = (POOL.bold + 2 * (YOURS + bold)) / (POOL.eth + 2 * hers);
    hers = (bold / price) * PAID;
  }
  return { you: (YOURS / price) * PAID, mallory: hers * price * PAID - bold, price };
}

/* ── A deal and its jury: Deals/Action.lean ─────────────────── */

export const DEAL = { amount: 3000, minPay: 10 };

/* Who gets what. `offered` and `asked` are the payee's part as the payer and
   the payee would have it; `votes` are three times "payer" or "payee". */
export function settleDeal(offered, asked, votes) {
  const gap = Math.max(asked - offered, 0);
  if (gap <= 3 * DEAL.minPay) {
    const share = Math.floor((offered + asked) / 2);
    return { winner: null, payee: share, payer: DEAL.amount - share, jurors: 0 };
  }
  const jurors = 3 * Math.max(DEAL.minPay, Math.floor(gap / 30));
  const winner = votes.filter((v) => v === "payee").length >= 2 ? "payee" : "payer";
  const share = winner === "payee" ? asked : offered;
  return {
    winner,
    payee: share - (winner === "payer" ? jurors : 0),
    payer: DEAL.amount - share - (winner === "payee" ? jurors : 0),
    jurors
  };
}
