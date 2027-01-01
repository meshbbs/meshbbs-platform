// Everything the map shows, put together from what the boards heard.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { LISTED } from "./hours.js";
import { LIMIT } from "./report.js";

/// A new board counts from its third report on, so that inventing boards is
/// at least slow. hidden is for the site's owner.
const SHOWN = "b.hidden = 0 AND b.reports >= 3";

/// Not those that the site's owner doesn't want, whoever reports them.
export const WANTED = "r.id NOT IN (SELECT substr(key, 1, 16) FROM unwanted)";

/// Repeaters that every board still listening has missed for too long.
export const SILENT = `SELECT r.id FROM repeaters r JOIN boards b ON b.id = r.board
  WHERE ${SHOWN} AND ${WANTED} AND b.hour >= ?1 - 3 GROUP BY r.id HAVING MIN(b.n - r.n - (${LIMIT})) >= 0`;

const most = (counts) => [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
const count = (map, key, n = 1) => map.set(key, (map.get(key) ?? 0) + n);

/// Repeaters with a page of their own, whose admins chose to show it on the map.
export const stations = async (db, now) => (await db.batch([db.prepare(LISTED).bind(Math.floor(now / 3600))]))[0].results;

export async function view(db, now, window = 24) {
  const hour = Math.floor(now / 3600);
  const from = hour - window;
  const [boards, hours, claims, silent] = await db.batch([
    db.prepare(`SELECT id, name, area, hour FROM boards b WHERE ${SHOWN} AND b.hour >= ?1`).bind(from),
    db.prepare(`SELECT h.* FROM hours h JOIN boards b ON b.id = h.board WHERE ${SHOWN} AND h.hour >= ?1`).bind(from),
    db.prepare(`SELECT r.id, r.name, r.lat, r.lon, r.hour, r.board FROM repeaters r JOIN boards b ON b.id = r.board WHERE ${SHOWN} AND ${WANTED} AND r.hour >= ?1`).bind(hour - 14 * 24),
    db.prepare(SILENT).bind(hour),
  ]);

  // Boards hear the same packets, so within an hour the best one counts
  const best = { heard: new Map(), links: new Map() };
  const areas = new Map();
  const area = new Map();
  for (const b of boards.results) {
    const key = b.area.toLowerCase();
    if (!areas.has(key)) areas.set(key, { name: b.area, boards: [], packets: Array(window).fill(null), hops: [0, 0, 0, 0, 0], noise: [], air: [] });
    areas.get(key).boards.push(b.name);
    area.set(b.id, areas.get(key));
  }
  for (const h of hours.results) {
    const keep = (map, key, n) => map.set(key, Math.max(map.get(key) ?? 0, n));
    for (const [id, n] of Object.entries(JSON.parse(h.heard))) keep(best.heard, `${h.hour} ${id}`, n);
    for (const [a, b, n] of JSON.parse(h.links)) keep(best.links, `${h.hour} ${a} ${b}`, n);
    const a = area.get(h.board);
    if (!a || h.minutes === 0) continue;
    const at = h.hour - from;
    if (at < window) a.packets[at] = Math.max(a.packets[at] ?? 0, Math.round((h.packets * 60) / h.minutes));
    JSON.parse(h.hops).forEach((n, i) => (a.hops[i] += n));
    a.noise.push(h.noise);
    a.air.push(h.air);
  }
  const totals = { heard: new Map(), links: new Map() };
  for (const kind of ["heard", "links"]) {
    for (const [key, n] of best[kind]) count(totals[kind], key.slice(key.indexOf(" ") + 1), n);
  }

  // Name and place as most boards say
  const said = new Map();
  for (const c of claims.results) {
    if (!said.has(c.id)) said.set(c.id, { names: new Map(), places: new Map(), hour: 0, areas: new Set() });
    const s = said.get(c.id);
    count(s.names, c.name);
    if (c.lat !== null) count(s.places, `${c.lat} ${c.lon}`);
    s.hour = Math.max(s.hour, c.hour);
    if (area.has(c.board)) s.areas.add(area.get(c.board).name);
  }
  const quiet = new Set(silent.results.map((r) => r.id));
  const repeaters = [...said].map(([id, s]) => {
    const [lat, lon] = most(s.places)?.split(" ").map(Number) ?? [null, null];
    return { id, name: most(s.names), lat, lon, packets: totals.heard.get(id) ?? 0, hour: s.hour, silent: quiet.has(id), areas: [...s.areas] };
  });
  const mean = (list) => (list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10 : null);
  return {
    hour,
    window,
    repeaters: repeaters.sort((a, b) => b.packets - a.packets || (a.name < b.name ? -1 : 1)),
    links: [...totals.links].map(([key, n]) => [...key.split(" "), n]).filter(([a, b]) => said.has(a) && said.has(b)).sort((a, b) => b[2] - a[2]).slice(0, 5000),
    areas: [...areas.values()].map((a) => ({ ...a, noise: mean(a.noise), air: mean(a.air) })).sort((a, b) => (a.name < b.name ? -1 : 1)),
  };
}
