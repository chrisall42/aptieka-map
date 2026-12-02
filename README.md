# Aptieka map

A mobile-first website that shows every licensed pharmacy in Latvia on a map, and lets you look up medicines.

- **Find a pharmacy:** type a town, street or pharmacy name to filter the map. Tap a pin for the address, owner, phone, directions and, where known, opening hours with "Open now" or "Closed now".
- **Look up a medicine:** type a name or active substance (for example "ibuprofen") and pick it from the list. You see:
  - whether you need a prescription,
  - the **maximum price** a pharmacy may charge for each pack (VAT included),
  - whether pharmacies report having it, with the national total of packs,
  - links to the patient leaflet and the medicine's page in the State Agency of Medicines register.
  - **the same medicine from other brands** (same active substance, form and strength), cheapest maximum price first, compared per tablet or capsule where that applies.
- **Which pharmacies have it:** the medicine panel's *See which pharmacies have it* button opens the medicine's page in the State Agency of Medicines register (in English). There, tap "… containers in … pharmacies" and filter by your town to see which pharmacies report having it. The app only links to this page; it doesn't copy it.
- **Where to get it:** after picking a medicine, tap a pharmacy. Its panel shows how many packs pharmacies across Latvia report and the maximum price. Stock in one pharmacy isn't public data, so chain pharmacies link to the chain's own website:
  - **Website search** (Mēness aptieka, BENU, Apotheka, Euroaptieka): opens the chain's search with the medicine already filled in.
  - **Medicine finder** (the same chains, plus Latvijas aptieka): opens the chain's "which pharmacy has it" page. These pages can't take the medicine name in their address, so tapping the button copies the name for you to paste.
  - Independent pharmacies: call to ask.
- **Filter medicines:** the **Filters** tab on the left edge narrows the medicine list by form (tablets, capsules, liquids and syrups, creams, inhalers and more), prescription, availability and price, and can sort by lowest price.
- **Nearest pharmacy:** tap the location button to see the nearest pharmacy and its distance (in a straight line).
- **Open now, 24 hours and favourites:** the map starts with *Open now* switched on, so it shows the pharmacies open right now. Tap it again to see all pharmacies. The other buttons under the search box show only those open 24 hours every day, or only your favourites. *Open now* and *24 hours* only include pharmacies whose hours are known (about 470 of 812). *List* shows the pharmacies on the map, nearest first once your location is set.
- **Last viewed:** tap the empty search box to see the last 3 pharmacies or medicines you opened, and tap one to open it again. Like favourites, this is saved only in this browser.
- **Favourite pharmacies:** tap ☆ in a pharmacy's panel. Favourites get an amber ★ pin. They are saved only in this browser on this device (localStorage), and nothing is sent anywhere.
- **Pharmacies around you:** once your location is set, the *Within* bar draws a 1, 3, 5 or 10 km circle and shows only the pharmacies inside it. *List* shows them nearest first, with whether each is open now and how to check the medicine you searched. All the filters combine: for example, favourites that are open now within 3 km. If the browser can't find you (common on computers), choose *Set my location on the map* and click where you are. You can also right-click the map at any time.

## Where the data comes from
Pharmacies and medicines come from the State Agency of Medicines (Zāļu valsts aģentūra, ZVA) open data on [data.gov.lv](https://data.gov.lv/dati/eng/organization/zalu-valsts-agentura). It is published under **CC0 1.0**, so it can be used for any purpose, including commercial use, with no permission needed.

Opening hours come from **OpenStreetMap**: © OpenStreetMap contributors, available under the [Open Database License (ODbL) 1.0](https://www.openstreetmap.org/copyright). See [OpenStreetMap and the ODbL](#openstreetmap-and-the-odbl) below.

| File used | ZVA data set | What the app takes from it |
|---|---|---|
| `fdu_register.csv` | Farmaceitiskās darbības uzņēmumu reģistrs | Active general pharmacies and their branches: name, owner, address, coordinates, phone |
| `HumanProducts.xml.zip` | Latvijas Zāļu reģistrs | Medicine name, active substance, prescription status, packs, maximum pharmacy price |
| `zr-prd-status.csv` | Latvijas Zāļu reģistrs | Whether pharmacies report the pack as available, and the national total |

Left out on purpose:
- Names of pharmacy managers and other people (the register includes them, the app doesn't need them).
- Anything from pharmacy chain websites. The app only links to their search pages; it doesn't read or copy them.
- **Stock in a single pharmacy.** The ZVA website shows this, but it isn't part of the open data.
- **State reimbursement (KZS).** This comes from the National Health Service (NVD) and isn't in the ZVA open data. NVD's open data on data.gov.lv covers reimbursement spending, not which medicines are reimbursed. The app links to the register page, which shows it.
There are no real shelf prices in the open data, only the **maximum** price, which is the same for every pharmacy. So the app can say which brand is cheapest, but not which pharmacy is.

The app shows a few medicines without a price. ZVA only publishes a maximum price for medicines that have one reported.

Medicine form categories (tablets, liquids and so on) are worked out by the build script from the register's form name, for example "Oral suspension" counts as a liquid.

## OpenStreetMap and the ODbL
The build script asks OpenStreetMap (through the Overpass API) for every pharmacy in and around Latvia, then pairs each register pharmacy with the closest OpenStreetMap pharmacy of the same chain within 120 m. About 470 of the 812 pharmacies get opening hours this way. The others show "Call ahead".

The ODbL asks for three things, and the project does each:
- **Credit:** the map's credits line says "Hours: © OpenStreetMap contributors (ODbL)" with a link to https://www.openstreetmap.org/copyright, and every pharmacy panel with hours says where they came from.
- **Share-alike:** `pharmacies.js` combines the hours with the register, so it is a "derivative database". Its header says it's available under the ODbL 1.0, and the site serves it as a plain file anyone can download. Keep it that way when you publish the site.
- **Keep the notice:** don't remove the ODbL lines at the top of `pharmacies.js` or the credits on the map.

`scripts/osm-pharmacies.json` is a saved copy of the last OpenStreetMap download (also ODbL). The script falls back to it when the Overpass servers are busy, which happens often.

If hours are wrong, they can be fixed at the source: each panel has a "Fix them on OpenStreetMap" link.

**The app checks for new hours by itself.** The hours in `pharmacies.js` are from the last data build, so the app also asks OpenStreetMap (the Overpass API) for the latest hours. It does this in the background when the page opens and while it stays open, at most once every 12 hours, and uses the same matching rules as the build script. The result is saved in the browser (about 100 KB), so a reload doesn't ask again. If every Overpass server is busy, the app keeps the hours it has and tries again 30 minutes later. Each pharmacy panel says when its hours were last checked ("checked today").

This is fine for a small site. Overpass is a free, shared service. If the site gets a lot of visitors, turn the live check off (delete the `checkHours(...)` lines at the bottom of `app.js`) and rebuild the data every day instead, for example with a scheduled GitHub Actions job that runs `node scripts/build-data.mjs`.

## Updating the data
**Automatically:** a GitHub Actions workflow (`.github/workflows/update-data.yml`) runs the build script every day at 05:00 UTC. It checks the result with `scripts/check-site.mjs` (enough pharmacies and medicines, files that load), and commits the new `pharmacies.js`, `medicines.js` and `scripts/osm-pharmacies.json` only if something changed. Vercel then deploys the new version by itself. To run it straight away, open the repository's **Actions** tab, pick *Update data* and click **Run workflow**. If a run fails (for example ZVA's site is down), nothing is committed and the site keeps the previous data. GitHub emails you about failed runs.

After the workflow has committed, run `git pull` before you change files on your computer, so you work on the newest data.

**By hand:** the data is a snapshot. To refresh it yourself (ZVA updates its files daily), run:

```powershell
node scripts/build-data.mjs
```

This downloads the three ZVA files and the OpenStreetMap pharmacies, then rewrites `pharmacies.js` and `medicines.js`. It needs Node.js 18 or newer. It usually takes a few seconds, or up to a few minutes when the OpenStreetMap servers are busy.

## Branches: dev and main
- **`main` is the live site.** Every commit on `main` goes to https://aptieka-map.vercel.app. Only checked work goes here.
- **`dev` is for building and trying things.** Every push to `dev` gets a Vercel preview with a fixed address (shown in the Vercel dashboard under *Deployments*, and on GitHub next to each commit), and runs the **Checks** workflow.

How a change goes live:
1. Work on `dev` (`git switch dev`), commit and push.
2. Try it on the `dev` preview address, on your phone too.
3. On GitHub, open a pull request from `dev` into `main`. The Checks run again on it.
4. When the checks are green and the preview looks right, merge it. Vercel then puts it live.

The **Checks** workflow runs `node scripts/check-site.mjs`, which you can also run on your computer. It checks that the data files load and are complete (with the licence notices), that every file `index.html` loads exists, that every element `app.js` looks for is in `index.html`, and that the JavaScript has no syntax errors. It can't click through the site, so still try the preview before merging.

The daily data update writes to `main` directly, because it runs the same checks before committing. It then merges `main` into `dev`, so `dev` always has the newest data. If that merge ever clashes with your work on `dev`, the run shows a warning and you merge `main` into `dev` yourself.

## Files
- `index.html`, `style.css`, `app.js`: the website
- `pharmacies.js`, `medicines.js`: the generated data (don't edit by hand)
- `scripts/build-data.mjs`: builds the data files from ZVA and OpenStreetMap open data
- `scripts/osm-pharmacies.json`: saved OpenStreetMap download, used when the servers are busy
- `.github/workflows/update-data.yml`: rebuilds the data every day on GitHub
- `.github/workflows/checks.yml` and `scripts/check-site.mjs`: the checks that run on `dev` and on pull requests into `main`
- `vercel.json`, `.vercelignore`: tell Vercel to serve the files as a plain website and which files to leave out
- `server.js`: a tiny local web server for trying it on your computer (it only serves this folder)

## Run it on your computer
You need [Node.js](https://nodejs.org). In this folder, run:

```powershell
node server.js
```

Then open http://localhost:8000. Press Ctrl+C in the terminal to stop it.

You can also double-click `index.html`. Everything works, but browsers only share your location on `localhost` or `https://` pages, so you'll need to set your location on the map.

**If the location button doesn't work on a computer:**
- The browser may have blocked it. Click the icon at the left of the address bar and allow location.
- On Windows, location may be off: *Settings → Privacy & security → Location*, then turn on location services and "Let desktop apps access your location".
- Or skip it: choose *Set my location on the map*, or right-click the map where you are.

## Putting it online for free
The site is just static files, so any free static host works (upload everything except `scripts/` and `server.js`):

- **Netlify Drop:** go to https://app.netlify.com/drop and drag this folder onto the page.
- **GitHub Pages:** create a repository, upload the files, then go to *Settings → Pages* and pick the `main` branch.
- **Cloudflare Pages:** create a project and upload the folder.

OpenStreetMap's tiles are fine for small, low-traffic sites. If the site gets busy, switch to a tile provider with a free tier (for example MapTiler or Stadia Maps). You only need to change the `L.tileLayer(...)` line in `app.js`.

**Visitor statistics:** the live site uses Vercel Web Analytics (switched on in the Vercel project under *Analytics*). It counts page views and visitors without cookies and without storing IP addresses, so no cookie banner is needed. It doesn't see what people search for, which medicines they open, or their favourites. These stay in the browser. The script only loads on the Vercel site, not on `localhost`. To turn it off, delete the "Vercel Web Analytics" script block at the bottom of `index.html`.

The site shows health information, so keep the notes in it: the maximum price isn't the actual shelf price, and availability is a national figure, not stock at one pharmacy.
