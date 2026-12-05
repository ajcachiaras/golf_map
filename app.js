/* Golf Map: renders window.GOLF (built by tools/build_data.py) as a Leaflet map plus a stats panel. */
(() => {
  "use strict";

  const { courses, rounds: ALL, generated } = window.GOLF;
  ALL.forEach((r, i) => { r.i = i; });

  // Map shortcuts; a chip appears only when at least one course falls inside its box.
  const REGIONS = [
    { id: "bay", name: "Bay Area", box: [[36.9, -122.8], [38.6, -121.4]] },
    { id: "monterey", name: "Monterey", box: [[36.4, -122.1], [36.9, -121.5]] },
    { id: "central", name: "Central Coast", box: [[34.0, -121.2], [35.7, -119.0]] },
    { id: "hawaii", name: "Hawaii", box: [[18.5, -160.5], [22.5, -154.5]] },
    { id: "minnesota", name: "Minnesota", box: [[43.0, -97.5], [49.5, -89.0]] },
    { id: "east", name: "East Coast", box: [[35.0, -84.5], [41.5, -73.5]] },
  ];

  const state = { year: "all", holes: "all", unfinished: false, course: null, round: null, base: "map" };
  let current = [];
  let stats = new Map();
  let usualGap = null;

  // ---------- helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const finished = r => r.hp === r.h;
  const sum = (xs, f = x => x) => xs.reduce((a, x) => a + f(x), 0);
  const mean = xs => (xs.length ? sum(xs) / xs.length : null);
  const minBy = (xs, f) => xs.reduce((best, x) => (best === null || f(x) < f(best) ? x : best), null);
  const fmt1 = v => (v == null ? "–" : v.toFixed(1));
  const toPar = v => (v > 0 ? `+${v}` : v === 0 ? "E" : `−${-v}`);
  const toPar1 = v => (v > 0 ? `+${v.toFixed(1)}` : v === 0 ? "E" : `−${(-v).toFixed(1)}`);
  const avgPar = v => (v == null ? "–" : toPar1(Math.round(v * 10) / 10));
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const pct = (a, b) => `${Math.round((100 * a) / b)}%`;
  const pd = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const fmtDate = s => pd(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const fmtDay = s => pd(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const fmtMon = s => pd(s).toLocaleDateString("en-US", { month: "short", year: "numeric" });
  const inBox = (c, [[s, w], [n, e]]) => c.lat >= s && c.lat <= n && c.lon >= w && c.lon <= e;
  const isNarrow = () => window.matchMedia("(max-width: 820px)").matches;

  function clubName(key) {
    const [type, num] = key.split(" ");
    if (type === "WOOD") return num === "1" ? "Driver" : `${num}-wood`;
    if (type === "IRON") return `${num}-iron`;
    if (type === "HYBRID") return `${num}-hybrid`;
    if (type === "WEDGE") return { P: "Pitching wedge", S: "Sand wedge", G: "Gap wedge", A: "Approach wedge", L: "Lob wedge" }[num] || `${num} wedge`;
    if (type === "PUTTER") return "Putter";
    return key.toLowerCase();
  }

  // World Handicap System count table for fewer than 20 scores: [differentials used, adjustment].
  const HCP_TABLE = { 3: [1, -2], 4: [1, -1], 5: [1, 0], 6: [2, -1], 7: [2, 0], 8: [2, 0], 9: [3, 0], 10: [3, 0], 11: [3, 0],
    12: [4, 0], 13: [4, 0], 14: [4, 0], 15: [5, 0], 16: [5, 0], 17: [6, 0], 18: [6, 0], 19: [7, 0] };
  function hcpFromDiffs(all) {
    const diffs = all.slice(-20);
    if (diffs.length < 3) return null;
    const [k, adj] = diffs.length >= 20 ? [8, 0] : HCP_TABLE[diffs.length];
    const best = [...diffs].sort((a, b) => a - b).slice(0, k);
    return sum(best) / k + adj;
  }
  function estHandicap(rs) {
    return hcpFromDiffs(rs.filter(r => finished(r) && r.diff != null).map(r => r.diff));
  }

  // Handicap index as it stood before each round, rebuilt from 18Birdies' per-round differentials
  // (9-hole ones are already scaled to 18). Rounds before the third differential use the first index.
  {
    const hist = [];
    let first = null;
    for (const r of ALL) {
      r.hcp = hcpFromDiffs(hist);
      if (finished(r) && r.diff != null) {
        hist.push(r.diff);
        if (first == null && hist.length >= 3) first = hcpFromDiffs(hist);
      }
    }
    for (const r of ALL) if (r.hcp == null) r.hcp = first;
  }
  const rated = r => finished(r) && r.diff != null && r.hcp != null;
  // Strokes over handicap per round, each round weighted by its holes.
  const gapOf = rs => { const h = sum(rs, r => r.h); return h ? sum(rs, r => (r.diff - r.hcp) * r.h) / h : null; };

  function statsFor(rs) {
    const m = new Map();
    for (const r of rs) {
      let s = m.get(r.c);
      if (!s) m.set(r.c, (s = { n: 0, fin: [], first: r.d, last: r.d }));
      s.n++;
      s.last = r.d;
      if (finished(r)) s.fin.push(r);
    }
    for (const s of m.values()) {
      const f18 = s.fin.filter(r => r.h === 18), f9 = s.fin.filter(r => r.h === 9);
      s.avg18 = mean(f18.map(r => r.s));
      s.avg9 = mean(f9.map(r => r.s));
      s.avgTp18 = mean(f18.map(r => r.tp));
      s.avgTp9 = mean(f9.map(r => r.tp));
      s.best18 = minBy(f18, r => r.tp);
      s.best9 = minBy(f9, r => r.tp);
      const hp = sum(s.fin, r => r.hp);
      s.per18 = hp ? (sum(s.fin, r => r.tp) / hp) * 18 : null;
      s.vsHcp = gapOf(s.fin.filter(rated));
    }
    return m;
  }

  // Color: how a course went against your handicap at the time, compared with your usual gap to it.
  function deltaClass(s) {
    if (!s || s.vsHcp == null || usualGap == null) return "d0";
    const d = s.vsHcp - usualGap;
    return d <= -4 ? "d1" : d <= -1.5 ? "d2" : d < 1.5 ? "d3" : d < 4 ? "d4" : "d5";
  }

  function courseLine(s) {
    const parts = [plural(s.n, "round")];
    if (s.avg18 != null) parts.push(`avg ${avgPar(s.avgTp18)} for 18`);
    if (s.avg9 != null) parts.push(`avg ${avgPar(s.avgTp9)} for 9`);
    return parts.join(" · ");
  }

  // ---------- map ----------
  const map = L.map("map", { zoomControl: false, maxZoom: 19, worldCopyJump: true });
  L.control.zoom({ position: "bottomright" }).addTo(map);
  map.createPane("shots").style.zIndex = 450;
  const shotRenderer = L.svg({ pane: "shots" });
  const markerLayer = L.layerGroup().addTo(map);
  const shotLayer = L.layerGroup().addTo(map);

  // Keyless tile sources. In dark mode the street map is inverted with a CSS filter (see .map-dark in style.css).
  const tiles = {
    map: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }),
    sat: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 19, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community" }),
  };
  const darkMQ = window.matchMedia("(prefers-color-scheme: dark)");
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    return t ? t === "dark" : darkMQ.matches;
  };
  let activeTiles = null;
  function setBase(kind) {
    state.base = kind;
    const next = tiles[kind];
    if (next !== activeTiles) {
      if (activeTiles) map.removeLayer(activeTiles);
      next.addTo(map);
      activeTiles = next;
    }
    map.getContainer().classList.toggle("map-dark", kind === "map" && isDark());
    document.querySelectorAll("[data-base]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.base === kind)));
  }
  darkMQ.addEventListener("change", () => setBase(state.base));

  function control(position, className, build) {
    const Ctl = L.Control.extend({
      onAdd() {
        const div = L.DomUtil.create("div", `ctl ${className}`);
        build(div);
        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);
        return div;
      },
    });
    return new Ctl({ position }).addTo(map);
  }

  const regionsHere = REGIONS.filter(rg => courses.some(c => inBox(c, rg.box)));
  function fitRegion(id, animate = true) {
    const rg = REGIONS.find(x => x.id === id);
    const pts = courses.filter(c => !rg || inBox(c, rg.box)).map(c => [c.lat, c.lon]);
    if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 14, animate });
  }

  control("topleft", "chips", div => {
    div.setAttribute("role", "group");
    div.setAttribute("aria-label", "Jump to region");
    div.innerHTML = regionsHere.map(rg => `<button type="button" data-region="${rg.id}">${rg.name}</button>`).join("")
      + `<button type="button" data-region="all">All</button>`;
    div.addEventListener("click", e => {
      const b = e.target.closest("[data-region]");
      if (b) fitRegion(b.dataset.region);
    });
  });

  control("topright", "seg", div => {
    div.setAttribute("role", "group");
    div.setAttribute("aria-label", "Base map");
    div.innerHTML = `<button type="button" data-base="map" aria-pressed="true">Map</button><button type="button" data-base="sat" aria-pressed="false">Satellite</button>`;
    div.addEventListener("click", e => {
      const b = e.target.closest("[data-base]");
      if (!b) return;
      baseBeforeShots = null; // a manual choice sticks
      setBase(b.dataset.base);
    });
  });

  control("bottomleft", "legend", div => {
    div.innerHTML = `<details${isNarrow() ? "" : " open"}><summary>Legend</summary>
      <ul>
        <li><i class="sw d1"></i>4+ strokes better</li>
        <li><i class="sw d2"></i>1.5–4 better</li>
        <li><i class="sw d3"></i>About your usual</li>
        <li><i class="sw d4"></i>1.5–4 worse</li>
        <li><i class="sw d5"></i>4+ strokes worse</li>
      </ul>
      <div class="lg-note">Each round vs. your handicap at the time, compared with how far over it you usually play (<span id="lg-gap">–</span> strokes). Bigger dot = more rounds.</div>
    </details>`;
  });

  function renderMarkers() {
    markerLayer.clearLayers();
    const entries = [...stats.entries()].sort((a, b) => b[1].n - a[1].n);
    let selected = null;
    for (const [i, s] of entries) {
      const c = courses[i];
      const radius = 5 + 2.4 * Math.sqrt(s.n);
      const sel = state.course === i;
      const mk = L.circleMarker([c.lat, c.lon], {
        radius, weight: sel ? 3 : 2, fillOpacity: 1, className: `mk ${deltaClass(s)}${sel ? " sel" : ""}`,
      });
      mk.bindTooltip(`<b>${esc(c.name)}</b><br>${courseLine(s)}`, { direction: "top", offset: [0, -radius], opacity: 1 });
      mk.on("click", () => selectCourse(i));
      mk.addTo(markerLayer);
      if (sel) selected = mk;
    }
    if (selected) selected.bringToFront();
  }

  // Base map to return to after a round's shots switched the map to satellite.
  let baseBeforeShots = null;

  function clearShots() {
    shotLayer.clearLayers();
    map.getContainer().classList.remove("viewing-shots");
    if (baseBeforeShots) setBase(baseBeforeShots);
    baseBeforeShots = null;
  }

  function drawShots(r) {
    clearShots();
    if (!r.shots.length) return false;
    if (state.base !== "sat") baseBeforeShots = state.base;
    const pts = [];
    for (const [club, yds, lat1, lon1, lat2, lon2, hole] of r.shots) {
      const tip = `<b>Hole ${hole}</b> · ${clubName(club)} · ${yds} yds`;
      L.polyline([[lat1, lon1], [lat2, lon2]], { renderer: shotRenderer, className: "shot-line", weight: 3 }).bindTooltip(tip, { sticky: true }).addTo(shotLayer);
      L.circleMarker([lat1, lon1], { renderer: shotRenderer, radius: 4, weight: 2, fillOpacity: 1, className: "shot-start" }).bindTooltip(tip).addTo(shotLayer);
      L.circleMarker([lat2, lon2], { renderer: shotRenderer, radius: 5, weight: 2, fillOpacity: 1, className: "shot-end" }).bindTooltip(tip).addTo(shotLayer);
      pts.push([lat1, lon1], [lat2, lon2]);
    }
    map.getContainer().classList.add("viewing-shots");
    setBase("sat");
    map.flyToBounds(pts, { padding: [60, 60], maxZoom: 18, duration: 0.8 });
    return true;
  }

  function flyToCourse(i, zoom = 15) {
    const c = courses[i];
    map.flyTo([c.lat, c.lon], Math.max(map.getZoom(), zoom), { duration: 0.8 });
  }

  // ---------- selection ----------
  function scrollPanelTop() {
    if (isNarrow()) $(".panel").scrollIntoView({ block: "start", behavior: "smooth" });
    else $(".panel").scrollTo({ top: 0, behavior: "smooth" });
  }

  function selectCourse(i) {
    state.course = i;
    state.round = null;
    clearShots();
    renderView();
    renderMarkers();
    flyToCourse(i, 14);
    scrollPanelTop();
  }

  function selectRound(r) {
    state.course = r.c;
    state.round = r;
    renderView();
    renderMarkers();
    if (!drawShots(r)) flyToCourse(r.c, 15);
    scrollPanelTop();
  }

  function back() {
    if (state.round) {
      const c = state.course;
      state.round = null;
      clearShots();
      renderView();
      renderMarkers();
      flyToCourse(c, 14);
    } else if (state.course != null) {
      state.course = null;
      renderView();
      renderMarkers();
    }
  }

  // ---------- panel views ----------
  const tile = (k, v, s = "") => `<div class="tile"><span class="k">${k}</span><span class="v">${v}</span><span class="s">${s || "&nbsp;"}</span></div>`;

  function roundRow(r) {
    const holes = finished(r) ? `${r.h} holes` : `${r.hp} of ${r.h} holes`;
    return `<li><button type="button" class="no-sw" data-round="${r.i}">
      <span class="nm">${esc(courses[r.c].name)}</span>
      <span class="meta">${fmtDate(r.d)} · ${holes}</span>
      <span class="score">${r.s}<small>${toPar(r.tp)}</small></span>
    </button></li>`;
  }

  function overviewHTML() {
    const fin = current.filter(finished);
    const holes = state.holes === "9" ? 9 : 18;
    const fh = fin.filter(r => r.h === holes);
    const avg = mean(fh.map(r => r.s));
    const avgTp = mean(fh.map(r => r.tp));
    const hcp = estHandicap(current);
    const best = minBy(fh, r => r.tp);
    const n18 = fin.filter(r => r.h === 18).length, n9 = fin.filter(r => r.h === 9).length;
    const latest = current.slice(-5).reverse();
    const list = [...stats.entries()].sort((a, b) => b[1].n - a[1].n || courses[a[0]].name.localeCompare(courses[b[0]].name));
    if (!current.length) return `<p class="note">No rounds match these filters.</p>`;
    return `
      <section class="tiles">
        ${tile("Rounds", current.length, state.holes === "all" ? `${n18} × 18 · ${n9} × 9` : "")}
        ${tile("Courses", stats.size)}
        ${tile(`Avg ${holes} to par`, avgPar(avgTp), avg == null ? "" : `${fmt1(avg)} strokes`)}
        ${tile("Handicap", hcp == null ? "–" : hcp.toFixed(1), "estimate")}
      </section>
      <section>
        <div class="card-head">
          <h2>${holes}-hole scores vs. par</h2>
          <div class="key"><span><i class="k-dot"></i>Round</span><span><i class="k-line"></i><span><span id="trend-win">10</span>-round avg</span></span></div>
        </div>
        <div id="trend" class="trend"></div>
        ${best ? `<p class="note">Best: <button type="button" class="link" data-round="${best.i}">${best.s} (${toPar(best.tp)}) at ${esc(courses[best.c].name)}, ${fmtDate(best.d)}</button></p>` : ""}
      </section>
      <section>
        <h2>Latest rounds</h2>
        <ul class="list">${latest.map(roundRow).join("")}</ul>
      </section>
      <section>
        <h2>Courses<span class="count">${stats.size}</span></h2>
        <ul class="list">${list.map(([i, s]) => `<li><button type="button" data-course="${i}">
          <i class="sw ${deltaClass(s)}"></i>
          <span class="nm">${esc(courses[i].name)}</span>
          <span class="meta">${courseLine(s)}</span>
        </button></li>`).join("")}</ul>
      </section>`;
  }

  function courseHTML(i) {
    const c = courses[i], s = stats.get(i);
    const rs = current.filter(r => r.c === i).reverse();
    const flags = [c.closed && "Closed", c.approx && "Location approximate"].filter(Boolean);
    const span = s ? `${plural(s.n, "round")} · ${fmtMon(s.first)}${s.first.slice(0, 7) !== s.last.slice(0, 7) ? ` – ${fmtMon(s.last)}` : ""}` : "No rounds match these filters";
    let h = `<button type="button" class="back" data-back>← All courses</button>
      <header class="detail-head">
        <h2 class="title">${esc(c.name)}</h2>
        <p class="muted">${span}${flags.length ? ` · ${flags.join(" · ")}` : ""}</p>
      </header>`;
    if (!s) return h;
    const cells = [];
    if (s.avg18 != null) cells.push(tile("Avg 18 to par", avgPar(s.avgTp18), `${fmt1(s.avg18)} strokes · best ${toPar(s.best18.tp)}`));
    if (s.avg9 != null) cells.push(tile("Avg 9 to par", avgPar(s.avgTp9), `${fmt1(s.avg9)} strokes · best ${toPar(s.best9.tp)}`));
    if (s.vsHcp != null && usualGap != null) cells.push(tile("vs. handicap", avgPar(s.vsHcp), `you usually ${avgPar(usualGap)}`));
    if (cells.length) h += `<section class="tiles three">${cells.join("")}</section>`;
    h += `<section><h2>Rounds</h2><div class="table-wrap"><table class="rounds">
      <thead><tr><th>Date</th><th>Holes</th><th class="n">Score</th><th class="n">±</th><th class="n">FW</th><th class="n">GIR</th><th class="n">Putts</th></tr></thead>
      <tbody>${rs.map(r => `<tr data-round="${r.i}" tabindex="0"${finished(r) ? "" : ' class="unf"'}>
        <td>${fmtDate(r.d)}</td>
        <td>${finished(r) ? r.h : `${r.hp}/${r.h}`}</td>
        <td class="n">${r.s}</td>
        <td class="n">${toPar(r.tp)}</td>
        <td class="n">${r.fw ? pct(r.fw[0], r.fw[3]) : "–"}</td>
        <td class="n">${r.gir ? pct(r.gir[0], r.gir[5]) : "–"}</td>
        <td class="n">${r.putts ?? "–"}</td>
      </tr>`).join("")}</tbody></table></div></section>`;
    return h;
  }

  function scorecard(hs) {
    const seg = (from, to, label) => {
      const hh = hs.slice(from, to);
      if (!hh.length) return "";
      const tot = sum(hh);
      return `<table class="card9">
        <tr><th>Hole</th>${hh.map((_, k) => `<td>${from + k + 1}</td>`).join("")}<td class="tot">${label}</td></tr>
        <tr><th>Score</th>${hh.map(v => `<td class="sc">${v || "–"}</td>`).join("")}<td class="tot">${tot || "–"}</td></tr>
      </table>`;
    };
    return hs.length > 9 ? seg(0, 9, "Out") + seg(9, 18, "In") : seg(0, 9, "Tot");
  }

  function roundHTML(r) {
    const c = courses[r.c];
    const [birdies, pars, bogeys, doubles] = r.dist;
    const here = current.filter(x => x.c === r.c);
    const k = here.indexOf(r);
    const prev = k > 0 ? here[k - 1] : null, next = k >= 0 && k < here.length - 1 ? here[k + 1] : null;
    const stat = (label, value, sub) => `<div><dt>${label}</dt><dd>${value}${sub ? `<small>${sub}</small>` : ""}</dd></div>`;
    const fw = r.fw, g = r.gir;
    const shots = [...r.shots].sort((a, b) => a[6] - b[6]);
    return `<button type="button" class="back" data-back>← ${esc(c.name)}</button>
      <header class="detail-head">
        <p class="eyebrow">${fmtDay(r.d)}</p>
        <h2 class="title">${esc(c.name)}</h2>
      </header>
      <div class="hero">
        <span class="big">${r.s}</span><span class="tp">${toPar(r.tp)}</span>
        <span class="muted">${finished(r) ? `${r.h} holes · par ${r.s - r.tp}` : `${r.hp} of ${r.h} holes played`}</span>
      </div>
      <div class="chips">
        <span class="chip"><b>${birdies}</b>birdie${birdies === 1 ? "" : "s"}+</span>
        <span class="chip"><b>${pars}</b>par${pars === 1 ? "" : "s"}</span>
        <span class="chip"><b>${bogeys}</b>bogey${bogeys === 1 ? "" : "s"}</span>
        <span class="chip"><b>${doubles}</b>double${doubles === 1 ? "" : "s"} or worse</span>
      </div>
      <section><h3>Scorecard</h3><div class="cards">${scorecard(r.hs)}</div></section>
      <section><h3>Stats</h3><dl class="stats">
        ${stat("Fairways", fw ? `${fw[0]}/${fw[3]} · ${pct(fw[0], fw[3])}` : "Not tracked", fw ? `missed left ${fw[1]} · right ${fw[2]}` : "")}
        ${stat("Greens in regulation", g ? `${g[0]}/${g[5]} · ${pct(g[0], g[5])}` : "Not tracked", g ? `missed short ${g[3]} · long ${g[4]} · left ${g[1]} · right ${g[2]}` : "")}
        ${stat("Putts", r.putts ?? "Not tracked", r.putts ? `${(r.putts / r.hp).toFixed(2)} per hole` : "")}
        ${stat("Round handicap", r.diff != null ? r.diff.toFixed(1) : "–", r.diff != null ? "from 18Birdies" : "")}
        ${stat("Handicap then", r.hcp != null ? r.hcp.toFixed(1) : "–", rated(r) ? `this round ${avgPar(r.diff - r.hcp)}` : "estimate")}
      </dl></section>
      ${shots.length ? `<section><h3>Measured shots</h3><ul class="shots">${shots.map(s => `<li><span>Hole ${s[6]}</span><span>${clubName(s[0])}</span><span class="n">${s[1]} yds</span></li>`).join("")}</ul>
        <p class="note"><span class="shot-key"></span>Drawn on the map. Hollow dot is where the shot started.</p></section>` : ""}
      <div class="pager">
        <button type="button" ${prev ? `data-round="${prev.i}"` : "disabled"}>← Previous here</button>
        <button type="button" ${next ? `data-round="${next.i}"` : "disabled"}>Next here →</button>
      </div>`;
  }

  function renderView() {
    const v = $("#view");
    if (state.round) v.innerHTML = roundHTML(state.round);
    else if (state.course != null) v.innerHTML = courseHTML(state.course);
    else {
      v.innerHTML = overviewHTML();
      renderTrend();
    }
  }

  // ---------- trend chart ----------
  function renderTrend() {
    const el = $("#trend");
    if (!el) return;
    const holes = state.holes === "9" ? 9 : 18;
    const pts = current.filter(r => finished(r) && r.h === holes);
    if (pts.length < 2) {
      el.innerHTML = `<p class="empty">Not enough ${holes}-hole rounds for a trend.</p>`;
      return;
    }
    const win = pts.length >= 15 ? 10 : 5;
    $("#trend-win").textContent = win;
    const W = el.clientWidth || 360, H = 190, m = { l: 30, r: 8, t: 10, b: 24 };
    const xs = pts.map(r => pd(r.d).getTime());
    let x0 = Math.min(...xs), x1 = Math.max(...xs);
    if (x0 === x1) { x0 -= 15 * 864e5; x1 += 15 * 864e5; }
    // Plot strokes to par, not total strokes, so courses with a par other than 72 compare fairly.
    const ys = pts.map(r => r.tp);
    const step = Math.max(...ys) - Math.min(...ys) > 24 ? 10 : 5;
    const y0 = Math.floor((Math.min(...ys) - 1) / step) * step;
    const y1 = Math.ceil((Math.max(...ys) + 1) / step) * step;
    const X = t => m.l + ((t - x0) / (x1 - x0)) * (W - m.l - m.r);
    const Y = v => m.t + ((y1 - v) / (y1 - y0)) * (H - m.t - m.b);
    const avg = pts.map((_, i) => mean(pts.slice(Math.max(0, i - win + 1), i + 1).map(r => r.tp)));

    let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${holes}-hole scores relative to par over time, ${pts.length} rounds. The rounds are listed by course below.">`;
    for (let v = y0; v <= y1; v += step) {
      svg += `<line class="${v === y0 ? "base" : "grid"}" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`;
      svg += `<text class="tick" x="${m.l - 6}" y="${Y(v)}" dy="0.32em" text-anchor="end">${toPar(v)}</text>`;
    }
    const months = (x1 - x0) / (30 * 864e5);
    const every = months > 20 ? 6 : months > 8 ? 3 : 1;
    const first = pd(pts[0].d);
    let d = new Date(first.getFullYear(), Math.floor(first.getMonth() / every) * every, 1);
    while (d.getTime() <= x1) {
      const t = d.getTime();
      if (t >= x0) {
        const label = d.toLocaleDateString("en-US", { month: "short" }) + ` ’${String(d.getFullYear()).slice(2)}`;
        svg += `<text class="tick" x="${X(t)}" y="${H - 6}" text-anchor="middle">${label}</text>`;
      }
      d = new Date(d.getFullYear(), d.getMonth() + every, 1);
    }
    svg += `<path class="avg" d="${avg.map((v, i) => `${i ? "L" : "M"}${X(xs[i]).toFixed(1)},${Y(v).toFixed(1)}`).join("")}"/>`;
    svg += `<line class="cross" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/>`;
    pts.forEach((r, i) => {
      svg += `<circle class="dot${state.round === r ? " sel" : ""}" data-i="${i}" cx="${X(xs[i]).toFixed(1)}" cy="${Y(r.tp).toFixed(1)}" r="4"/>`;
    });
    svg += `<rect class="hit" x="${m.l - 6}" y="0" width="${W - m.l - m.r + 12}" height="${H}"/></svg>`;
    el.innerHTML = `${svg}<div class="tip" hidden></div>`;

    const svgEl = $("svg", el), tip = $(".tip", el), cross = $(".cross", el), dots = el.querySelectorAll(".dot");
    let hot = -1;
    const nearest = e => {
      const box = svgEl.getBoundingClientRect();
      const mx = ((e.clientX - box.left) / box.width) * W;
      let best = 0;
      xs.forEach((t, i) => { if (Math.abs(X(t) - mx) < Math.abs(X(xs[best]) - mx)) best = i; });
      return best;
    };
    const show = i => {
      if (hot >= 0) dots[hot].setAttribute("r", 4);
      hot = i;
      const r = pts[i], cx = X(xs[i]), cy = Y(r.tp);
      dots[i].setAttribute("r", 6);
      cross.setAttribute("x1", cx);
      cross.setAttribute("x2", cx);
      cross.setAttribute("visibility", "visible");
      tip.innerHTML = `<b>${toPar(r.tp)}</b> (${r.s} on par ${r.s - r.tp}) · ${fmtDate(r.d)}<br>${esc(courses[r.c].name)}<br><span class="muted">${win}-round avg ${toPar1(Math.round(avg[i] * 10) / 10)}</span>`;
      tip.hidden = false;
      const half = tip.offsetWidth / 2;
      tip.style.left = `${Math.min(Math.max(cx, half), W - half)}px`;
      tip.style.top = `${cy}px`;
    };
    const hide = () => {
      if (hot >= 0) dots[hot].setAttribute("r", 4);
      hot = -1;
      tip.hidden = true;
      cross.setAttribute("visibility", "hidden");
    };
    svgEl.addEventListener("pointermove", e => show(nearest(e)));
    svgEl.addEventListener("pointerleave", hide);
    svgEl.addEventListener("click", e => selectRound(pts[nearest(e)]));
  }

  // ---------- filters ----------
  function update() {
    current = ALL.filter(r =>
      (state.year === "all" || r.d.startsWith(state.year)) &&
      (state.holes === "all" || r.h === Number(state.holes)) &&
      (state.unfinished || finished(r)));
    stats = statsFor(current);
    usualGap = gapOf(current.filter(rated));
    const lg = $("#lg-gap");
    if (lg) lg.textContent = avgPar(usualGap);
    renderView();
    renderMarkers();
  }

  const years = [...new Set(ALL.map(r => r.d.slice(0, 4)))].sort().reverse();
  $("#f-year").innerHTML = `<option value="all">All years</option>` + years.map(y => `<option value="${y}">${y}</option>`).join("");
  $("#f-year").addEventListener("change", e => { state.year = e.target.value; update(); });
  $("#f-holes").addEventListener("click", e => {
    const b = e.target.closest("[data-holes]");
    if (!b) return;
    state.holes = b.dataset.holes;
    document.querySelectorAll("[data-holes]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    update();
  });
  $("#f-unfinished").addEventListener("change", e => { state.unfinished = e.target.checked; update(); });

  $("#view").addEventListener("click", e => {
    const t = e.target.closest("[data-round], [data-course], [data-back]");
    if (!t) return;
    if (t.hasAttribute("data-back")) back();
    else if (t.dataset.round != null) selectRound(ALL[Number(t.dataset.round)]);
    else selectCourse(Number(t.dataset.course));
  });
  $("#view").addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const tr = e.target.closest("tr[data-round]");
    if (tr) { e.preventDefault(); selectRound(ALL[Number(tr.dataset.round)]); }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !e.target.closest("select, input")) back();
  });

  let resizeFrame = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(renderTrend);
  }).observe($("#view"));

  // ---------- boot ----------
  const finAll = ALL.filter(finished);
  $("#sub").textContent = `${plural(finAll.length, "round")} at ${plural(new Set(finAll.map(r => r.c)).size, "course")} · ${fmtMon(ALL[0].d)} – ${fmtMon(ALL[ALL.length - 1].d)}`;
  const approx = courses.filter(c => c.approx).length;
  $("#foot").innerHTML = `<p>Scores from an 18Birdies data export, updated ${fmtDate(generated)}. Course locations from OpenStreetMap${approx ? ` (${approx} approximate)` : ""}. Unfinished rounds are never counted in averages. The handicap is an estimate from 18Birdies' per-round numbers, not an official index.</p>`;

  setBase("map");
  fitRegion(regionsHere[0] ? regionsHere[0].id : "all", false);
  update();
})();
