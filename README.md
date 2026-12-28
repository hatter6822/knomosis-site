# knomosis-site

The website of [Knomosis](https://github.com/swva-technologies/Knomosis), at
[knomosis.org](https://knomosis.org). It is plain HTML, CSS and JavaScript:
no framework, no build step, no dependencies, and no requests to other hosts.

| Path | What it is |
|---|---|
| `index.html` | The front page: what Knomosis is, examples to try, what is proved, what you still have to trust, where it stands |
| `map.html` | The code map: what each module and declaration uses, and what uses it |
| `404.html` | The page for a wrong address |
| `assets/js/model.js` | The examples' rules: small copies of the ledger's own, without the page |
| `assets/js/demos.js` | The examples and the tabs of the front page |
| `assets/js/graph.js` | The map's queries, without the page |
| `assets/js/map.js` | The map page itself |
| `assets/js/site.js`, `theme.js` | The header on every page; the saved theme, before the first paint |
| `assets/css/` | `style.css` for every page, `demos.css` for the front page's examples, `map.css` for the map |
| `data/` | Made by `scripts/sync.mjs`; do not edit |

## Bring it up to date with Knomosis

```bash
npm run sync ../Knomosis   # a clean checkout of the main branch
npm test
```

The script reads the checkout's `codemaps/` and its sources. It writes the
three maps in `data/map/`, writes the version, the commit and the counts to
`data/facts.json`, and puts those into each `<data data-fact="…">` of the pages.
Links to the source name that commit, so their line numbers stay right.

The rest of the text is written by hand. When you change it, take the facts
from these files of Knomosis, which its own rules keep current:

- `README.md` and `docs/TRUST_MODEL.md`: what is claimed, and what is not
- `docs/planning/statements/headlines.md`: what each theorem says exactly
- `docs/planning/remediation_plan.md`: what comes next
- `LegalKernel/Swaps/Round.lean` and `LegalKernel/Deals/Action.lean`: the rules
  that `assets/js/model.js` copies for the swap and the deal

## How the map finds its links

Knomosis's codemaps list the names that a declaration mentions, not which
declaration each one means. The script takes the module's own declaration of
that name, or else the one fewest imports away. When two are equally near, it
draws no link: a missing link is better than a wrong one.

Every view has an address, for example
`map.html?codebase=lean&module=LegalKernel.Kernel&decl=impl_refines_spec`.

## Work on it

```bash
npm run serve   # http://localhost:8080
npm run stamp   # after a change to a stylesheet, a script or a font
npm test        # Node's own test runner; nothing to install
```

Browsers keep files for a while. `npm run stamp` puts a hash of each stylesheet,
script and font into every link to it, so that a changed file has a new address
and nobody gets a new page with old files.

The tests check that every link into the map finds its target, that every
number is the counted one, that every file a page names exists, and that every
pair of text and background colours meets WCAG AA in both themes. GitHub runs
them on each pull request, and publishes `main` when they pass.

## Licence

GPL-3.0-or-later. The feather contains the Ethereum symbol by the Ethereum
Foundation, under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
The font, Source Serif 4, is under the SIL Open Font License
(`assets/fonts/LICENSE.txt`).
