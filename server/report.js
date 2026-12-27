// What a board sends every hour: lines of text ending in a dot.
//
//   MicroBBS 0.2.0
//   id <32 hex digits>                    a random secret of this board
//   name Mill Hill
//   area Kraków, Poland
//   repeater <id> <lat> <lon> <name>      "- -" if it doesn't say where it is
//   hour <n> <minutes> <packets> <unique> <by hops x5> <noise> <air %>
//   heard <id> <packets>                  these belong to the hour above them
//   link <from> <to> <packets>
//   .
//
// An hour is Unix time / 3600. A repeater's id is the start of its public key.
// "delete" instead of everything after the id removes the board.
// SPDX-License-Identifier: AGPL-3.0-or-later

export const LARGEST = 512 * 1024;
const KEEP_HOURS = 31 * 24;
const ID = /^[0-9a-f]{16}$/;
const COUNT = /^\d{1,7}$/;
const NAME = /^[\p{L}\p{M}\p{N} .,'_-]+$/u;

const degrees = (s, most) => (/^-?\d{1,3}\.\d{1,6}$/.test(s) && Math.abs(Number(s)) <= most ? Number(s) : null);
const between = (s, low, high) => /^-?\d{1,4}(\.\d)?$/.test(s) && Number(s) >= low && Number(s) <= high;

/// Repeater names come from strangers: anything goes, except disguises.
function plain(s) {
  return s.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim().slice(0, 32);
}

/// Returns null for anything that isn't exactly what a board sends.
export function parse(text) {
  const lines = text.split("\n");
  if (lines.pop() !== "" || lines.pop() !== ".") return null;
  const version = lines.shift()?.match(/^(?:Micro|Mini)BBS \d{1,3}\.\d{1,3}\.\d{1,3}$/)?.[0];
  const id = lines.shift()?.match(/^id ([0-9a-f]{32})$/)?.[1];
  if (!version || !id) return null;
  if (lines.length === 1 && lines[0] === "delete") return { id, delete: true };
  const r = { id, version, repeaters: new Map(), hours: [] };
  let hour;
  for (const line of lines) {
    const [what, ...rest] = line.split(" ");
    if (what === "name" || what === "area") {
      const value = rest.join(" ").normalize("NFC");
      if (r[what] || !NAME.test(value) || value.trim() !== value || value.length > 40) return null;
      r[what] = value;
    } else if (what === "repeater" && rest.length >= 3 && ID.test(rest[0]) && !hour && r.repeaters.size < 500) {
      const [lat, lon] = [degrees(rest[1], 90), degrees(rest[2], 180)];
      const placed = lat !== null && lon !== null;
      if (!placed && (rest[1] !== "-" || rest[2] !== "-")) return null;
      r.repeaters.set(rest[0], { name: plain(rest.slice(3).join(" ")) || rest[0].slice(0, 4).toUpperCase(), lat, lon });
    } else if (what === "hour" && rest.length === 7) {
      const [at, minutes, packets, unique, hops, noise, air] = rest;
      const fine = [at, minutes, packets, unique].every((n) => COUNT.test(n)) && Number(minutes) <= 60;
      if (!fine || !/^\d{1,7}(\/\d{1,7}){4}$/.test(hops) || !between(noise, -200, 0) || !between(air, 0, 100)) return null;
      if (Number(at) <= (hour?.at ?? 0) || r.hours.length >= 24) return null;
      hour = { at: Number(at), minutes: Number(minutes), packets: Number(packets), hops: hops.split("/").map(Number), noise: Number(noise), air: Number(air), heard: {}, links: [] };
      r.hours.push(hour);
    } else if (what === "heard" && hour && rest.length === 2 && r.repeaters.has(rest[0]) && COUNT.test(rest[1])) {
      hour.heard[rest[0]] = Number(rest[1]);
    } else if (what === "link" && hour && rest.length === 3 && r.repeaters.has(rest[0]) && r.repeaters.has(rest[1]) && COUNT.test(rest[2])) {
      if (hour.links.length >= 200) return null;
      hour.links.push([rest[0], rest[1], Number(rest[2])]);
    } else {
      return null;
    }
  }
  return r.name && r.area ? r : null;
}

export async function hash(text) {
  const sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, "0")).join("");
}

/// Hours of silence after which something is probably wrong: twice what is
/// usual for this repeater as this board hears it. MeshCore repeaters may
/// announce themselves only every 47 hours, so new ones get four days.
export const LIMIT = "CASE WHEN r.n - r.n0 < 72 THEN 96 ELSE MIN(96, MAX(6, 2 * r.gap)) END";

export async function save(db, r, now) {
  const id = await hash(r.id);
  if (r.delete) {
    await db.batch(["hours", "repeaters"].map((t) => db.prepare(`DELETE FROM ${t} WHERE board = ?1`).bind(id)).concat(db.prepare("DELETE FROM boards WHERE id = ?1").bind(id)));
    return;
  }
  const this_hour = Math.floor(now / 3600);
  const [{ results: known }] = await db.batch([db.prepare("SELECT hour, n FROM boards WHERE id = ?1").bind(id)]);
  let { hour: last, n } = known[0] ?? { hour: 0, n: 0 };
  // Only hours we don't have, and none from a wrong clock
  const hours = r.hours.filter((h) => h.at > last && h.at < this_hour && h.at >= this_hour - 25);
  const todo = [];
  const heard = new Map();
  for (const h of hours) {
    last = h.at;
    if (h.minutes >= 30) n++;
    for (const key of Object.keys(h.heard)) {
      const was = heard.get(key);
      heard.set(key, { first: was?.first ?? n, longest: Math.max(was?.longest ?? 0, was ? n - was.n : 0), n, hour: h.at });
    }
    todo.push(
      db
        .prepare("INSERT OR IGNORE INTO hours (hour, board, minutes, packets, hops, noise, air, heard, links) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)")
        .bind(h.at, id, h.minutes, h.packets, JSON.stringify(h.hops), h.noise, h.air, JSON.stringify(h.heard), JSON.stringify(h.links)),
    );
  }
  const board = db
    .prepare(
      `INSERT INTO boards (id, name, area, version, hour, n) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (id) DO UPDATE SET name = ?2, area = ?3, version = ?4, hour = ?5, n = ?6, reports = reports + 1`,
    )
    .bind(id, r.name, r.area, r.version, last, n);
  for (const [key, h] of heard) {
    const { name, lat, lon } = r.repeaters.get(key);
    todo.push(
      db
        .prepare(
          // A silence longer than the limit was a failure, not a habit
          `INSERT INTO repeaters AS r (id, board, name, lat, lon, hour, n0, n, gap) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
           ON CONFLICT (id, board) DO UPDATE SET name = ?3, lat = ?4, lon = ?5, hour = ?6, n = ?8,
             gap = MAX(r.gap, ?9, CASE WHEN ?7 - r.n < ${LIMIT} THEN ?7 - r.n ELSE 0 END)`,
        )
        .bind(key, id, name, lat, lon, h.hour, h.first, h.n, h.longest),
    );
  }
  const old = this_hour - KEEP_HOURS;
  await db.batch([
    board,
    ...todo,
    db.prepare("DELETE FROM hours WHERE hour < ?1 OR board IN (SELECT id FROM boards WHERE hour < ?1)").bind(old),
    db.prepare("DELETE FROM repeaters WHERE hour < ?1 OR board IN (SELECT id FROM boards WHERE hour < ?1)").bind(old),
    db.prepare("DELETE FROM boards WHERE hour > 0 AND hour < ?1").bind(old),
  ]);
}
