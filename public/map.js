// The map and the lists beside it.
// SPDX-License-Identifier: AGPL-3.0-or-later
const $ = (s, within = document) => within.querySelector(s);
const make = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};
/// Names come from strangers, and Leaflet takes a string for HTML.
const label = (text) => make("span", { textContent: text });
const plain = (n) => Math.round(n).toLocaleString("en-US");
const some = (n, one, more) => `${plain(n)} ${n === 1 ? one : more}`;
const ago = (hours) => (hours <= 1 ? "in the last hour" : hours < 48 ? `${hours} hours ago` : `${Math.round(hours / 24)} days ago`);
const INK = "#000";
const SPOT = "#ffd21f";

const map = L.map("map", { zoomControl: false, worldCopyJump: true }).setView([50, 15], 4);
L.control.zoom({ position: "bottomright" }).addTo(map);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 17,
  className: "tiles",
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);
const links = L.layerGroup().addTo(map);
const dots = L.layerGroup().addTo(map);

let data;
let chosen = null;
/// Of the repeaters with a page of their own, not only the first ones.
let all = false;

const id = (r) => r.id.slice(0, 4).toUpperCase();
const place = (r) => (r.lat === null ? null : [r.lat, r.lon]);

function draw(fit) {
  links.clearLayers();
  dots.clearLayers();
  const by = new Map(data.repeaters.map((r) => [r.id, r]));
  const top = Math.max(1, ...data.links.map((l) => l[2]));
  for (const [a, b, n] of [...data.links].reverse()) {
    const ends = [by.get(a), by.get(b)];
    if (!ends.every((r) => r && place(r))) continue;
    const mine = !chosen || ends.some((r) => r.id === chosen);
    const share = Math.sqrt(Math.min(1, n / top));
    L.polyline(ends.map(place), { color: INK, weight: 1.5 + 7 * share, opacity: mine ? 0.35 + 0.45 * share : 0.08, lineCap: "round" })
      .bindTooltip(label(`${ends[0].name} and ${ends[1].name}: ${plain(n)} packets`), { sticky: true })
      .addTo(links);
  }
  const most = Math.max(1, ...data.repeaters.map((r) => r.packets));
  for (const r of [...data.repeaters].reverse()) {
    if (!place(r)) continue;
    const size = 6 + 12 * Math.sqrt(r.packets / most);
    L.circleMarker(place(r), {
      radius: r.silent ? 9 : size,
      color: r.silent ? INK : "#fff",
      weight: r.silent ? 4 : 2,
      fillColor: r.silent ? SPOT : INK,
      fillOpacity: 1,
      opacity: 1,
    })
      .bindTooltip(label(r.silent ? `${r.name}: last heard ${ago(data.hour - r.hour)}` : r.alone ? `${r.name}: has a page of its own` : `${r.name}: ${plain(r.packets)} packets`))
      .on("click", () => choose(r.id))
      .addTo(dots);
  }
  const placed = data.repeaters.map(place).filter(Boolean);
  if (fit && placed.length) map.fitBounds(placed, { padding: [50, 50], maxZoom: 13 });
}

function row(label, value, share, pick, silent) {
  const button = make("button", { type: "button", className: "row" }, make("span", { textContent: label }), make("b", { textContent: value }));
  button.addEventListener("click", pick);
  const li = make("li", { className: silent ? "silent" : "" }, button);
  if (share !== null) li.append(make("meter", { min: 0, max: 1, value: share, ariaHidden: "true" }));
  return li;
}

function bars(values) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  const top = Math.max(1, ...values);
  svg.setAttribute("viewBox", `0 0 ${values.length * 5} 30`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Packets an hour over the last ${values.length} hours: ${values.map((v) => v ?? "not listening").join(", ")}`);
  values.forEach((v, i) => {
    const h = v === null ? 1 : Math.max(1.5, (v / top) * 29);
    const r = document.createElementNS(NS, "rect");
    for (const [k, n] of Object.entries({ x: i * 5, y: 30 - h, width: 4, height: h })) r.setAttribute(k, n);
    if (v === null) r.setAttribute("class", "none");
    svg.append(r);
  });
  return svg;
}

function lists() {
  const { repeaters, areas, stations } = data;
  const silent = repeaters.filter((r) => r.silent);
  const active = repeaters.filter((r) => r.packets > 0);
  const boards = areas.reduce((n, a) => n + a.boards.length, 0);
  $("#summary").textContent = boards
    ? `In the last 24 hours, ${plain(boards)} ${boards === 1 ? "board" : "boards"} heard ${plain(active.length)} repeaters at work. ${silent.length ? `${silent.length} ${silent.length === 1 ? "has" : "have"} gone silent.` : "None has gone silent."}`
    : stations.length
      ? `${some(stations.length, "repeater shows", "repeaters show")} here what ${stations.length === 1 ? "it" : "they"} counted.`
      : "No board has joined yet. Yours could be the first.";
  const fill = (section, rows) => {
    $(section).hidden = rows.length === 0;
    $(`${section} ol`).replaceChildren(...rows);
  };
  const by = new Map(repeaters.map((r) => [r.id, r]));
  const most = active[0]?.packets ?? 1;
  fill("#silent", silent.slice(0, 20).map((r) => row(r.name, ago(data.hour - r.hour), null, () => choose(r.id), true)));
  fill("#busy", active.slice(0, 10).map((r) => row(r.name, plain(r.packets), r.packets / most, () => choose(r.id))));
  const pages = [...stations].sort((a, b) => b.hour - a.hour || (a.name < b.name ? -1 : 1));
  fill("#stations", pages.slice(0, all ? pages.length : 10).map((s) => row(s.name, ago(data.hour - s.hour), null, () => choose(s.id))));
  $("#stations button.quiet").hidden = all || pages.length <= 10;
  $("#stations button.quiet").textContent = `Show all ${plain(pages.length)}`;
  const top = data.links[0]?.[2] ?? 1;
  fill("#links", data.links.slice(0, 10).map(([a, b, n]) => row(`${by.get(a).name} and ${by.get(b).name}`, plain(n), n / top, () => choose(a, b))));
  $("#areas").hidden = areas.length === 0;
  $("#areas div").replaceChildren(
    ...areas.map((a) => {
      const total = a.hops.reduce((x, y) => x + y, 0);
      const hops = total ? a.hops.reduce((x, n, i) => x + n * i, 0) / total : 0;
      const heard = a.packets.filter((v) => v !== null);
      const facts = [
        ["Packets an hour", heard.length ? plain(heard.reduce((x, y) => x + y, 0) / heard.length) : "Not known yet"],
        ["Channel in use", a.air === null ? "Not known yet" : `${a.air}% of the time`],
        ["Usual distance", `${hops.toFixed(1)} hops`],
        ["Background noise", a.noise === null ? "Not known yet" : `${Math.round(a.noise)} dBm`],
      ];
      return make("article", {},
        make("h3", { textContent: a.name }),
        bars(a.packets),
        make("dl", {}, ...facts.map(([k, v]) => make("div", {}, make("dt", { textContent: k }), make("dd", { textContent: v })))),
        make("p", { textContent: `Heard by ${a.boards.join(", ")}` }),
      );
    }),
  );
}

function leave() {
  history.replaceState(null, "", location.pathname);
  choose(null);
}

/// Without a board that listens, nobody would notice.
const alarmed = (r) => Boolean(data.alerts && !r.alone);

function about(r) {
  const near = new Map();
  for (const [a, b, n] of data.links) {
    if (a === r.id) near.set(b, (near.get(b) ?? 0) + n);
    if (b === r.id) near.set(a, (near.get(a) ?? 0) + n);
  }
  const text = r.alone
    ? "No board that hears it reports to this map, so these are the numbers that it counted itself."
    : `${r.silent ? "Silent for much longer than usual. " : ""}Last heard ${ago(data.hour - r.hour)}. ${plain(r.packets)} packets went through it in the last 24 hours.`;
  const parts = [make("h2", { textContent: r.name }), make("p", { textContent: `${text} Its ID starts with ${id(r)}.` })];
  if (r.page) parts.push(make("p", {}, make("a", { href: `/hours?r=${r.page}`, textContent: "See it hour by hour" }), `. Newest numbers: ${ago(data.hour - r.until)}.`));
  if (near.size) {
    const by = new Map(data.repeaters.map((x) => [x.id, x]));
    const list = [...near].sort((a, b) => b[1] - a[1]).slice(0, 6);
    parts.push(make("ol", {}, ...list.map(([k, n]) => row(by.get(k).name, plain(n), n / list[0][1], () => choose(k)))));
  }
  if (!place(r)) parts.push(make("p", { textContent: "It doesn’t announce where it is, so it isn’t on the map." }));
  return make("div", { className: "about" }, ...parts);
}

function choose(first, second) {
  chosen = first;
  const by = new Map(data.repeaters.map((x) => [x.id, x]));
  const r = by.get(first);
  const box = $("#one");
  box.hidden = !r;
  if (!r) return draw(false);
  const close = make("button", { type: "button", className: "quiet", textContent: "Close" });
  close.addEventListener("click", leave);
  box.replaceChildren(about(r), ...(alarmed(r) ? [form(r)] : []), close);
  history.replaceState(null, "", `#${r.id}`);
  draw(false);
  const where = [r, by.get(second)].filter((x) => x && place(x)).map(place);
  if (where.length > 1) map.fitBounds(where, { padding: [80, 80], maxZoom: 13 });
  else if (where.length) map.panTo(where[0]);
  box.scrollIntoView({ block: "nearest" });
}

/// What is open changes too, but not the form, because somebody may be writing their address there.
function refresh() {
  if (!chosen) return;
  const r = data.repeaters.find((x) => x.id === chosen);
  if (!r) return leave();
  $("#one .about").replaceWith(about(r));
  const old = $("#one form");
  if (old && !alarmed(r)) old.remove();
  if (!old && alarmed(r)) $("#one .about").after(form(r));
}

function form(r) {
  const input = make("input", { type: "email", name: "email", required: true, autocomplete: "email", placeholder: "you@example.org", ariaLabel: "Your email address" });
  const send = make("button", { textContent: "Email me if it goes silent" });
  const said = make("p", { role: "status" });
  const f = make("form", {}, input, send, said);
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    send.disabled = true;
    said.textContent = "One moment.";
    try {
      said.textContent = await (await fetch("/api/alerts/ask", { method: "POST", body: JSON.stringify({ email: input.value, repeater: r.id }) })).text();
    } catch {
      said.textContent = "The site can’t be reached. Check your connection and try again.";
    }
    send.disabled = false;
  });
  return f;
}

// Only the newest wish counts, or an old answer could bring back what is gone
let wish = 0;

async function load(first) {
  const mine = ++wish;
  try {
    const r = await fetch("/api/map");
    if (!r.ok) throw new Error(r.status);
    const found = await r.json();
    if (mine !== wish) return;
    data = found;
    // Both directions of a link are one line
    const pairs = new Map();
    for (const [a, b, n] of data.links) {
      const key = [a, b].sort().join(" ");
      pairs.set(key, (pairs.get(key) ?? 0) + n);
    }
    // One that boards hear too is the same repeater
    const by = new Map(data.repeaters.map((r) => [r.id, r]));
    for (const s of (data.stations ??= [])) {
      let r = by.get(s.id);
      if (!r) data.repeaters.push((r = { id: s.id, name: s.name, lat: s.lat, lon: s.lon, packets: 0, hour: s.hour, silent: false, alone: true }));
      if (r.lat === null) [r.lat, r.lon] = [s.lat, s.lon];
      r.page = s.page;
      r.until = s.hour;
    }
    data.links = [...pairs].map(([key, n]) => [...key.split(" "), n]).sort((a, b) => b[2] - a[2]);
  } catch {
    if (first) $("#summary").textContent = "The numbers can’t be loaded right now. Reload the page to try again.";
    return;
  }
  lists();
  draw(first);
  refresh();
  const wanted = location.hash.slice(1);
  if (first && data.repeaters.some((r) => r.id === wanted)) choose(wanted);
}

$("#stations button.quiet").addEventListener("click", () => {
  all = true;
  lists();
});
await load(true);
const again = () => document.visibilityState === "visible" && load(false);
setInterval(again, 10 * 60_000);
document.addEventListener("visibilitychange", again);
