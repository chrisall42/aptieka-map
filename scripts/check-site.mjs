// Quick checks that the site isn't broken. Run with: node scripts/check-site.mjs
// Used by GitHub Actions before anything reaches the main branch.
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";

const problems = [];
const ok = (msg) => console.log("  ok  " + msg);
const fail = (msg) => { problems.push(msg); console.log("  !!  " + msg); };

// 1. The data files load and hold a sensible amount of data
const window = {};
try {
  vm.runInNewContext(readFileSync("pharmacies.js", "utf8"), { window });
  vm.runInNewContext(readFileSync("medicines.js", "utf8"), { window });
} catch (err) {
  fail("a data file doesn't load: " + err.message);
}
const ph = window.PHARMACIES || [], med = window.MEDICINES || [];
const withHours = ph.filter((p) => p.hours).length;
if (ph.length >= 600) ok(ph.length + " pharmacies (" + withHours + " with hours)"); else fail("only " + ph.length + " pharmacies");
if (med.length >= 3000) ok(med.length + " medicines"); else fail("only " + med.length + " medicines");
if (ph.some((p) => typeof p.lat !== "number" || typeof p.lng !== "number" || !p.name)) fail("a pharmacy has no name or coordinates");
if (!window.DATA_SOURCE || !window.DATA_SOURCE.license) fail("DATA_SOURCE (licence credit) is missing");
if (!/ODbL/.test(readFileSync("pharmacies.js", "utf8").slice(0, 2000))) fail("the ODbL notice at the top of pharmacies.js is missing");

// 2. Files that index.html loads from this folder exist
const html = readFileSync("index.html", "utf8");
const local = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]).filter((f) => !f.startsWith("//"));
const missing = local.filter((f) => !existsSync(f));
if (missing.length) fail("index.html loads missing files: " + missing.join(", ")); else ok("index.html: all " + local.length + " local files exist");

// 3. Every element app.js looks up by id exists in index.html
const app = readFileSync("app.js", "utf8");
const ids = new Set([...app.matchAll(/(?:\$|getElementById)\("([\w-]+)"\)/g)].map((m) => m[1]));
const htmlIds = new Set([...html.matchAll(/\bid="([\w-]+)"/g)].map((m) => m[1]));
const lost = [...ids].filter((id) => !htmlIds.has(id));
if (lost.length) fail("app.js uses ids that index.html doesn't have: " + lost.join(", ")); else ok("app.js: all " + ids.size + " element ids exist");

// 4. The JavaScript parses
for (const f of ["app.js", "server.js"]) {
  try { new vm.Script(readFileSync(f, "utf8"), { filename: f }); ok(f + " parses"); }
  catch (err) { fail(f + " has a syntax error: " + err.message); }
}

if (problems.length) {
  console.log("\n" + problems.length + " problem(s) found.");
  process.exit(1);
}
console.log("\nAll checks passed.");
