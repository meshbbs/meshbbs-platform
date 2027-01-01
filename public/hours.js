// A repeater, hour by hour: one small chart for each thing that it counts.
// SPDX-License-Identifier: AGPL-3.0-or-later

/// A level has a lowest and a highest value, or one. A count is added up over a longer time.
/// Shares are of the time that it was running.
export const CHARTS = [
  { id: "battery", title: "Battery", unit: "V", digits: 2, range: (h) => h.battery.map((v) => (v === null ? null : v / 1000)) },
  { id: "chip", title: "Temperature of the chip", unit: "°C", digits: 0, range: (h) => h.chip },
  { id: "sending", title: "On the air", unit: "% of the time", digits: 1, zero: true, share: (h) => h.air[0] },
  { id: "hearing", title: "Hears somebody", unit: "% of the time", digits: 1, zero: true, share: (h) => h.air[1] },
  { id: "passed", title: "Packets sent", unit: "an hour", digits: 0, zero: true, count: (h) => h.sent[0] + h.sent[1] },
  { id: "messages", title: "Messages", unit: "an hour", digits: 1, zero: true, count: (h) => h.channel + h.private },
  { id: "neighbours", title: "Repeaters that it hears directly", unit: "", digits: 0, zero: true, most: (h) => h.neighbours },
  { id: "clients", title: "Radios of people", unit: "in 24 hours", digits: 0, zero: true, most: (h) => h.clients },
  { id: "noise", title: "Noise", unit: "dBm", digits: 0, range: (h) => [h.noise, h.noise] },
];

/// As many hours in one point as keeps them apart on the screen.
export const step = (days) => (days <= 7 ? 1 : days <= 31 ? 6 : 24);

/// So many seconds the clocks here are ahead of UTC at that time.
const ahead = (at) => -60 * new Date(at * 1000).getTimezoneOffset();

/// When the clocks here show this time. If they skip it, when they do, and if they show it twice, the first time.
function boundary(here, zone) {
  const a = here - zone(here - zone(here));
  const b = here - zone(a);
  if (a !== b) return Math.max(a, b);
  return a - 3600 + zone(a - 3600) === here ? a - 3600 : a;
}

/// [{at, until, low, high, value}], with at in seconds. Nothing for a time without any hours. A day is one
/// of those who look at it, and not of Greenwich.
export function points(hours, chart, width, zone = ahead) {
  // An hour is an hour everywhere
  if (width === 1) zone = () => 0;
  const groups = new Map();
  for (const h of hours) {
    const here = Math.floor((h.hour + zone(h.hour)) / 3600 / width) * width * 3600;
    if (!groups.has(here)) groups.set(here, []);
    groups.get(here).push(h);
  }
  const all = [];
  for (const [here, some] of [...groups].sort((a, b) => a[0] - b[0])) {
    const at = boundary(here, zone);
    const minutes = some.reduce((n, h) => n + h.minutes, 0);
    let low, high, value;
    if (chart.range) {
      const known = some.map(chart.range).filter(([a, b]) => a !== null && b !== null);
      if (!known.length) continue;
      [low, high] = [Math.min(...known.map((r) => r[0])), Math.max(...known.map((r) => r[1]))];
      value = known.reduce((n, [a, b]) => n + (a + b) / 2, 0) / known.length;
    } else if (chart.most) {
      value = Math.max(...some.map(chart.most));
    } else {
      if (!minutes) continue;
      // In less than a minute it can count something too, but that says nothing about an hour
      const sum = some.filter((h) => h.minutes).reduce((n, h) => n + (chart.share ?? chart.count)(h), 0);
      value = chart.share ? Math.min(100, (100 * sum) / (minutes * 60)) : (sum * 60) / minutes;
    }
    all.push({ at, until: boundary(here + width * 3600, zone), low: low ?? value, high: high ?? value, value });
  }
  return all;
}

/// Three or four round numbers that the values fit between. Of repeaters and people there are no halves.
export function ticks(low, high, zero, whole) {
  if (zero) low = 0;
  if (high - low < 1e-9) [low, high] = zero ? [0, Math.max(high, 1)] : [low - 1, high + 1];
  const rough = (high - low) / 3;
  const ten = 10 ** Math.max(Math.floor(Math.log10(rough)), whole ? 0 : -9);
  const wide = [1, 2, 2.5, 5, 10].map((n) => n * ten).find((n) => n >= rough && (!whole || Number.isInteger(n)));
  const all = [];
  for (let n = Math.floor(low / wide + 1e-9); n * wide < high + wide * 0.999; n++) all.push(Number((n * wide).toFixed(6)));
  return all;
}

/// As many digits as it takes to tell them apart.
export const digits = (ticks) => [0, 1, 2, 3, 4].find((n) => ticks.every((t) => Math.abs(t - Number(t.toFixed(n))) < 1e-9)) ?? 4;

/// A little isn't nothing.
export function written(value, n) {
  const text = value.toLocaleString("en", { minimumFractionDigits: n, maximumFractionDigits: n });
  return value > 0 && Number(value.toFixed(n)) === 0 ? `under ${(10 ** -n).toFixed(n)}` : text;
}

/// Once a year the clocks show the same hour twice.
export const twice = (at) => [-3600, 3600].some((s) => new Date((at + s) * 1000).getHours() === new Date(at * 1000).getHours());

/// Parts without a gap in between.
export function parts(all, width) {
  const lines = [];
  for (const p of all) {
    const last = lines.at(-1)?.at(-1);
    // A day can have 25 hours
    if (last && p.at - last.at <= (width > 1 ? width + 1 : 1) * 3600) lines.at(-1).push(p);
    else lines.push([p]);
  }
  return lines;
}

if (typeof document !== "undefined") {
  const page = new URLSearchParams(location.search).get("r") ?? "";
  const $ = (q) => document.querySelector(q);
  const svg = (tag, more) => {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(more)) e.setAttribute(k, v);
    return e;
  };
  const make = (tag, text, more = {}) => Object.assign(document.createElement(tag), { textContent: text, ...more });
  const number = written;
  const when = (at, width) => new Date(at * 1000).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(width < 24 ? { hour: "2-digit", minute: "2-digit", ...(twice(at) ? { timeZoneName: "shortOffset" } : {}) } : {}) });
  const span = (p, width) => when(p.at, width) + (width > 1 && width < 24 ? ` to ${new Date(p.until * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "");
  const told = (p, c) => (p.low !== p.high ? `${number(p.low, c.digits)} to ${number(p.high, c.digits)}` : number(p.value, c.digits)) + (c.unit ? ` ${c.unit}` : "");
  const [W, H, L, R, T, B] = [440, 170, 46, 8, 8, 24];

  function draw(chart, hours, days, from, to) {
    const width = step(days);
    const all = points(hours, chart, width);
    if (!all.length) return null;
    const scale = ticks(Math.min(...all.map((p) => p.low)), Math.max(...all.map((p) => p.high)), chart.zero, Boolean(chart.most));
    const [low, high] = [scale[0], scale.at(-1)];
    const x = (at) => L + ((at - from) / (to - from)) * (W - L - R);
    const y = (v) => H - B - ((v - low) / (high - low)) * (H - T - B);
    const figure = document.createElement("figure");
    const caption = make("figcaption", chart.title);
    if (chart.unit) caption.append(make("small", chart.unit));
    const picture = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", tabindex: 0, "aria-label": `${chart.title}: last ${told(all.at(-1), chart)}. Arrow keys go from one time to the next.` });
    for (const v of scale) {
      picture.append(svg("line", { class: "grid", x1: L, x2: W - R, y1: y(v), y2: y(v) }));
      const t = svg("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" });
      t.textContent = number(v, digits(scale));
      picture.append(t);
    }
    // Midnights, as many as fit
    const night = new Date(to * 1000);
    night.setHours(0, 0, 0, 0);
    for (; night / 1000 > from; night.setDate(night.getDate() - Math.max(1, Math.ceil(days / 6)))) {
      const at = night / 1000;
      if (x(at) > W - 24 || x(at) < L + 14) continue;
      const t = svg("text", { x: x(at), y: H - 6, "text-anchor": "middle" });
      t.textContent = new Date(at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      picture.append(t);
    }
    const middle = (p) => x(p.at + (width * 3600) / 2);
    for (const line of parts(all, width)) {
      if (chart.range && line.length > 1) picture.append(svg("path", { class: "band", d: "M" + [...line.map((p) => `${middle(p)} ${y(p.high)}`), ...line.toReversed().map((p) => `${middle(p)} ${y(p.low)}`)].join("L") + "Z" }));
      if (line.length > 1) picture.append(svg("path", { class: "curve", d: "M" + line.map((p) => `${middle(p).toFixed(1)} ${y(p.value).toFixed(1)}`).join("L") }));
      else picture.append(svg("circle", { class: "alone", cx: middle(line[0]), cy: y(line[0].value), r: 2.5 }));
    }
    const cross = svg("line", { class: "cross", y1: T, y2: H - B });
    const here = svg("circle", { class: "here", r: 5 });
    const tip = make("div", "", { className: "tip", hidden: true });
    let at = all.length - 1;
    const point = (i) => {
      at = Math.min(Math.max(i, 0), all.length - 1);
      const p = all[at];
      for (const [k, v] of [["x1", middle(p)], ["x2", middle(p)]]) cross.setAttribute(k, v);
      here.setAttribute("cx", middle(p));
      here.setAttribute("cy", y(p.value));
      picture.append(cross, here);
      tip.replaceChildren(make("b", told(p, chart)), span(p, width));
      tip.hidden = false;
      const left = (middle(p) / W) * picture.clientWidth;
      const right = left > picture.clientWidth / 2;
      tip.style.left = right ? "auto" : `${left + 12}px`;
      tip.style.right = right ? `${picture.clientWidth - left + 12}px` : "auto";
    };
    const away = () => {
      cross.remove();
      here.remove();
      tip.hidden = true;
    };
    const pick = (e) => {
      const box = picture.getBoundingClientRect();
      const want = ((e.clientX - box.left) / box.width) * W;
      point(all.reduce((best, p, i) => (Math.abs(middle(p) - want) < Math.abs(middle(all[best]) - want) ? i : best), 0));
    };
    picture.addEventListener("pointerdown", pick);
    picture.addEventListener("pointermove", pick);
    // A finger always leaves. What it has chosen stays until it chooses something else
    picture.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && away());
    picture.addEventListener("focus", () => point(at));
    picture.addEventListener("blur", away);
    picture.addEventListener("keydown", (e) => {
      const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: all.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      point(to);
    });
    figure.append(caption, picture, tip);
    return figure;
  }

  function table(hours, days) {
    const width = step(days);
    const columns = CHARTS.map((c) => [c, new Map(points(hours, c, width).map((p) => [p.at, p]))]);
    const head = make("tr", "");
    head.append(make("th", "Time"), ...columns.map(([c]) => make("th", c.title + (c.unit ? `, ${c.unit}` : ""))));
    const rows = [...new Set(columns.flatMap(([, m]) => [...m.keys()]))].sort((a, b) => b - a).map((at) => {
      const row = make("tr", "");
      row.append(make("th", span(columns.find(([, m]) => m.has(at))[1].get(at), width)), ...columns.map(([c, m]) => make("td", m.has(at) ? told(m.get(at), { ...c, unit: "" }) : "")));
      return row;
    });
    $("#table table").replaceChildren(head, ...rows);
  }

  const clear = (text) => {
    for (const q of ["#charts", "#now"]) $(q).replaceChildren();
    $("#table").hidden = true;
    $("#said").textContent = text;
  };

  // Only the newest wish counts, and a year takes longer to come than two days
  let wish = 0;

  async function show(days) {
    const mine = ++wish;
    for (const b of document.querySelectorAll("#spans button")) b.setAttribute("aria-pressed", String(b.dataset.days === String(days)));
    let found;
    try {
      const r = await fetch(`/api/hours/${encodeURIComponent(page)}?days=${days}`);
      if (mine !== wish) return;
      if (r.status === 404) return clear("There is no repeater at this address. Perhaps its admin has taken it away.");
      if (!r.ok) throw new Error(r.status);
      found = await r.json();
      if (mine !== wish) return;
    } catch {
      return mine === wish && clear("The site can’t be reached. Check your connection and try again.");
    }
    $("#name").textContent = found.name;
    document.title = `${found.name}: MeshBBS`;
    $("#spans").hidden = false;
    const { hours } = found;
    if (!hours.length) return clear("Nothing from this time.");
    const last = hours.at(-1);
    $("#said").textContent = `Up to ${when(last.hour + 3600, 1)}.`;
    const running = hours.reduce((n, h) => n + h.minutes, 0) / 60;
    const restarts = hours.reduce((n, h) => n + h.restarts, 0);
    const tiles = [last.battery[0] !== null && [`${number(last.battery[0] / 1000, 2)} V`, "battery"], [number(running, 0) + " h", "counted in this time"], [number(restarts, 0), restarts === 1 ? "restart" : "restarts"], [number(last.neighbours, 0), "repeaters in direct reach"]];
    $("#now").replaceChildren(...tiles.filter(Boolean).map(([value, text]) => {
      const li = document.createElement("li");
      li.append(make("b", value), make("span", text));
      return li;
    }));
    // By the site's clock, because this one can be wrong
    const to = found.until;
    // One year of which there are two weeks would be a line at the edge
    const from = Math.max(to - days * 86400, hours[0].hour - 3600);
    const real = Math.max(1, Math.min(days, (to - from) / 86400));
    $("#charts").replaceChildren(...CHARTS.map((c) => draw(c, hours, real, from, to)).filter(Boolean));
    table(hours, real);
    for (const q of ["#now", "#table"]) $(q).hidden = false;
  }

  for (const b of document.querySelectorAll("#spans button")) b.addEventListener("click", () => show(Number(b.dataset.days)));
  show(30);
}
