// Builds pharmacies.js and medicines.js from open data:
//  - State Agency of Medicines (Zāļu valsts aģentūra, ZVA), data.gov.lv, CC0 1.0:
//    pharmacies, medicines, maximum prices, availability.
//  - OpenStreetMap, © OpenStreetMap contributors, ODbL 1.0: pharmacy opening hours.
// Nothing is read from pharmacy chain websites.
//
// Run from the project folder:   node scripts/build-data.mjs
// Needs Node 18 or newer (for the built-in fetch).

import { writeFile, readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";

// OpenStreetMap pharmacies in and around Latvia, through the Overpass API.
// The public servers are often busy, so several are tried in turn.
const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter"
];
const OSM_QUERY = '[out:json][timeout:60];nwr["amenity"="pharmacy"](55.6,20.9,58.1,28.3);out center tags;';
const OSM_CACHE = new URL("./osm-pharmacies.json", import.meta.url); // last good download, ODbL

const SOURCES = {
  pharmacies: "https://dati.zva.gov.lv/fdu-registrs/export/fdu_register.csv",
  medicines: "https://dati.zva.gov.lv/zalu-registrs/export/HumanProducts.xml.zip",
  availability: "https://dati.zva.gov.lv/zalu-registrs/export/zr-prd-status.csv"
};
const REGISTER = "https://dati.zva.gov.lv/zalu-registrs/info/";

// Chain websites, matched on the pharmacy owner. We only link to them.
//  - searchUrl: the chain's site search, where the term can go in the address ({q})
//  - finderUrl: the chain's own "which pharmacy has it" page (these are the pages
//    ZVA's register links to). They don't take a term in the address.
const CHAINS = {
  meness: { name: "Mēness aptieka", site: "menessaptieka.lv", owner: /SENTOR FARM/i,
            searchUrl: "https://www.menessaptieka.lv/meklesanas-rezultati?q={q}",
            finderUrl: "https://www.menessaptieka.lv/zalu-mekletajs" },
  benu: { name: "BENU", site: "benu.lv", owner: /BENU/i,
          searchUrl: "https://www.benu.lv/meklet?search={q}",
          finderUrl: "https://www.benu.lv/zalu-pieejamiba" },
  apotheka: { name: "Apotheka", site: "apotheka.lv", owner: /^Apotheka/i,
              searchUrl: "https://www.apotheka.lv/catalogsearch/result/?q={q}",
              finderUrl: "https://www.apotheka.lv/zalu-pieejamiba-aptiekas" },
  latvijas: { name: "Latvijas aptieka", site: "latvijasaptiekas.lv", owner: /LATVIJAS APTIEKA/i,
              finderUrl: "https://latvijasaptiekas.lv/produkti/" },
  euro: { name: "Euroaptieka", site: "euroaptieka.lv", owner: /EUROAPTIEKA/i,
          searchUrl: "https://www.euroaptieka.lv/meklet/rezultati?q={q}",
          finderUrl: "https://www.euroaptieka.lv/medikamentu-pieejamiba" }
};

const today = new Date().toISOString().slice(0, 10);

async function download(url) {
  process.stdout.write("Downloading " + url + " … ");
  const res = await fetch(url, { headers: { "User-Agent": "aptieka-map data build" } });
  if (!res.ok) throw new Error(url + " answered " + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  console.log((buf.length / 1e6).toFixed(1) + " MB");
  return buf;
}

// ---------- OpenStreetMap opening hours ----------
async function downloadOsm() {
  for (let round = 0; round < 3; round++) {
    for (const url of OVERPASS) {
      try {
        process.stdout.write("Asking OpenStreetMap (" + new URL(url).host + ") for pharmacy opening hours … ");
        const res = await fetch(url, {
          method: "POST",
          headers: { "User-Agent": "aptieka-map data build", "Content-Type": "application/x-www-form-urlencoded" },
          body: "data=" + encodeURIComponent(OSM_QUERY),
          signal: AbortSignal.timeout(90000)
        });
        if (!res.ok) throw new Error("answered " + res.status);
        const json = await res.json();
        const list = json.elements.map((e) => ({
          osm: e.type + "/" + e.id,
          lat: e.lat ?? e.center?.lat,
          lng: e.lon ?? e.center?.lon,
          name: e.tags.name || "",
          brand: e.tags.brand || "",
          hours: (e.tags.opening_hours || "").replace(/^opening_hours\s*=\s*/, "").trim() // fixes a common tagging slip
        })).filter((e) => e.lat != null);
        console.log(list.length + " pharmacies");
        await writeFile(OSM_CACHE, JSON.stringify({ date: today, license: "ODbL 1.0, © OpenStreetMap contributors", pharmacies: list }));
        return { date: today, list };
      } catch (err) {
        console.log("failed (" + err.message + ")");
      }
    }
    if (round < 2) { console.log("Waiting 20 s before trying again …"); await new Promise((r) => setTimeout(r, 20000)); }
  }
  try {
    const cached = JSON.parse(await readFile(OSM_CACHE, "utf8"));
    console.log("Using the saved OpenStreetMap download from " + cached.date + ".");
    return { date: cached.date, list: cached.pharmacies };
  } catch {
    console.log("No OpenStreetMap data available; pharmacies will have no opening hours.");
    return null;
  }
}

function osmChain(o) {
  const s = (o.brand + " " + o.name).toLowerCase();
  if (/m[eē]ness/.test(s)) return "meness";
  if (/benu/.test(s)) return "benu";
  if (/apotheka/.test(s)) return "apotheka";
  if (/latvijas aptieka/.test(s)) return "latvijas";
  if (/euroaptieka/.test(s)) return "euro";
  return null;
}

function metres(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * R;
}

// Pairs each register pharmacy with the closest OpenStreetMap pharmacy that has
// opening hours, within 120 m and of the same chain. Each one is used once.
function addOpeningHours(pharmacies, osm) {
  const withHours = osm.list.filter((o) => o.hours);
  const pairs = [];
  for (const p of pharmacies) {
    const num = (p.name.match(/\d+/) || [])[0];
    for (const o of withHours) {
      const d = metres(p, o);
      if (d > 120) continue;
      const oc = osmChain(o);
      if (p.chain && oc && p.chain !== oc) continue;           // different chains
      if (!p.chain && oc) continue;                            // independent vs. chain
      const onum = (o.name.match(/\d+/) || [])[0];
      const score = d + (num && onum && num !== onum ? 60 : 0) + (p.chain && !oc ? 30 : 0);
      pairs.push({ p, o, score });
    }
  }
  pairs.sort((a, b) => a.score - b.score);
  const usedP = new Set(), usedO = new Set();
  for (const { p, o } of pairs) {
    if (usedP.has(p) || usedO.has(o)) continue;
    usedP.add(p); usedO.add(o);
    p.hours = o.hours;
    p.osm = o.osm;
  }
  return usedP.size;
}

// ---------- Medicine form categories ----------
// Ordered: the first match wins. Tested on the register's English form names.
const FORM_CATEGORIES = [
  ["injection", /inject|infusion|parenteral|dialys|haemo|implant|intravesical|instillation|radiopharm|sealant|endotrache/i],
  ["inhaler", /inhal|nebuli|medicinal gas/i],
  ["eyeearnose", /\beye|\bear\b|nasal/i],
  ["rectalvaginal", /rectal|vaginal|suppositor|pessary|urethral|intrauterine/i],
  ["skin", /cream|ointment|gel|cutaneous|transdermal|plaster|patch|shampoo|nail|foam/i],
  ["capsule", /capsule/i],
  ["tablet", /tablet|lozenge|lyophilisate|film|chewing-gum|pillules/i],
  ["powder", /^(coated |prolonged-release )?(powder|granules)|oral powder/i],
  ["liquid", /oral|syrup|drops|gargle|sublingual spray|oromucosal/i]
];
function formCategory(form) {
  for (const [key, re] of FORM_CATEGORIES) if (re.test(form)) return key;
  return "other";
}

// ---------- CSV ----------
function parseCsv(text) {
  const rows = [];
  let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f.replace(/\r$/, "")); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift().map((h) => h.replace(/^﻿/, "").trim());
  return rows.filter((r) => r.length > 1)
    .map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

// ---------- ZIP (one file, stored or deflated) ----------
function unzipFirst(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("Not a zip file");
  const cd = buf.readUInt32LE(eocd + 16);              // central directory offset
  const method = buf.readUInt16LE(cd + 10);
  const size = buf.readUInt32LE(cd + 20);              // compressed size
  const local = buf.readUInt32LE(cd + 42);             // local header offset
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + size);
  if (method === 0) return data;
  if (method === 8) return inflateRawSync(data);
  throw new Error("Unsupported zip compression " + method);
}

// ---------- XML ----------
function decode(s) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&amp;/g, "&").trim();
}
function fields(block) {
  const out = {};
  for (const m of block.matchAll(/<([a-z_]+)>([\s\S]*?)<\/\1>/g)) out[m[1]] = decode(m[2]);
  return out;
}

// ---------- Pharmacies ----------
function chainOf(owner) {
  for (const [key, c] of Object.entries(CHAINS)) if (c.owner.test(owner)) return key;
  return null;
}

// "AS “SENTOR FARM APTIEKAS” Mēness aptieka 186" → "Mēness aptieka 186"
function shortName(name) {
  let m, s = name.replace(/[“”„]/g, '"').replace(/\s+/g, " ").trim();
  // Drop the legal form in front: "AS", "SIA", "Sabiedrība ar ierobežotu atbildību"
  s = s.replace(/^(AS|SIA|Sabiedrības? ar ierobežotu atbildību)\s+/i, "");
  if ((m = s.match(/^"(.+)",? SIA$/))) {
    s = m[1];                                       // "X APTIEKA" SIA
  } else if ((m = s.match(/^"(.+?)"+ (.+)$/))) {    // "COMPANY" Pharmacy name
    const company = m[1].replace(/"/g, ""), rest = m[2];
    if (/^aptieka$/i.test(rest)) s = /aptieka/i.test(company) ? company : company + " aptieka";
    else if (/^aptieka "/.test(rest)) s = rest;      // aptieka "Roja"
    else if (/^[a-zāčēģīķļņšūž]/.test(rest)) s = company + " " + rest; // "aptiekas Slates filiāle"
    else s = rest;
  } else if ((m = s.match(/^[^"]*?,? SIA (.+)$/))) {
    s = m[1];                                       // Company SIA Pharmacy
  } else if ((m = s.match(/^[^"]+ "([^"]+)"$/)) && !/aptiek/i.test(s.slice(0, s.indexOf('"')))) {
    s = m[1];                                       // Owner "PHARMACY"
  }
  s = s.replace(/^.*?sabiedrības ar ierobežotu atbildību\s+/i, "");
  s = s.replace(/^"(.+)"$/, "$1").trim();           // "Sproģes aptieka "Baiba"" → Sproģes aptieka "Baiba"
  // "RŪJIENAS APTIEKA" → "Rūjienas aptieka" (leave short codes like "K.I." alone)
  s = s.replace(/\bAPTIEKA(S)?\b/g, (w) => w.toLowerCase())
    .replace(/[A-ZĀČĒĢĪĶĻŅŠŪŽ]{5,}/g, (w) => w.charAt(0) + w.slice(1).toLowerCase());
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function phone(p) {
  p = (p || "").split(/[,;/]/)[0].trim(); // some entries list two numbers; keep the first
  const d = p.replace(/[^\d+]/g, "");
  if (/^\d{8}$/.test(d)) return "+371 " + d;
  if (/^\+371\d{8}$/.test(d)) return "+371 " + d.slice(4);
  return null; // incomplete numbers in the register are left out
}

function buildPharmacies(rows) {
  const skipped = { closed: 0, noLocation: 0 };
  const list = [];
  for (const r of rows) {
    if (r.object_type !== "5" && r.object_type !== "6") continue; // general pharmacies and their branches
    if (r.lic_status !== "4" || r.suspended === "1" || (r.valid_to && r.valid_to < today)) { skipped.closed++; continue; }
    const lat = parseFloat(r.object_coord_y), lng = parseFloat(r.object_coord_x);
    if (!isFinite(lat) || !isFinite(lng)) { skipped.noLocation++; continue; }
    const p = {
      id: "z" + r.object_id,
      name: shortName(r.object_name),
      owner: r.pharm_owner_name,
      address: r.object_addr_nice,
      lat: +lat.toFixed(5), lng: +lng.toFixed(5)
    };
    const chain = chainOf(r.pharm_owner_name);
    if (chain) p.chain = chain;
    // "Aptieka - 24" run by Euroaptieka → "Euroaptieka - 24"
    if (chain && /^aptieka\b/i.test(p.name)) p.name = CHAINS[chain].name + p.name.slice(7);
    if (r.object_type === "6") p.branch = true;
    const tel = phone(r.object_phone);
    if (tel) p.phone = tel;
    list.push(p); // pharm_manager and other personal names are left out on purpose
  }
  list.sort((a, b) => a.name.localeCompare(b.name, "lv", { numeric: true }));
  return { list, skipped };
}

// ---------- Medicines ----------
function rxOf(legal) {
  if (/bez receptes/i.test(legal)) return "otc";
  if (/^Pr/i.test(legal)) return legal.replace(/\s+/g, " ");
  return legal || "";
}

function buildMedicines(xml, status) {
  const stock = new Map(status.map((s) => [s.product_id, s]));
  const byAuth = new Map();
  let packs = 0;
  for (const block of xml.split("<product>").slice(1)) {
    const f = fields(block.slice(0, block.indexOf("</product>")));
    if (f.status !== "1" || f.prd_removed !== "0") continue;
    const s = stock.get(f.product_id) || {};
    const price = f.product_price_with_vat_eur ? parseFloat(f.product_price_with_vat_eur) : null;
    const inPharm = s.stock_status_pharm === "1";
    const inWholesale = s.stock_status === "1";
    if (price === null && !inPharm && !inWholesale) continue; // not on the market right now

    const key = f.authorisation_no || f.product_id;
    let m = byAuth.get(key);
    if (!m) {
      const page = f.package_leaflet ? f.package_leaflet.replace(/\/pil$/, "") : REGISTER + key;
      m = {
        id: key,
        name: f.medicine_name || f.original_name,
        // EU-authorised medicines are named without strength or form ("Abilify")
        detail: /\d/.test(f.medicine_name || "") ? undefined
          : [f.strength_lv, (f.pharmaceutical_form_lv || "").toLowerCase()].filter(Boolean).join(" ") || undefined,
        sub: f.active_substance,
        form: f.pharmaceutical_form || f.pharmaceutical_form_lv,
        str: (f.strength || "").replace(/\s+/g, " ").trim() || undefined, // used to find equivalent medicines
        cat: formCategory(f.pharmaceutical_form || ""),
        rx: rxOf(f.legal_status),
        atc: f.atc_code,
        url: page, // the leaflet is at url + "/pil"
        packs: []
      };
      byAuth.set(key, m);
    }
    const pack = { id: f.product_id, pack: f.package, price };
    const size = parseFloat(f.package_size);
    if (size > 0) pack.n = size; // units in the pack, for price per unit
    if (inPharm) pack.pharm = Math.round(parseFloat(s.stock_total_pharm) || 0) || 1; // packs reported in pharmacies
    else pack.pharm = 0;
    m.packs.push(pack);
    packs++;
  }
  const list = [...byAuth.values()];
  for (const m of list) m.packs.sort((a, b) => (a.price ?? 1e9) - (b.price ?? 1e9));
  list.sort((a, b) => a.name.localeCompare(b.name, "lv"));
  return { list, packs };
}

// ---------- Main ----------
const [fduBuf, zipBuf, statusBuf] = await Promise.all(
  [SOURCES.pharmacies, SOURCES.medicines, SOURCES.availability].map(download)
);

const source = {
  name: "Zāļu valsts aģentūra (State Agency of Medicines)",
  url: "https://data.gov.lv/dati/eng/organization/zalu-valsts-agentura",
  license: "CC0 1.0",
  date: today
};
const header = (what) =>
  "// " + what + " from Zāļu valsts aģentūra open data (CC0 1.0), built " + today + ".\n" +
  "// Generated by scripts/build-data.mjs. Don't edit by hand; run the script again.\n";

const ph = buildPharmacies(parseCsv(fduBuf.toString("utf8")));
const osm = await downloadOsm();
const matched = osm ? addOpeningHours(ph.list, osm) : 0;
if (osm) source.osm = { date: osm.date, license: "ODbL 1.0", url: "https://www.openstreetmap.org/copyright" };
const chainsOut = Object.fromEntries(Object.entries(CHAINS).map(([k, c]) => {
  const { owner, ...rest } = c;
  return [k, rest];
}));
await writeFile("pharmacies.js",
  header("Pharmacies") +
  "//\n" +
  "// The \"hours\" and \"osm\" fields come from OpenStreetMap, © OpenStreetMap contributors,\n" +
  "// and are available under the Open Database License (ODbL) 1.0:\n" +
  "// https://www.openstreetmap.org/copyright. Because this file combines them with the\n" +
  "// pharmacy list, the file as a whole is made available under the ODbL 1.0 too.\n" +
  "window.DATA_SOURCE = " + JSON.stringify(source) + ";\n" +
  "window.CHAINS = " + JSON.stringify(chainsOut, null, 1) + ";\n" +
  "window.PHARMACIES = [\n" + ph.list.map((p) => JSON.stringify(p)).join(",\n") + "\n];\n");
console.log("pharmacies.js: " + ph.list.length + " pharmacies (" + ph.skipped.closed +
  " closed or suspended and " + ph.skipped.noLocation + " without coordinates left out), " +
  matched + " with opening hours from OpenStreetMap");

const xml = unzipFirst(zipBuf).toString("utf8");
const med = buildMedicines(xml, parseCsv(statusBuf.toString("utf8")));
await writeFile("medicines.js",
  header("Medicines, maximum prices and availability") +
  "window.MEDICINES = [\n" + med.list.map((m) => JSON.stringify(m)).join(",\n") + "\n];\n");
console.log("medicines.js: " + med.list.length + " medicines, " + med.packs + " packs");
