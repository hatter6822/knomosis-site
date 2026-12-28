/* The front page's tabs and examples. The rules are in model.js; without this
   script the page shows every tab's text one below the other. */
import {
  AFTER, BEFORE, DEAL, START, YOURS, inRound, oneByOne, pay, refute, root, settleDeal
} from "./model.js?v=264118c2";

const calm = matchMedia("(prefers-reduced-motion: reduce)");

/* ── Small helpers ──────────────────────────────────────────── */

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== false) node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

const number = (n, digits = 0) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const short = (hash) => `0x${hash.slice(0, 8)}…`;

/* A line that a screen reader hears when it changes. */
const verdict = () => el("p", { class: "verdict", role: "status" });
function say(line, good, text) {
  line.className = `verdict ${good ? "good" : "bad"}`;
  line.replaceChildren(el("span", { class: "mark", "aria-hidden": "true" }, good ? "✓" : "✕"), el("span", {}, text));
}

/* A slider with its label and its value. `redraw` runs on every change. */
let sliders = 0;
function slider(label, { min, max, step, value, unit }, redraw) {
  const id = `slider-${++sliders}`;
  const out = el("output", { for: id });
  const input = el("input", { type: "range", id, min, max, step, value });
  const show = () => {
    out.textContent = `${number(input.valueAsNumber)} ${unit}`;
    input.setAttribute("aria-valuetext", out.textContent);
  };
  input.addEventListener("input", () => { show(); redraw(); });
  show();
  return { node: el("div", { class: "slider" }, el("label", { for: id }, label), out, input), value: () => input.valueAsNumber };
}

/* One choice of several, as radio buttons. */
function choice(legend, options, picked, redraw) {
  const name = `choice-${++sliders}`;
  return {
    node: el("fieldset", { class: "choice" }, el("legend", {}, legend), el("div", {}, ...options.map(([value, text]) =>
      el("label", {}, el("input", { type: "radio", name, value, checked: value === picked && "", onchange: redraw }), el("span", {}, text))))),
    value: () => document.querySelector(`input[name="${name}"]:checked`).value
  };
}

/* ── Tabs ───────────────────────────────────────────────────── */

function makeTabs(box) {
  const panels = [...box.children];
  const list = el("div", { role: "tablist", "aria-label": box.dataset.label });
  const tabs = panels.map((panel) => {
    const heading = panel.querySelector("h3");
    heading.hidden = true;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", `tab-${panel.id}`);
    return el("button", { type: "button", role: "tab", id: `tab-${panel.id}`, "aria-controls": panel.id }, heading.textContent);
  });
  const select = (index) => panels.forEach((panel, i) => {
    panel.hidden = i !== index;
    tabs[i].setAttribute("aria-selected", String(i === index));
    tabs[i].tabIndex = i === index ? 0 : -1;
  });
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => select(i));
    tab.addEventListener("keydown", (event) => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      const next = (to + tabs.length) % tabs.length;
      select(next);
      tabs[next].focus();
    });
  });
  list.append(...tabs);
  box.prepend(list);
  const linked = () => {
    const index = panels.findIndex((panel) => `#${panel.id}` === location.hash);
    if (index >= 0) select(index);
    return index >= 0;
  };
  if (linked()) box.scrollIntoView();
  else select(0);
  addEventListener("hashchange", linked);
}

/* ── A payment ──────────────────────────────────────────────── */

function payment(box) {
  let ledger = START;
  let last = null; // the last payment that counted
  const fingerprint = () => root([ledger.balances.ada, ledger.nonces.ada, ledger.balances.ben, 0]);
  const accounts = ["ada", "ben"].map((who) => ({ who, amount: el("strong"), bar: el("span", { class: "bar" }) }));
  const checks = [["signed", "Ada signed it"], ["fresh", "It was not used before"], ["covered", "Ada has the money"]]
    .map(([key, text]) => ({ key, node: el("li", {}, text) }));
  const line = verdict();
  const hash = el("code");
  const amount = slider("Ada pays Ben", { min: 1, max: 20, step: 1, value: 3, unit: "ETH" }, () => {});
  const again = el("button", { type: "button", class: "btn", onclick: () => send(last) }, "Send the last one again");

  function draw() {
    for (const { who, amount: text, bar } of accounts) {
      text.textContent = `${ledger.balances[who]} ETH`;
      bar.style.width = `${(100 * ledger.balances[who]) / 15}%`;
    }
    again.disabled = !last;
  }
  function send(action) {
    const before = short(fingerprint());
    const result = pay(ledger, action);
    ledger = result.ledger;
    if (result.allowed) last = action;
    for (const { key, node } of checks) node.className = result.checks[key] ? "good" : "bad";
    draw();
    hash.textContent = result.allowed ? `${before} → ${short(fingerprint())}` : `${before}, as before`;
    say(line, result.allowed, result.allowed
      ? `${action.amount} ETH moved, and the state root changed with it.`
      : `Refused, because ${!result.checks.signed ? "Ben signed it, not Ada" : !result.checks.fresh ? "it already ran once" : `Ada has only ${ledger.balances.ada} ETH`}. Nothing changed.`);
  }
  const next = (signer) => ({ from: "ada", to: "ben", amount: amount.value(), nonce: ledger.nonces.ada, signer });
  function reset() {
    ledger = START;
    last = null;
    for (const { node } of checks) node.className = "";
    line.className = "verdict";
    line.textContent = "Send a payment, then try one that breaks a rule.";
    hash.textContent = short(fingerprint());
    draw();
  }

  box.append(
    el("div", { class: "controls" }, amount.node,
      el("div", { class: "buttons" },
        el("button", { type: "button", class: "btn primary", onclick: () => send(next("ada")) }, "Send"),
        el("button", { type: "button", class: "btn", onclick: () => send(next("ben")) }, "Let Ben sign it"),
        again,
        el("button", { type: "button", class: "btn plain-btn", onclick: reset }, "Start over"))),
    el("div", { class: "stage" },
      ...accounts.map(({ who, amount: text, bar }) => el("div", { class: "account" }, el("span", {}, who === "ada" ? "Ada" : "Ben"), text, el("span", { class: "track", "aria-hidden": "true" }, bar))),
      el("ul", { class: "checks" }, ...checks.map((c) => c.node)),
      line,
      el("p", { class: "small" }, "State root: ", hash)));
  reset();
}

/* ── A swap ─────────────────────────────────────────────────── */

const SVG = "http://www.w3.org/2000/svg";
function shape(tag, attrs, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
}

/* The price that each of the three trades gets, from left to right. */
function priceChart(prices, label) {
  const x = (i) => 55 + 105 * i;
  const y = (price) => 122 - ((price - 2990) / 80) * 100;
  const svg = shape("svg", { viewBox: "0 0 320 160", role: "img", "aria-label": label });
  svg.append(shape("line", { class: "axis", x1: 10, x2: 310, y1: y(3000), y2: y(3000) }), shape("text", { class: "quiet start", x: 10, y: y(3000) + 15 }, "3,000"));
  svg.append(shape("polyline", { class: "price", points: prices.map((p, i) => `${x(i)},${y(p)}`).join(" ") }));
  prices.forEach((p, i) => svg.append(
    shape("circle", { class: i === 1 ? "you" : "her", cx: x(i), cy: y(p), r: 7 }),
    shape("text", { class: i === 1 ? "you" : "", x: x(i), y: y(p) - 14 }, number(p)),
    shape("text", { class: "quiet", x: x(i), y: 156 }, ["Mallory buys", "you buy", "Mallory sells"][i])));
  return svg;
}

function swap(box) {
  const stage = el("div", { class: "versus" });
  const size = slider("Mallory trades around you with", { min: 0, max: YOURS, step: 1000, value: 10000, unit: "BOLD" }, draw);
  const money = (n) => (Math.abs(n) < 0.5 ? "gains nothing" : `${n > 0 ? "gains" : "loses"} ${number(Math.abs(n))} BOLD`);
  function side(title, result, prices, good) {
    return el("section", { class: good ? "good" : "bad" }, el("p", { class: "name" }, title),
      priceChart(prices, `Prices in BOLD for one ETH: ${prices.map((p) => number(p)).join(", ")}`),
      el("p", {}, "You get ", el("strong", {}, `${number(result.you, 3)} ETH`)),
      el("p", {}, "Mallory ", el("strong", {}, money(result.mallory))));
  }
  function draw() {
    const bold = size.value();
    const ordinary = oneByOne(bold);
    const round = inRound(bold);
    const [p0, p1, p2, p3] = ordinary.prices; // a trade's average price is between the pool's before and after it
    stage.replaceChildren(
      side("One trade after another", ordinary, [Math.sqrt(p0 * p1), Math.sqrt(p1 * p2), Math.sqrt(p2 * p3)], ordinary.mallory < 0.5),
      side("One round, one price", round, [round.price, round.price, round.price], true));
  }
  box.append(el("div", { class: "controls" }, size.node), stage);
  draw();
}

/* ── A deal ─────────────────────────────────────────────────── */

function deal(box) {
  const range = { min: 0, max: DEAL.amount, step: 100, unit: "BOLD" };
  const offered = slider("The payer offers", { ...range, value: 900 }, draw);
  const asked = slider("The worker asks for", { ...range, value: 2100 }, draw);
  const votes = ["payee", "payer", "payee"];
  const jurors = votes.map((_, i) => el("button", { type: "button", class: "juror", onclick: () => { votes[i] = votes[i] === "payer" ? "payee" : "payer"; draw(); } }));
  const jury = el("div", { class: "jury", role: "group", "aria-label": "Jurors: press one to change its vote" }, ...jurors);
  const line = verdict();
  const parts = [["payee", "Worker"], ["jurors", "Jurors"], ["payer", "Payer"]].map(([key, name]) => ({ key, name, bar: el("span", { class: `part ${key}` }), text: el("li", { class: key }) }));

  function draw() {
    const result = settleDeal(offered.value(), asked.value(), votes);
    jurors.forEach((button, i) => {
      button.className = `juror ${votes[i]}`;
      button.replaceChildren(`Juror ${i + 1} `, el("strong", {}, votes[i] === "payer" ? "picks the payer’s" : "picks the worker’s"));
      button.disabled = !result.winner;
    });
    const total = parts.reduce((sum, { key }) => sum + Math.max(result[key], 0), 0);
    for (const { key, name, bar, text } of parts) {
      bar.style.width = `${(100 * Math.max(result[key], 0)) / total}%`;
      text.textContent = result[key] < 0 ? `${name}: pays ${number(-result[key])} from the deposit` : `${name}: ${number(result[key])}`;
    }
    say(line, true, result.winner
      ? `The jury picks the ${result.winner === "payer" ? "payer’s" : "worker’s"} split, unchanged. The other side pays the jurors ${number(result.jurors)} BOLD.`
      : "The offers meet, so the middle applies and no jury is needed.");
  }
  box.append(
    el("div", { class: "controls" }, offered.node, asked.node, jury),
    el("div", { class: "stage" }, line,
      el("div", { class: "split", "aria-hidden": "true" }, ...parts.map((p) => p.bar)),
      el("ul", { class: "legend" }, ...parts.map((p) => p.text))));
  draw();
}

/* ── A false claim ──────────────────────────────────────────── */

const CLAIMS = { lie: [7, 1, 8, 100], hidden: BEFORE, truth: AFTER };

function dispute(box) {
  const figure = document.querySelector("#dispute figure");
  const list = box.querySelector(".steps");
  const texts = [...list.children].map((li) => li.textContent);
  const line = verdict();
  const values = [...figure.querySelectorAll("[data-cell]")];
  const show = (cells) => values.forEach((text, i) => { text.textContent = cells[i]; });
  const claim = choice("Somebody claims:", [["lie", "Mallory has 100 ETH"], ["hidden", "Ada never paid"], ["truth", "The truth"]], "lie", run);
  const proof = choice("You send Ethereum:", [["real", "The real cells"], ["forged", "A forged cell"]], "real", run);
  let running = 0;

  function outcome() {
    const claimed = root(CLAIMS[claim.value()]);
    const r = refute(claimed, proof.value() === "forged");
    const compare = (a, b, name) => [el("code", {}, short(a)), a === b ? " = " : " ≠ ", el("code", {}, short(b)), ` ${name}`];
    const steps = [{ good: r.opens, notes: compare(r.opened, r.start, "agreed root") }];
    if (r.opens) steps.push(
      { good: true, notes: ["Ada signed it and has 10 ETH."] },
      { good: true, notes: ["New root: ", el("code", {}, short(r.computed))] },
      { good: true, notes: compare(r.computed, claimed, "claimed root") });
    return { ...r, steps };
  }

  async function run() {
    const mine = ++running;
    const result = outcome();
    line.className = "verdict";
    line.textContent = "Ethereum is checking…";
    figure.className = "";
    show(proof.value() === "forged" ? [50, ...BEFORE.slice(1)] : BEFORE);
    const items = texts.map((text) => el("li", {}, text));
    list.replaceChildren(...items);
    for (const [i, step] of result.steps.entries()) {
      if (!calm.matches) await new Promise((done) => setTimeout(done, 450));
      if (mine !== running) return;
      items[i].className = step.good ? "good" : "bad";
      items[i].append(el("span", { class: "note-line" }, ...step.notes));
      figure.className = step.good ? `step-${i + 1}` : "misfit";
      if (i === 2) show(AFTER);
    }
    if (!result.opens) say(line, false, "The proof does not fit the agreed root. Your transaction fails, and the claim is untouched.");
    else if (result.deleted) say(line, true, "The claim was false. It is deleted, its whole bond burns, and your gas is refunded.");
    else say(line, false, "The claim is true, so the refutation fails. An honest claimant loses nothing.");
  }
  box.prepend(claim.node, proof.node);
  box.append(line);
  /* Start when it comes into view, so that the first run is seen. */
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    seen.disconnect();
    if (!running) run();
  });
  seen.observe(list);
}

for (const box of document.querySelectorAll(".tabs")) makeTabs(box);
const DEMOS = { payment, swap, deal, dispute };
for (const box of document.querySelectorAll("[data-demo]")) DEMOS[box.dataset.demo](box);
