(function () {
  "use strict";

  var PHARMACIES = window.PHARMACIES || [];
  var MEDICINES = window.MEDICINES || [];
  var CHAINS = window.CHAINS || {};
  var SOURCE = window.DATA_SOURCE;

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    q: $("q"), clear: $("clear"), results: $("results"), summary: $("summary"), nearest: $("nearest"),
    sheet: $("sheet"), title: $("sheet-title"), meta: $("sheet-meta"), owner: $("sheet-owner"),
    distance: $("sheet-distance"), search: $("sheet-search"), nosearch: $("sheet-nosearch"),
    call: $("call"), route: $("route"), close: $("close"), locate: $("locate"),
    med: $("med"), medTitle: $("med-title"), medSub: $("med-sub"), medRx: $("med-rx"),
    medPacks: $("med-packs"), medPil: $("med-pil"), medReg: $("med-reg"),
    medClose: $("med-close"), medMap: $("med-map"),
    hoursWrap: $("sheet-hours"), hoursList: $("sheet-hours-list"), openNow: $("sheet-open"),
    osmLink: $("sheet-osm"), noHours: $("sheet-nohours"), pickloc: $("pickloc"),
    finder: $("sheet-finder"), finderNote: $("sheet-finder-note"),
    medWhere: $("med-where"), medWhereLink: $("med-where-link"), availZva: $("sheet-avail-zva"),
    avail: $("sheet-avail"), availTitle: $("sheet-avail-title"), availNat: $("sheet-avail-nat"), availHere: $("sheet-avail-here"),
    medAlts: $("med-alts"), medAltsList: $("med-alts-list"), medAltsNote: $("med-alts-note"),
    radius: $("radius"), list: $("list"), listTitle: $("list-title"), listItems: $("list-items"), listClose: $("list-close"),
    fTab: $("filters-tab"), fCount: $("filters-count"), fPanel: $("filters"), fClose: $("filters-close"),
    fForms: $("f-forms"), fAvail: $("f-avail"), fPrice: $("f-price"), fTotal: $("f-total"),
    fReset: $("f-reset"), fShow: $("f-show")
  };

  // Medicine form categories (the build script sets "cat" on each medicine)
  var CATEGORIES = [
    ["tablet", "Tablets"], ["capsule", "Capsules"], ["liquid", "Liquids, syrups & drops"],
    ["powder", "Powders & granules"], ["skin", "Creams, gels & patches"], ["eyeearnose", "Eye, ear & nose"],
    ["inhaler", "Inhalers"], ["rectalvaginal", "Suppositories & vaginal"], ["injection", "Injections & infusions"],
    ["other", "Other"]
  ];

  var filters = { cats: [], rx: "all", avail: false, price: false, sort: "best" };

  var state = {
    selectedId: null,  // pharmacy open in the sheet
    textIds: null,     // pharmacies matching the typed town/street/name (null = no filter)
    term: "",          // product to search for on the pharmacy's own website
    med: null,         // medicine picked from the list
    radius: 0,         // km around you to show (0 = all)
    openNow: true,     // only pharmacies open right now (the map starts this way)
    allDay: false,     // only pharmacies open 24 hours, every day
    favOnly: false,    // only favourite pharmacies
    user: null         // { lat, lng } once location is shared
  };

  // ---------- Map ----------
  var map = L.map("map", { zoomControl: false, zoomSnap: 0.25 }).setView([56.88, 24.6], 7);
  L.control.zoom({ position: "topright" }).addTo(map);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  if (SOURCE) {
    map.attributionControl.addAttribution(
      'Data: <a href="' + SOURCE.url + '" title="Updated ' + SOURCE.date + '">Zāļu valsts aģentūra</a> (' + SOURCE.license + ")"
    );
    if (SOURCE.osm) {
      map.attributionControl.addAttribution(
        'Hours: <a href="' + SOURCE.osm.url + '">© OpenStreetMap contributors</a> (' + SOURCE.osm.license.replace(" 1.0", "") + ")"
      );
    }
  }

  var cluster = L.markerClusterGroup({
    showCoverageOnHover: false,
    maxClusterRadius: 45,
    disableClusteringAtZoom: 16,
    iconCreateFunction: function (c) {
      var n = c.getChildCount();
      var size = n < 10 ? 38 : n < 50 ? 44 : 50;
      return L.divIcon({
        className: "cluster-wrap",
        html: '<div class="cluster" style="width:' + size + "px;height:" + size + 'px"><span>' + n + "</span></div>",
        iconSize: [size, size]
      });
    }
  }).addTo(map);

  // ---------- Favourites (saved in this browser only) ----------
  var FAV_KEY = "aptieka-map:favourites";
  var favs = {};
  try {
    (JSON.parse(localStorage.getItem(FAV_KEY)) || []).forEach(function (id) { favs[id] = true; });
  } catch (e) { /* storage blocked or empty */ }
  function isFav(id) { return !!favs[id]; }
  function saveFavs() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(Object.keys(favs))); } catch (e) { /* private mode */ }
  }

  var markers = {};
  PHARMACIES.forEach(function (p) {
    var m = L.marker([p.lat, p.lng], {
      icon: pinIcon("", isFav(p.id)),
      title: p.name + ", " + p.address,
      alt: p.name,
      keyboard: true
    });
    m.on("click", function () { openPharmacy(p.id); });
    markers[p.id] = m;
  });
  cluster.addLayers(PHARMACIES.map(function (p) { return markers[p.id]; }));

  fitTo(PHARMACIES);
  map.on("click", function (e) {
    if (picking) { setUser(e.latlng.lat, e.latlng.lng); stopPicking(); return; }
    hideResults(); closeSheets(); closeFilters();
  });
  // Right-click (or long-press) on the map: "I'm here"
  map.on("contextmenu", function (e) { setUser(e.latlng.lat, e.latlng.lng); stopPicking(); });

  function pinIcon(cls, fav) {
    return L.divIcon({
      className: "pin-wrap",
      html: '<div class="pin ' + cls + (fav ? " fav" : "") + '"><span>' + (fav ? "★" : "+") + "</span></div>",
      iconSize: [36, 36],
      iconAnchor: [4, 40] // the pin's point sits on the location
    });
  }

  function fitTo(list, extra) {
    var pts = list.map(function (p) { return [p.lat, p.lng]; });
    if (extra) pts.push(extra);
    if (!pts.length) return;
    if (pts.length === 1) { map.setView(pts[0], 16); return; }
    map.fitBounds(L.latLngBounds(pts), {
      paddingTopLeft: [24, 210],   // room for the search bar and buttons
      paddingBottomRight: [24, 40],
      maxZoom: 15
    });
  }

  // ---------- Helpers ----------
  function norm(s) {
    // lower case and strip Latvian accents, so "riga" finds "Rīga"
    return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  }
  function byId(id) {
    for (var i = 0; i < PHARMACIES.length; i++) if (PHARMACIES[i].id === id) return PHARMACIES[i];
    return null;
  }
  function chainOf(p) { return (p.chain && CHAINS[p.chain]) || null; }
  function searchUrl(p, term) {
    var c = chainOf(p);
    return c && c.searchUrl ? c.searchUrl.replace("{q}", encodeURIComponent(term)) : null;
  }
  function euro(n) { return "€" + n.toFixed(2); }
  // The medicine's page in the ZVA register, in English. Its "… packs in … pharmacies"
  // line opens a list of the pharmacies that report having it (ZVA's own page; we only link to it).
  function registerUrlEn(m) { return m.url.replace("/zalu-registrs/info/", "/zalu-registrs/en/info/"); }
  function fullName(m) { return m.detail ? m.name + " " + m.detail : m.name; }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Prescription status from the register's "legal_status"
  function rxInfo(rx) {
    if (rx === "otc") return { cls: "otc", short: "No prescription", text: "No prescription needed" };
    if (rx === "Pr.") return { cls: "rx", short: "Prescription", text: "Prescription needed" };
    if (/^Pr/.test(rx)) return { cls: "rx", short: "Prescription", text: "Prescription needed, with special rules (" + rx + ")" };
    return { cls: "", short: rx || "Unknown", text: rx || "Prescription status not given" };
  }

  // The words to type into a pharmacy's own search: the name up to the strength,
  // e.g. "Ibuprofen B.Braun 400 mg šķīdums" → "Ibuprofen B.Braun"
  function searchTermOf(m) {
    var t = m.name.split(/\s\d/)[0].trim();
    return t.length >= 3 ? t : m.name;
  }

  // ---------- Medicine search ----------
  var medIndex = null;
  function buildIndex() {
    medIndex = MEDICINES.map(function (m) {
      var minPrice = null, pharm = 0;
      m.packs.forEach(function (k) {
        if (k.price != null && (minPrice === null || k.price < minPrice)) minPrice = k.price;
        pharm += k.pharm || 0;
      });
      m.minPrice = minPrice;
      m.pharmTotal = pharm;
      return { m: m, n: norm(fullName(m)), s: norm(m.sub) };
    });
  }

  function passesFilters(m) {
    if (filters.cats.length && filters.cats.indexOf(m.cat) === -1) return false;
    if (filters.rx === "otc" && m.rx !== "otc") return false;
    if (filters.rx === "rx" && m.rx === "otc") return false;
    if (filters.avail && !m.pharmTotal) return false;
    if (filters.price && m.minPrice == null) return false;
    return true;
  }

  // q can be "" when only filters are set: then every medicine that passes them is listed
  function findMedicines(q) {
    if (!medIndex) buildIndex();
    var hits = [];
    medIndex.forEach(function (x) {
      if (!passesFilters(x.m)) return;
      var score;
      if (q === "") score = 0;
      else if (x.n.indexOf(q) === 0) score = 0;            // name starts with it
      else if (x.n.indexOf(" " + q) !== -1) score = 1;     // a word in the name starts with it
      else if (x.s.indexOf(q) === 0) score = 2;            // active substance starts with it
      else if (x.n.indexOf(q) !== -1 || x.s.indexOf(q) !== -1) score = 3;
      else return;
      if (!x.m.pharmTotal) score += 0.5; // available ones first
      hits.push({ m: x.m, score: score });
    });
    hits.sort(filters.sort === "price"
      ? function (a, b) { return (a.m.minPrice == null ? 1e9 : a.m.minPrice) - (b.m.minPrice == null ? 1e9 : b.m.minPrice) || a.score - b.score; }
      : function (a, b) { return a.score - b.score || a.m.name.localeCompare(b.m.name, "lv"); });
    return { total: hits.length, list: hits.slice(0, 30).map(function (h) { return h.m; }) };
  }

  function filtersActive() {
    return filters.cats.length + (filters.rx !== "all") + filters.avail + filters.price;
  }
  function filterSummary() {
    var parts = filters.cats.map(function (k) {
      for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i][0] === k) return CATEGORIES[i][1];
      return k;
    });
    if (filters.rx === "otc") parts.push("No prescription");
    if (filters.rx === "rx") parts.push("Prescription");
    if (filters.avail) parts.push("In pharmacies");
    if (filters.price) parts.push("Has a maximum price");
    return parts.join(", ");
  }

  var lastHits = [];
  function renderResults(hits) {
    lastHits = hits.list;
    els.results.textContent = "";
    if (filtersActive()) {
      var head = el("li", "result-filters");
      head.appendChild(el("span", null, "Filters: " + filterSummary()));
      var change = el("button", "linkbtn", "Change");
      change.type = "button";
      change.addEventListener("click", function () { hideResults(); openFilters(); });
      head.appendChild(change);
      els.results.appendChild(head);
    }
    if (!hits.list.length) {
      if (!filtersActive()) { hideResults(); return; }
      els.results.appendChild(el("li", "result-more", "No medicines match these filters."));
      els.results.hidden = false;
      els.q.setAttribute("aria-expanded", "true");
      return;
    }
    hits.list.forEach(function (m, i) {
      var li = el("li", "result");
      li.id = "res-" + i;
      li.setAttribute("role", "option");
      li.tabIndex = -1;
      li.appendChild(el("span", "r-name", fullName(m)));
      var info = el("span", "r-info");
      var rx = rxInfo(m.rx);
      info.appendChild(el("span", "tag " + rx.cls, rx.short));
      if (m.form) info.appendChild(el("span", "r-form", m.form));
      if (m.minPrice != null) info.appendChild(el("span", null, (m.packs.length > 1 ? "max from " : "max ") + euro(m.minPrice)));
      info.appendChild(el("span", m.pharmTotal ? "avail yes" : "avail no", m.pharmTotal ? "In pharmacies" : "Not reported in pharmacies"));
      li.appendChild(info);
      if (m.sub) li.appendChild(el("span", "r-sub", m.sub));
      li.addEventListener("click", function () { openMedicine(m); });
      els.results.appendChild(li);
    });
    if (hits.total > hits.list.length) {
      els.results.appendChild(el("li", "result-more", "Showing " + hits.list.length + " of " + hits.total + ". Type more to narrow it down."));
    }
    els.results.hidden = false;
    els.q.setAttribute("aria-expanded", "true");
  }

  function hideResults() {
    els.results.hidden = true;
    els.q.setAttribute("aria-expanded", "false");
  }

  // ---------- Last viewed (saved in this browser only) ----------
  // The 3 pharmacies or medicines opened most recently, shown when you tap the empty search box.
  var RECENT_KEY = "aptieka-map:recent";
  var recent = [];
  try { recent = JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (e) { /* storage blocked or empty */ }
  var medById = null;
  function medicineById(id) {
    if (!medById) { medById = {}; MEDICINES.forEach(function (m) { medById[m.id] = m; }); }
    return medById[id] || null;
  }
  function remember(type, id) {
    recent = recent.filter(function (r) { return !(r.t === type && r.id === id); });
    recent.unshift({ t: type, id: id });
    recent = recent.slice(0, 3);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch (e) { /* private mode */ }
  }

  function showRecent() {
    var items = recent.map(function (r) {
      return r.t === "p" ? { p: byId(r.id) } : { m: medicineById(r.id) };
    }).filter(function (x) { return x.p || x.m; });
    if (!items.length) { hideResults(); return; }
    els.results.textContent = "";
    els.results.appendChild(el("li", "result-head", "Last viewed"));
    items.forEach(function (x, i) {
      var li = el("li", "result recent");
      li.id = "recent-" + i;
      li.setAttribute("role", "option");
      li.tabIndex = -1;
      var info = el("span", "r-info");
      if (x.p) {
        var p = x.p;
        li.appendChild(el("span", "r-name", (isFav(p.id) ? "★ " : "") + p.name));
        info.appendChild(el("span", "r-kind", "Pharmacy"));
        var week = weekOf(p);
        if (week) {
          var st = openState(week, new Date());
          info.appendChild(el("span", "open-now " + (st.open ? "yes" : "no"),
            isAllDay(p) ? "Open 24 hours" : st.open ? "Open now" : "Closed now"));
        }
        if (state.user) info.appendChild(el("span", "r-form", formatDistance(distanceKm(state.user, p))));
        li.appendChild(info);
        li.appendChild(el("span", "r-sub", p.address));
        li.addEventListener("click", function () { showPharmacy(p.id); });
      } else {
        var m = x.m, rx = rxInfo(m.rx);
        li.appendChild(el("span", "r-name", fullName(m)));
        info.appendChild(el("span", "r-kind", "Medicine"));
        info.appendChild(el("span", "tag " + rx.cls, rx.short));
        if (m.minPrice != null) info.appendChild(el("span", null, "max " + euro(m.minPrice)));
        li.appendChild(info);
        li.addEventListener("click", function () { openMedicine(m); });
      }
      els.results.appendChild(li);
    });
    els.results.hidden = false;
    els.q.setAttribute("aria-expanded", "true");
  }

  // Opens a pharmacy from a list. If a filter (like "Open now") hides its pin, it still opens.
  function showPharmacy(id) {
    if (cluster.hasLayer(markers[id])) cluster.zoomToShowLayer(markers[id], function () { openPharmacy(id); });
    else openPharmacy(id);
  }

  // Empty box, or the medicine you already picked: show what you looked at last
  function wantsRecent() {
    var v = els.q.value.trim();
    return v === "" || (state.med && v === state.med.name);
  }

  // ---------- Search box ----------
  // Text that matches a pharmacy's name or address filters the map.
  // Text that matches a medicine shows a list of medicines to pick from.
  var timer = null;
  els.q.addEventListener("input", function () {
    els.clear.hidden = els.q.value === "";
    clearTimeout(timer);
    timer = setTimeout(applySearch, 200);
  });
  var quietFocus = false; // focus moved back by Escape: don't reopen the list
  function onSearchTap() {
    if (quietFocus) return;
    if (wantsRecent()) { if (els.results.hidden) showRecent(); }
    else if (lastHits.length) els.results.hidden = false;
  }
  els.q.addEventListener("focus", onSearchTap);
  els.q.addEventListener("click", onSearchTap); // already focused, tapped again
  els.q.addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      e.preventDefault(); clearTimeout(timer); applySearch();
      if (lastHits.length === 1) openMedicine(lastHits[0]);
      else els.q.blur();
    } else if (e.key === "ArrowDown" && !els.results.hidden) {
      e.preventDefault();
      var first = els.results.querySelector(".result");
      if (first) first.focus();
    }
  });
  els.results.addEventListener("keydown", function (e) {
    var cur = document.activeElement;
    if (!cur || !cur.classList.contains("result")) return;
    if (e.key === "ArrowDown" && cur.nextElementSibling && cur.nextElementSibling.classList.contains("result")) { e.preventDefault(); cur.nextElementSibling.focus(); }
    else if (e.key === "ArrowUp") {
      e.preventDefault();
      var prev = cur.previousElementSibling;
      if (prev && prev.classList.contains("result")) prev.focus();
      else { quietFocus = true; els.q.focus(); quietFocus = false; }
    }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); cur.click(); }
  });
  els.clear.addEventListener("click", function () {
    els.q.value = "";
    els.clear.hidden = true;
    state.med = null;
    applySearch();
    els.q.focus();
  });

  function applySearch() {
    var raw = els.q.value.trim();
    var q = norm(raw);
    var ids = q === "" ? null : PHARMACIES.filter(function (p) {
      return norm(p.name + " " + p.address).indexOf(q) !== -1;
    }).map(function (p) { return p.id; });

    if (q.length >= 2 && !(state.med && raw === state.med.name)) renderResults(findMedicines(q));
    else if (q === "" && document.activeElement === els.q) { lastHits = []; showRecent(); }
    else if (q.length < 2) { lastHits = []; hideResults(); }
    els.fTotal.textContent = filterTotalText();

    var picked = state.med && raw === state.med.name;
    if (picked || (ids && ids.length === 0) || (q.length >= 2 && looksLikeMedicine(q))) {
      // A medicine (even if a street also contains the text, like "ibu"): keep every
      // pharmacy on the map, so each one offers a search for it
      state.textIds = null;
      state.term = picked ? searchTermOf(state.med) : raw;
    } else {
      state.textIds = ids;
      state.term = "";
    }
    refresh(!!state.textIds || q === "");
  }

  // True when a medicine name, a word in it, or an active substance starts with q
  function looksLikeMedicine(q) {
    if (!medIndex) buildIndex();
    for (var i = 0; i < medIndex.length; i++) {
      var x = medIndex[i];
      if (x.n.indexOf(q) === 0 || x.n.indexOf(" " + q) !== -1 || x.s.indexOf(q) === 0) return true;
    }
    return false;
  }

  function visiblePharmacies() {
    var list = PHARMACIES;
    if (state.textIds) list = list.filter(function (p) { return state.textIds.indexOf(p.id) !== -1; });
    if (state.radius && state.user) list = list.filter(function (p) { return distanceKm(state.user, p) <= state.radius; });
    if (state.favOnly) list = list.filter(function (p) { return isFav(p.id); });
    if (state.allDay) list = list.filter(isAllDay);
    if (state.openNow) {
      var now = new Date();
      list = list.filter(function (p) { var w = weekOf(p); return w && openState(w, now).open; });
    }
    return list;
  }

  // Opening hours read once per pharmacy (null when unknown or unreadable)
  function weekOf(p) {
    if (p._week === undefined) p._week = p.hours ? parseHours(p.hours) : null;
    return p._week;
  }
  function isAllDay(p) {
    var w = weekOf(p);
    return !!w && w.every(function (d) { return d.length === 1 && d[0][0] === 0 && d[0][1] === 1440; });
  }

  function refresh(fit) {
    var shown = visiblePharmacies();
    cluster.clearLayers();
    cluster.addLayers(shown.map(function (p) { return markers[p.id]; }));
    refreshMarkers();
    updateSummary(shown.length);
    updateNearest();
    if (fit && shown.length) fitTo(shown);
    if (state.selectedId) renderSheet(state.selectedId);
    if (!els.list.hidden) renderList();
  }

  function refreshMarkers() {
    PHARMACIES.forEach(function (p) {
      var active = p.id === state.selectedId;
      markers[p.id].setIcon(pinIcon(active ? "active" : "", isFav(p.id)));
      markers[p.id].setZIndexOffset(active ? 1000 : isFav(p.id) ? 500 : 0);
    });
  }

  function updateSummary(shown) {
    var raw = els.q.value.trim();
    var within = state.radius && state.user ? " within " + state.radius + " km" : "";
    if (state.favOnly && !Object.keys(favs).length) {
      els.summary.textContent = "No favourites yet. Open a pharmacy and tap ☆ to add it.";
      return;
    }
    if (within || state.openNow || state.allDay || state.favOnly) {
      var text = shown + (state.favOnly ? " favourite" : "") + (shown === 1 ? " pharmacy" : " pharmacies");
      if (state.allDay) text += " open 24 hours";
      else if (state.openNow) text += " open now";
      text += within;
      if (raw && !state.term) text += " matching “" + raw + "”";
      text += state.term ? ". Tap one to look for “" + state.term + "”." : ".";
      if (state.openNow || state.allDay) text += " Only pharmacies with known hours are shown.";
      els.summary.textContent = text;
    } else if (state.term) {
      els.summary.textContent = "Tap a pharmacy to look for “" + state.term + "” on its website.";
    } else if (raw === "") {
      els.summary.textContent = PHARMACIES.length + " pharmacies. Search a medicine, town or street.";
    } else {
      els.summary.textContent = shown + (shown === 1 ? " pharmacy matches" : " pharmacies match") + " “" + raw + "”";
    }
  }

  // ---------- Filters panel ----------
  (function buildFilterChips() {
    var counts = {};
    MEDICINES.forEach(function (m) { counts[m.cat] = (counts[m.cat] || 0) + 1; });
    CATEGORIES.forEach(function (c) {
      if (!counts[c[0]]) return;
      var label = el("label", "chip");
      var input = document.createElement("input");
      input.type = "checkbox";
      input.value = c[0];
      input.addEventListener("change", function () {
        filters.cats = Array.prototype.filter.call(els.fForms.querySelectorAll("input"), function (i) { return i.checked; })
          .map(function (i) { return i.value; });
        filtersChanged();
      });
      label.appendChild(input);
      label.appendChild(el("span", null, c[1]));
      label.appendChild(el("small", null, String(counts[c[0]])));
      els.fForms.appendChild(label);
    });
  })();

  function currentQuery() { var q = norm(els.q.value); return q.length >= 2 && !state.med ? q : ""; }

  function filterTotalText() {
    var q = currentQuery();
    var n = findMedicines(q).total;
    return n + (n === 1 ? " medicine matches" : " medicines match") + (q ? " “" + els.q.value.trim() + "”" : "");
  }

  function filtersChanged() {
    var n = filtersActive();
    els.fCount.hidden = !n;
    els.fCount.textContent = n;
    els.fTab.classList.toggle("on", !!n);
    els.fTotal.textContent = filterTotalText();
    if (currentQuery() && !els.results.hidden) renderResults(findMedicines(currentQuery()));
  }

  document.querySelectorAll('#f-rx input').forEach(function (i) {
    i.addEventListener("change", function () { filters.rx = i.value; filtersChanged(); });
  });
  document.querySelectorAll('#f-sort input').forEach(function (i) {
    i.addEventListener("change", function () { filters.sort = i.value; filtersChanged(); });
  });
  els.fAvail.addEventListener("change", function () { filters.avail = els.fAvail.checked; filtersChanged(); });
  els.fPrice.addEventListener("change", function () { filters.price = els.fPrice.checked; filtersChanged(); });

  els.fReset.addEventListener("click", function () {
    filters = { cats: [], rx: "all", avail: false, price: false, sort: "best" };
    els.fPanel.querySelectorAll("input[type=checkbox]").forEach(function (i) { i.checked = false; });
    els.fPanel.querySelector('#f-rx input[value=all]').checked = true;
    els.fPanel.querySelector('#f-sort input[value=best]').checked = true;
    filtersChanged();
  });

  els.fShow.addEventListener("click", function () {
    closeFilters();
    if (state.med) { state.med = null; els.q.value = ""; els.clear.hidden = true; applySearch(); }
    renderResults(findMedicines(currentQuery()));
  });

  function openFilters() {
    hideResults();
    closeSheets();
    els.fTotal.textContent = filterTotalText();
    els.fPanel.hidden = false;
    els.fTab.setAttribute("aria-expanded", "true");
    els.fClose.focus({ preventScroll: true });
  }
  function closeFilters() {
    if (els.fPanel.hidden) return;
    els.fPanel.hidden = true;
    els.fTab.setAttribute("aria-expanded", "false");
  }
  els.fTab.addEventListener("click", function () { if (els.fPanel.hidden) openFilters(); else closeFilters(); });
  els.fClose.addEventListener("click", function () { closeFilters(); els.fTab.focus(); });

  // ---------- Opening hours (OpenStreetMap "opening_hours" format) ----------
  var DAY_KEYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
  var DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  // Understands the common forms, e.g. "Mo-Fr 08:00-20:00; Sa 09:00-15:00; Su off" and "24/7".
  // Returns 7 lists of [from, to] minutes (Monday first), or null when it can't read the text.
  function parseHours(text) {
    var week = [[], [], [], [], [], [], []];
    if (/^\s*24\/7\s*$/.test(text)) return week.map(function () { return [[0, 1440]]; });
    var rules = text.split(";");
    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r].trim();
      if (!rule || /^PH\b/.test(rule)) continue; // public holidays aren't shown
      var m = rule.match(/^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*-\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))?(?:\s*,\s*(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*-\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*)(?:\s*,\s*PH)?\s+(.+)$/);
      var days, times;
      if (m) { days = dayList(m[1]); times = m[2]; }
      else if (/^\d/.test(rule)) { days = [0, 1, 2, 3, 4, 5, 6]; times = rule; }
      else return null;
      var ranges = [];
      if (!/^(off|closed)$/i.test(times.trim())) {
        var parts = times.split(",");
        for (var i = 0; i < parts.length; i++) {
          var t = parts[i].trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
          if (!t) return null;
          ranges.push([+t[1] * 60 + +t[2], +t[3] * 60 + +t[4]]);
        }
      }
      days.forEach(function (d) { week[d] = ranges; }); // later rules replace earlier ones
    }
    return week;
  }
  function dayList(spec) {
    var out = [];
    spec.split(",").forEach(function (part) {
      var ab = part.split("-").map(function (s) { return DAY_KEYS.indexOf(s.trim()); });
      if (ab.length === 1) out.push(ab[0]);
      else for (var d = ab[0]; ; d = (d + 1) % 7) { out.push(d); if (d === ab[1]) break; }
    });
    return out;
  }
  function hhmm(min) {
    if (min === 1440) return "24:00";
    return String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");
  }
  function rangesText(r) {
    if (!r.length) return "Closed";
    if (r.length === 1 && r[0][0] === 0 && r[0][1] === 1440) return "Open 24 hours";
    return r.map(function (x) { return hhmm(x[0]) + "–" + hhmm(x[1]); }).join(", ");
  }
  // Groups days with the same hours: "Mon–Fri 08:00–20:00"
  function hoursLines(week) {
    var lines = [], start = 0;
    for (var d = 1; d <= 7; d++) {
      if (d < 7 && rangesText(week[d]) === rangesText(week[start])) continue;
      var label = DAY_NAMES[start] + (d - 1 > start ? "–" + DAY_NAMES[d - 1] : "");
      lines.push([label, rangesText(week[start])]);
      start = d;
    }
    return lines;
  }
  // Open right now? Handles ranges that run past midnight (e.g. 20:00-02:00).
  function openState(week, now) {
    var day = (now.getDay() + 6) % 7, min = now.getHours() * 60 + now.getMinutes();
    var prev = (day + 6) % 7, i, r;
    for (i = 0; i < week[day].length; i++) {
      r = week[day][i];
      var end = r[1] <= r[0] ? 1440 : r[1];
      if (min >= r[0] && min < end) return { open: true, until: r[1] === 1440 && r[0] === 0 ? null : r[1] };
    }
    for (i = 0; i < week[prev].length; i++) {
      r = week[prev][i];
      if (r[1] <= r[0] && min < r[1]) return { open: true, until: r[1] };
    }
    return { open: false };
  }

  function renderHours(p) {
    var week = p.hours ? parseHours(p.hours) : null;
    els.hoursWrap.hidden = !p.hours;
    els.noHours.hidden = !!p.hours;
    if (!p.hours) return;
    els.hoursList.textContent = "";
    if (week) {
      var today = DAY_NAMES[(new Date().getDay() + 6) % 7];
      hoursLines(week).forEach(function (line) {
        var li = el("li");
        var days = line[0].split("–");
        var isToday = DAY_NAMES.indexOf(today) >= DAY_NAMES.indexOf(days[0]) &&
          DAY_NAMES.indexOf(today) <= DAY_NAMES.indexOf(days[days.length - 1]);
        if (isToday) li.className = "today";
        li.appendChild(el("span", null, line[0]));
        li.appendChild(el("span", null, line[1]));
        els.hoursList.appendChild(li);
      });
      var st = openState(week, new Date());
      els.openNow.textContent = st.open ? (st.until != null ? "Open now · until " + hhmm(st.until) : "Open now") : "Closed now";
      els.openNow.className = "open-now " + (st.open ? "yes" : "no");
    } else {
      els.hoursList.appendChild(el("li", "raw", p.hours)); // shown as written on OpenStreetMap
      els.openNow.textContent = "";
      els.openNow.className = "open-now";
    }
    els.osmLink.href = "https://www.openstreetmap.org/" + p.osm;
    $("sheet-hours-date").textContent = hoursChecked ? ", checked " + dayText(hoursChecked) : "";
  }

  // ---------- Keeping opening hours up to date ----------
  // The hours in pharmacies.js are from the last data build. The app also asks
  // OpenStreetMap (Overpass API) for the latest hours by itself: at most every
  // 12 hours, in the background, and keeps the answer in this browser. If the
  // servers are busy it keeps the hours it has and tries again later.
  // Same matching rules as scripts/build-data.mjs: closest OpenStreetMap pharmacy
  // of the same chain, within 120 m, each used once.
  var HOURS_KEY = "aptieka-map:osm-hours";
  var HOURS_EVERY = 12 * 3600 * 1000;     // check twice a day at most
  var HOURS_RETRY = 30 * 60 * 1000;       // after a failure, wait 30 minutes
  var OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter"
  ];
  var OSM_QUERY = '[out:json][timeout:60];nwr["amenity"="pharmacy"]["opening_hours"](55.6,20.9,58.1,28.3);out center tags;';
  var hoursChecked = SOURCE && SOURCE.osm ? SOURCE.osm.date : null; // "YYYY-MM-DD" or a time
  var hoursBusy = false, hoursFailedAt = 0;

  function dayText(d) {
    var date = new Date(d);
    if (isNaN(date)) return d;
    var today = new Date();
    if (date.toDateString() === today.toDateString()) return "today";
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  function osmChain(o) {
    var s = (o.brand + " " + o.name).toLowerCase();
    if (/m[eē]ness/.test(s)) return "meness";
    if (/benu/.test(s)) return "benu";
    if (/apotheka/.test(s)) return "apotheka";
    if (/latvijas aptieka/.test(s)) return "latvijas";
    if (/euroaptieka/.test(s)) return "euro";
    return null;
  }
  function metres(a, b) {
    var r = Math.PI / 180;
    var x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
    return Math.sqrt(x * x + y * y) * 6371000;
  }

  // list: [{ osm, lat, lng, name, brand, hours }]. Returns how many pharmacies changed.
  function applyOsmHours(list) {
    var pairs = [];
    PHARMACIES.forEach(function (p) {
      var num = (p.name.match(/\d+/) || [])[0];
      list.forEach(function (o) {
        if (Math.abs(o.lat - p.lat) > 0.002) return; // quick skip: more than ~200 m apart
        var d = metres(p, o);
        if (d > 120) return;
        var oc = osmChain(o);
        if (p.chain && oc && p.chain !== oc) return;
        if (!p.chain && oc) return;
        var onum = (o.name.match(/\d+/) || [])[0];
        pairs.push({ p: p, o: o, score: d + (num && onum && num !== onum ? 60 : 0) + (p.chain && !oc ? 30 : 0) });
      });
    });
    pairs.sort(function (a, b) { return a.score - b.score; });
    var next = {}, usedO = {};
    pairs.forEach(function (x) {
      if (next[x.p.id] || usedO[x.o.osm]) return;
      next[x.p.id] = x.o; usedO[x.o.osm] = true;
    });
    var changed = 0;
    PHARMACIES.forEach(function (p) {
      var o = next[p.id];
      var hours = o ? o.hours : undefined;
      if (hours !== p.hours) changed++;
      if (o) { p.hours = o.hours; p.osm = o.osm; } else { delete p.hours; delete p.osm; }
      p._week = undefined; // read the hours again
    });
    return changed;
  }

  function useHours(saved) {
    var changed = applyOsmHours(saved.list);
    hoursChecked = saved.at;
    if (changed) refresh(false);
    else if (state.selectedId) renderSheet(state.selectedId);
    return changed;
  }

  function loadSavedHours() {
    try {
      var saved = JSON.parse(localStorage.getItem(HOURS_KEY));
      if (saved && saved.list && saved.list.length) return saved;
    } catch (e) { /* nothing saved, or storage blocked */ }
    return null;
  }

  function checkHours(force) {
    if (hoursBusy || !window.fetch || navigator.onLine === false) return;
    var saved = loadSavedHours();
    var last = saved ? new Date(saved.at).getTime() : 0;
    if (!force && Date.now() - last < HOURS_EVERY) return;
    if (!force && Date.now() - hoursFailedAt < HOURS_RETRY) return;
    hoursBusy = true;
    tryServer(0);

    function tryServer(i) {
      if (i >= OVERPASS.length) { hoursBusy = false; hoursFailedAt = Date.now(); return; }
      var ctrl = window.AbortController ? new AbortController() : null;
      var timeout = setTimeout(function () { if (ctrl) ctrl.abort(); }, 70000);
      fetch(OVERPASS[i], {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "data=" + encodeURIComponent(OSM_QUERY),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (res) {
        if (!res.ok) throw new Error(res.status);
        return res.json();
      }).then(function (json) {
        clearTimeout(timeout);
        var list = (json.elements || []).map(function (e) {
          var t = e.tags || {};
          return {
            osm: e.type + "/" + e.id,
            lat: e.lat != null ? e.lat : e.center && e.center.lat,
            lng: e.lon != null ? e.lon : e.center && e.center.lon,
            name: t.name || "", brand: t.brand || "",
            hours: (t.opening_hours || "").replace(/^opening_hours\s*=\s*/, "").trim()
          };
        }).filter(function (o) { return o.lat != null && o.hours; });
        // A cut-off answer would wipe good hours, so only trust a full one
        if (list.length < 200) throw new Error("only " + list.length + " pharmacies");
        var fresh = { at: new Date().toISOString(), list: list };
        try { localStorage.setItem(HOURS_KEY, JSON.stringify(fresh)); } catch (e) { /* full or blocked */ }
        hoursBusy = false;
        useHours(fresh);
      }).catch(function () {
        clearTimeout(timeout);
        tryServer(i + 1);
      });
    }
  }

  // ---------- Sheets ----------
  function closeSheets() { closeSheet(); closeMedicine(); closeList(); }

  function openPharmacy(id) {
    hideResults();
    closeMedicine();
    closeFilters();
    closeList();
    state.selectedId = id;
    remember("p", id);
    renderSheet(id);
    refreshMarkers();
    els.sheet.hidden = false;
    els.sheet.scrollTop = 0;
    var p = byId(id);
    var wide = window.innerWidth >= 768;
    var zoom = Math.max(map.getZoom(), 16); // clusters split apart at 16, so the pin shows
    // Keep the pin visible beside or above the sheet
    var pt = map.project([p.lat, p.lng], zoom).add([wide ? -200 : 0, wide ? 0 : window.innerHeight * 0.22]);
    map.setView(map.unproject(pt, zoom), zoom, { animate: true });
  }

  function closeSheet() {
    if (els.sheet.hidden) return;
    var wasId = state.selectedId;
    els.sheet.hidden = true;
    state.selectedId = null;
    refreshMarkers();
    if (wasId && document.activeElement && els.sheet.contains(document.activeElement)) {
      var m = markers[wasId].getElement();
      if (m) m.focus();
    }
  }

  els.close.addEventListener("click", closeSheet);

  // Copy the medicine name when opening a chain's medicine finder (the link still opens)
  els.finder.addEventListener("click", function () {
    if (!state.term || !navigator.clipboard) return;
    navigator.clipboard.writeText(state.term).then(function () {
      els.finderNote.textContent = "Copied “" + state.term + "”. Paste it on their page and pick this pharmacy.";
    }, function () { /* copying isn't allowed here; the page still opens */ });
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (picking) stopPicking();
    else if (!els.fPanel.hidden) { closeFilters(); els.fTab.focus(); }
    else if (!els.results.hidden) { hideResults(); quietFocus = true; els.q.focus(); quietFocus = false; }
    else closeSheets();
  });

  function renderSheet(id) {
    var p = byId(id);
    var chain = chainOf(p);
    els.title.textContent = p.name;
    els.meta.textContent = p.address;
    els.owner.textContent = (p.branch ? "Branch pharmacy · " : "") + "Owner: " + p.owner;
    renderFav(id);

    if (state.user) {
      els.distance.textContent = formatDistance(distanceKm(state.user, p)) + " from you in a straight line";
      els.distance.hidden = false;
    } else {
      els.distance.hidden = true;
    }

    // What we know about the product: national availability from ZVA. Stock in this
    // one pharmacy isn't public, so the panel says how to check it.
    els.avail.hidden = !state.term;
    if (state.term) {
      var m = state.med && els.q.value.trim() === state.med.name ? state.med : null;
      if (m) {
        els.availTitle.textContent = fullName(m);
        els.availNat.className = "avail-line avail " + (m.pharmTotal ? "yes" : "no");
        els.availNat.textContent = m.pharmTotal
          ? "Pharmacies across Latvia report about " + m.pharmTotal + " pack" + (m.pharmTotal === 1 ? "" : "s") +
            (m.minPrice != null ? " · max " + euro(m.minPrice) : "")
          : "No pharmacy in Latvia reports having it right now";
      } else {
        els.availTitle.textContent = "“" + state.term + "”";
        els.availNat.className = "avail-line";
        els.availNat.textContent = "Pick the exact medicine from the search list to see its price and whether pharmacies have it.";
      }
      els.availZva.hidden = !(m && m.pharmTotal);
      if (m) els.availZva.href = registerUrlEn(m);
      var canSearch = !!searchUrl(p, state.term);
      els.availHere.textContent = canSearch || (chain && chain.finderUrl)
        ? "Stock in this pharmacy isn't public. Check it on the chain's website:"
        : "Stock in this pharmacy isn't public. Call to ask if they have it.";
    }

    // Button that opens this pharmacy's own website search for the product
    var url = state.term ? searchUrl(p, state.term) : null;
    els.search.hidden = !url;
    if (url) {
      els.search.href = url;
      els.search.textContent = "Search “" + state.term + "” on " + chain.site;
    }
    // The chain's own "which pharmacy has it" page. It can't take the term in its
    // address, so tapping it also copies the medicine name to paste there.
    var finder = chain && chain.finderUrl;
    els.finder.hidden = !finder;
    els.finderNote.hidden = !finder;
    if (finder) {
      els.finder.href = chain.finderUrl;
      els.finder.textContent = (url ? "Or check stock with " : "Check stock with ") + chain.name + "’s medicine finder ↗";
      els.finderNote.textContent = state.term
        ? "Tapping it copies “" + state.term + "”, so you can paste it there and pick this pharmacy."
        : "Search a medicine first, or type it on their page.";
    }
    els.nosearch.hidden = !state.term || !!url || !chain || !!finder;
    if (state.term && !url && chain && !finder) {
      els.nosearch.textContent = chain.site + " has no search link we can open for you.";
    }

    els.call.hidden = !p.phone;
    if (p.phone) {
      els.call.href = "tel:" + p.phone.replace(/\s/g, "");
      els.call.textContent = "Call " + p.phone;
    }
    els.route.href = "https://www.google.com/maps/dir/?api=1&destination=" + p.lat + "," + p.lng;
    renderHours(p);
  }

  // ---------- Medicine details ----------
  function openMedicine(m) {
    hideResults();
    closeSheet();
    closeFilters();
    closeList();
    state.med = m;
    remember("m", m.id);
    els.q.value = m.name;
    els.clear.hidden = false;
    state.textIds = null;
    state.term = searchTermOf(m);
    refresh(false);
    renderMedicine(m);
    els.med.hidden = false;
    els.med.scrollTop = 0;
    els.medClose.focus({ preventScroll: true });
  }

  function closeMedicine() {
    if (els.med.hidden) return;
    els.med.hidden = true;
  }
  els.medClose.addEventListener("click", closeMedicine);

  function renderMedicine(m) {
    els.medTitle.textContent = fullName(m);
    els.medSub.textContent = m.sub ? "Active substance: " + m.sub : "";
    var rx = rxInfo(m.rx);
    els.medRx.textContent = rx.text;
    els.medRx.className = "rx-box " + rx.cls;

    els.medPacks.textContent = "";
    m.packs.forEach(function (k) {
      var li = el("li", "pack");
      var top = el("div", "pack-top");
      top.appendChild(el("span", "pack-name", k.pack || k.id));
      top.appendChild(el("span", "pack-price", k.price != null ? euro(k.price) : "No max. price"));
      li.appendChild(top);
      li.appendChild(el("span", k.pharm ? "avail yes" : "avail no", k.pharm
        ? "Available in pharmacies · about " + k.pharm + " pack" + (k.pharm === 1 ? "" : "s") + " across Latvia"
        : "Not reported in pharmacies right now"));
      els.medPacks.appendChild(li);
    });

    els.medPil.href = m.url + "/pil";
    els.medReg.href = registerUrlEn(m);
    els.medWhere.hidden = !m.pharmTotal;
    els.medWhereLink.href = registerUrlEn(m);
    renderAlternatives(m);
  }

  // ---------- Cheaper alternatives ----------
  // Same active substance, same form category and same strength = the same medicine
  // from another maker. Sorted by the cheapest maximum price.
  function sameKey(m) { return norm(m.sub) + "|" + m.cat + "|" + norm(m.str || m.detail || ""); }
  var UNIT_CATS = { tablet: 1, capsule: 1 };

  // Cheapest pack, and for tablets/capsules the price per piece
  function bestPrice(m) {
    var best = null;
    m.packs.forEach(function (k) {
      if (k.price == null) return;
      var unit = UNIT_CATS[m.cat] && k.n > 1 ? k.price / k.n : null;
      var key = unit != null ? unit : k.price;
      if (!best || key < best.key) best = { key: key, price: k.price, n: k.n, unit: unit };
    });
    return best;
  }

  function renderAlternatives(m) {
    if (!m.sub) { els.medAlts.hidden = true; return; }
    if (!medIndex) buildIndex();
    var key = sameKey(m);
    var group = MEDICINES.filter(function (x) { return sameKey(x) === key; });
    if (group.length < 2) { els.medAlts.hidden = true; return; }
    var priced = group.map(function (x) { return { m: x, best: bestPrice(x) }; });
    priced.sort(function (a, b) {
      return (a.best ? a.best.key : 1e9) - (b.best ? b.best.key : 1e9) || b.m.pharmTotal - a.m.pharmTotal;
    });
    var perUnit = !!UNIT_CATS[m.cat];
    els.medAltsNote.textContent = group.length + " medicines with " + m.sub + (m.str ? " " + m.str : "") +
      ", cheapest maximum price first" + (perUnit ? ", compared per tablet or capsule." : ". Pack sizes may differ.") +
      " Ask a pharmacist or your doctor before switching.";
    els.medAltsList.textContent = "";
    priced.forEach(function (x, i) {
      var li = el("li", "alt" + (x.m === m ? " current" : ""));
      var top = el("div", "alt-top");
      top.appendChild(el("span", "alt-name", fullName(x.m)));
      if (i === 0 && x.best) top.appendChild(el("span", "tag cheapest", "Cheapest"));
      li.appendChild(top);
      var info = el("div", "r-info");
      if (x.best) {
        info.appendChild(el("span", "alt-price", "max " + euro(x.best.price) + (x.best.n ? " for " + x.best.n : "")));
        if (x.best.unit != null) info.appendChild(el("span", "alt-unit", euro(x.best.unit) + " each"));
      } else {
        info.appendChild(el("span", "alt-unit", "No maximum price"));
      }
      var rx = rxInfo(x.m.rx);
      info.appendChild(el("span", "tag " + rx.cls, rx.short));
      info.appendChild(el("span", x.m.pharmTotal ? "avail yes" : "avail no", x.m.pharmTotal ? "In pharmacies" : "Not reported"));
      li.appendChild(info);
      if (x.m === m) {
        li.appendChild(el("span", "alt-here", "You're looking at this one"));
      } else {
        li.tabIndex = 0;
        li.setAttribute("role", "button");
        li.addEventListener("click", function () { openMedicine(x.m); });
        li.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openMedicine(x.m); } });
      }
      els.medAltsList.appendChild(li);
    });
    els.medAlts.hidden = false;
  }

  els.medMap.addEventListener("click", function () {
    closeMedicine();
    var n = findNearest();
    if (n) cluster.zoomToShowLayer(markers[n.pharmacy.id], function () { openPharmacy(n.pharmacy.id); });
    else els.locate.click();
  });

  // ---------- Distance ----------
  function distanceKm(a, b) {
    // Haversine formula: straight-line distance over the Earth's surface
    var R = 6371, toRad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toRad, dLng = (b.lng - a.lng) * toRad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function formatDistance(km) {
    if (km < 1) return Math.max(10, Math.round(km * 100) * 10) + " m";
    if (km < 10) return km.toFixed(1) + " km";
    return Math.round(km) + " km";
  }

  function findNearest() {
    if (!state.user) return null;
    var best = null, bestKm = Infinity;
    visiblePharmacies().forEach(function (p) {
      var km = distanceKm(state.user, p);
      if (km < bestKm) { bestKm = km; best = p; }
    });
    return best ? { pharmacy: best, km: bestKm } : null;
  }

  function updateNearest() {
    var n = findNearest();
    if (!n) { els.nearest.hidden = true; return; }
    var label = state.favOnly ? "Nearest favourite: " : state.allDay ? "Nearest 24-hour: " :
      state.openNow ? "Nearest open now: " : state.textIds ? "Nearest match: " : "Nearest: ";
    els.nearest.textContent = label + n.pharmacy.name + ", " + formatDistance(n.km) + " away";
    els.nearest.hidden = false;
  }

  els.nearest.addEventListener("click", function () {
    var n = findNearest();
    if (!n) return;
    cluster.zoomToShowLayer(markers[n.pharmacy.id], function () { openPharmacy(n.pharmacy.id); });
  });

  // ---------- My location ----------
  // Computers often can't report a location (no GPS, Windows location turned off,
  // or the page opened from a file). Then you can set it yourself on the map.
  var meMarker = null;
  var picking = false;

  function setUser(lat, lng) {
    state.user = { lat: lat, lng: lng };
    var ll = [lat, lng];
    if (meMarker) meMarker.setLatLng(ll);
    else meMarker = L.marker(ll, {
      icon: L.divIcon({ className: "", html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
      interactive: false, keyboard: false, zIndexOffset: 2000
    }).addTo(map);
    els.pickloc.hidden = true;
    els.radius.hidden = false;
    if (state.radius) { drawCircle(); refresh(false); fitCircle(); }
    else {
      updateSummary(visiblePharmacies().length);
      updateNearest();
      var n = findNearest();
      if (n) fitTo([n.pharmacy], ll); // you and the nearest pharmacy together
      else map.setView(ll, 13);
    }
    if (state.selectedId) renderSheet(state.selectedId);
    if (!els.list.hidden) renderList();
  }

  // ---------- Radius around you ----------
  var circle = null;
  function drawCircle() {
    if (circle) { map.removeLayer(circle); circle = null; }
    if (!state.radius || !state.user) return;
    circle = L.circle([state.user.lat, state.user.lng], {
      radius: state.radius * 1000, color: "#1F4D3F", weight: 2, dashArray: "6 6",
      fillColor: "#1F4D3F", fillOpacity: 0.06, interactive: false
    }).addTo(map);
  }
  function fitCircle() {
    if (circle) map.fitBounds(circle.getBounds(), { paddingTopLeft: [24, 210], paddingBottomRight: [24, 90] });
  }

  els.radius.querySelectorAll("button[data-km]").forEach(function (b) {
    b.addEventListener("click", function () {
      state.radius = +b.getAttribute("data-km");
      els.radius.querySelectorAll("button[data-km]").forEach(function (x) {
        x.setAttribute("aria-pressed", String(x === b));
      });
      drawCircle();
      refresh(false);
      if (state.radius) fitCircle();
      else { var n = findNearest(); if (n) fitTo([n.pharmacy], [state.user.lat, state.user.lng]); }
      if (!els.list.hidden) renderList();
    });
  });

  // ---------- List of pharmacies, nearest first ----------
  // Nearest first when your location is known, otherwise favourites first, then by name
  function renderList() {
    var shown = visiblePharmacies().map(function (p) { return { p: p, km: state.user ? distanceKm(state.user, p) : null }; })
      .sort(function (a, b) {
        if (a.km != null) return a.km - b.km;
        return (isFav(b.p.id) - isFav(a.p.id)) || a.p.name.localeCompare(b.p.name, "lv", { numeric: true });
      });
    var what = (state.favOnly ? " favourite" : "") + (shown.length === 1 ? " pharmacy" : " pharmacies") +
      (state.allDay ? " open 24 hours" : state.openNow ? " open now" : "");
    var where = state.radius && state.user ? " within " + state.radius + " km" : state.user ? ", nearest first" : "";
    els.listTitle.textContent = shown.length + what + where;
    els.listItems.textContent = "";
    if (!shown.length) {
      els.listItems.appendChild(el("li", "result-more", state.favOnly && !Object.keys(favs).length
        ? "No favourites yet. Open a pharmacy and tap ☆ to add it."
        : "No pharmacies match. Try a bigger circle or fewer filters."));
      return;
    }
    shown.slice(0, 60).forEach(function (x) {
      var p = x.p;
      var li = el("li", "pitem");
      li.tabIndex = 0;
      li.setAttribute("role", "button");
      var top = el("div", "alt-top");
      top.appendChild(el("span", "alt-name", (isFav(p.id) ? "★ " : "") + p.name));
      if (x.km != null) top.appendChild(el("span", "pdist", formatDistance(x.km)));
      li.appendChild(top);
      li.appendChild(el("span", "r-sub", p.address));
      var info = el("div", "r-info");
      var week = weekOf(p);
      if (week) {
        var st = openState(week, new Date());
        info.appendChild(el("span", "open-now " + (st.open ? "yes" : "no"),
          isAllDay(p) ? "Open 24 hours" : st.open ? "Open now" : "Closed now"));
      } else {
        info.appendChild(el("span", "r-form", "Hours unknown"));
      }
      if (state.term && searchUrl(p, state.term)) info.appendChild(el("span", "tag otc", "Website search"));
      else if (state.term && chainOf(p) && chainOf(p).finderUrl) info.appendChild(el("span", "tag otc", "Medicine finder"));
      else if (state.term) info.appendChild(el("span", "r-form", "Call to ask"));
      li.appendChild(info);
      var open = function () {
        cluster.zoomToShowLayer(markers[p.id], function () { openPharmacy(p.id); });
      };
      li.addEventListener("click", open);
      li.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
      els.listItems.appendChild(li);
    });
    if (shown.length > 60) els.listItems.appendChild(el("li", "result-more", state.user
      ? "Showing the nearest 60. Pick a smaller circle to see fewer."
      : "Showing 60. Set your location to see the nearest first."));
  }

  $("q-list").addEventListener("click", function () {
    if (!els.list.hidden) { closeList(); return; }
    closeSheet(); closeMedicine(); closeFilters(); hideResults();
    renderList();
    els.list.hidden = false;
    els.list.scrollTop = 0;
    els.listClose.focus({ preventScroll: true });
  });
  function closeList() { els.list.hidden = true; }
  els.listClose.addEventListener("click", closeList);

  // ---------- Open now / Open 24 hours / Favourites ----------
  function quickToggle(id, key, other) {
    $(id).addEventListener("click", function () {
      state[key] = !state[key];
      if (state[key] && other) { state[other.key] = false; $(other.id).setAttribute("aria-pressed", "false"); }
      $(id).setAttribute("aria-pressed", String(state[key]));
      refresh(false);
      fitVisible();
    });
  }
  quickToggle("q-open", "openNow", { id: "q-24", key: "allDay" });  // the two hour filters exclude each other
  quickToggle("q-24", "allDay", { id: "q-open", key: "openNow" });
  quickToggle("q-fav", "favOnly");

  // After a filter change: show what's left, around you if your location is known
  function fitVisible() {
    var shown = visiblePharmacies();
    if (!shown.length) return;
    if (state.radius && state.user) { fitCircle(); return; }
    if (state.user) {
      var near = shown.map(function (p) { return { p: p, km: distanceKm(state.user, p) }; })
        .sort(function (a, b) { return a.km - b.km; }).slice(0, 5).map(function (x) { return x.p; });
      fitTo(near, [state.user.lat, state.user.lng]);
    } else {
      fitTo(shown);
    }
  }

  // "Open now" changes with the clock
  setInterval(function () {
    if (state.openNow) refresh(false);
    else if (!els.list.hidden) renderList();
  }, 60000);

  // ---------- Favourite button in the pharmacy panel ----------
  var favBtn = $("fav");
  function renderFav(id) {
    var on = isFav(id);
    favBtn.textContent = on ? "★" : "☆";
    favBtn.setAttribute("aria-pressed", String(on));
    favBtn.setAttribute("aria-label", on ? "Remove from favourites" : "Add to favourites");
    favBtn.title = on ? "Remove from favourites" : "Add to favourites";
  }
  favBtn.addEventListener("click", function () {
    var id = state.selectedId;
    if (!id) return;
    if (favs[id]) delete favs[id]; else favs[id] = true;
    saveFavs();
    renderFav(id);
    refreshMarkers();
    if (state.favOnly) { refresh(false); }
    else updateSummary(visiblePharmacies().length);
  });

  function startPicking() {
    picking = true;
    closeSheets(); closeFilters(); hideResults();
    document.body.classList.add("picking");
    els.pickloc.hidden = true;
    els.summary.textContent = "Click or tap the map where you are. Press Esc to cancel.";
  }
  function stopPicking() {
    if (!picking) return;
    picking = false;
    document.body.classList.remove("picking");
    if (!state.user) els.pickloc.hidden = false;
    updateSummary(visiblePharmacies().length);
  }
  els.pickloc.addEventListener("click", startPicking);

  function locationFailed(message) {
    els.locate.classList.remove("busy");
    els.summary.textContent = message;
    els.pickloc.hidden = false;
  }

  els.locate.addEventListener("click", function () {
    if (!window.isSecureContext) {
      return locationFailed("Browsers only share your location on https:// or localhost pages. Run node server.js, or set your location on the map.");
    }
    if (!("geolocation" in navigator)) return locationFailed("This browser can't share your location.");
    els.locate.classList.add("busy");
    els.summary.textContent = "Finding your location…";
    // enableHighAccuracy is off on purpose: computers have no GPS, and asking for it
    // makes many of them time out instead of using Wi-Fi positioning.
    navigator.geolocation.getCurrentPosition(function (pos) {
      els.locate.classList.remove("busy");
      setUser(pos.coords.latitude, pos.coords.longitude);
    }, function (err) {
      if (err.code === 1) {
        locationFailed("Location is blocked for this site. Allow it with the icon in the address bar, or set it on the map.");
      } else if (err.code === 2) {
        locationFailed("Your device couldn't work out where it is. On Windows, turn on Settings › Privacy & security › Location. Or set it on the map.");
      } else {
        locationFailed("Finding your location took too long. Try again, or set it on the map.");
      }
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
  });

  refresh(false);

  // Opening hours: use the newest saved check, then look for updates now and then
  var savedHours = loadSavedHours();
  if (savedHours && !(SOURCE && SOURCE.osm && new Date(savedHours.at) < new Date(SOURCE.osm.date))) useHours(savedHours);
  checkHours(false);
  setInterval(function () { checkHours(false); }, 30 * 60 * 1000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) checkHours(false); });
})();
