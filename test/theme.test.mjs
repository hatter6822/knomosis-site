/* The contrast of every pair of colours that text is set in, in both themes
   (WCAG 2.2 AA: 4.5 for text, 3 for lines that carry meaning). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = ["style", "demos"].map((name) => readFileSync(new URL(`../assets/css/${name}.css`, import.meta.url), "utf8")).join("\n");
const themes = [{}, {}];
for (const [, name, a, b] of css.matchAll(/^\s*--([\w-]+): (?:light-dark\((#\w{6}), (#\w{6})\)|#\w{6});/gm)) {
  const single = css.match(new RegExp(`--${name}: (#\\w{6});`));
  themes[0][name] = a || single[1];
  themes[1][name] = b || single[1];
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const pairs = [
  ...["bg", "band", "card"].flatMap((ground) => [...["ink", "muted", "link", "gold"].map((text) => [text, ground, 4.5]), ["gold-line", ground, 3]]),
  ["good", "card", 4.5], ["bad", "card", 4.5], ["bad", "band", 3],
  ["deep-ink", "deep", 4.5], ["deep-muted", "deep", 4.5], ["gold-line", "deep", 3]
];

for (const [i, name] of ["light", "dark"].entries()) test(`the ${name} theme can be read`, () => {
  for (const [text, ground, least] of pairs) {
    const got = contrast(themes[i][text], themes[i][ground]);
    assert.ok(got >= least, `${text} on ${ground}: ${got.toFixed(2)}`);
  }
});
