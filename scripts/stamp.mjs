/*
 * Gives every stylesheet, script and font an address that changes with its
 * content: `style.css?v=1a2b3c4d`. GitHub Pages lets browsers keep a file for
 * a while, so without this a returning visitor gets a new page with old files.
 *
 *   npm run stamp
 *
 * `npm test` fails when an address is out of date.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/* A file comes after the files it names, because their addresses are part of it. */
const NAMING = ["assets/css/style.css", "assets/css/map.css", "assets/js/map.js", "assets/js/demos.js", "index.html", "map.html", "404.html"];

/* The files above as they should be: path -> text. `read` returns a file's bytes. */
export function stamp(read) {
  const done = new Map();
  for (const file of NAMING) {
    done.set(file, read(file).toString().replace(/(["'])([\w./-]+\.(?:css|js|woff2))(?:\?v=\w*)?\1/g, (_, quote, link) => {
      const target = link.startsWith("/") ? link.slice(1) : path.posix.join(path.posix.dirname(file), link);
      const hash = createHash("sha256").update(done.get(target) ?? read(target)).digest("hex").slice(0, 8);
      return `${quote}${link}?v=${hash}${quote}`;
    }));
  }
  return done;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [file, text] of stamp((f) => readFileSync(path.join(SITE, f)))) writeFileSync(path.join(SITE, file), text);
}
