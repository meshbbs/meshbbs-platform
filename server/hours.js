// What repeaters counted, hour by hour. An admin's app fetches it over the radio and sends it here.
// The format is in variants/meshbbs/HOURS.md of meshbbs-firmware: numbers only, nothing about people.
//
//   POST /api/hours/code   {key}                          -> {code}         to be signed by the repeater
//   POST /api/hours/join   {key, name, code, signature}   -> {page, token, listed}
//   POST /api/hours/add    {page, size, records}, with the token -> {hours, records, listed}  the app deletes only after this
//   POST /api/hours/listing {page, listed, name, lat, lon}, with the token -> {listed}  on the map, or only for who has the address.
//                                                           Without listed that stays, and without lat and lon it has no place
//   POST /api/hours/leave  {all}, with the token          -> {}
//   GET  /api/hours/<page>?days=30                        -> {name, listed, until, hours}
//
// SPDX-License-Identifier: AGPL-3.0-or-later
import { hash } from "./report.js";

const MINUTES = 10 * 60;
/// Of a record, and how large later versions may make it. 30 days at once, and some to spare.
const SIZE = 38;
const LARGEST_SIZE = 96;
const MOST = 800;
/// That in base64, with what JSON puts around it.
export const LARGEST = Math.ceil((MOST * LARGEST_SIZE) / 3) * 4 + 1024;
/// Whole hours are counted from here, as on the repeater.
export const EPOCH = Date.UTC(2026, 0, 1) / 3600_000;
const KEEP_HOURS = 2 * 366 * 24;
const PURPOSE = "MeshBBS owner 1\0";

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const bytes = (text) => Uint8Array.from(text.match(/../g) ?? [], (b) => parseInt(b, 16));
const isHex = (text, size) => typeof text === "string" && text.length === 2 * size && /^[0-9a-f]+$/.test(text);
const random = (size) => hex(crypto.getRandomValues(new Uint8Array(size)));
const one = async (db, statement) => (await db.batch([statement]))[0].results[0];

/// The name comes from a stranger: anything goes, except disguises.
const plain = (text) => (typeof text === "string" ? text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim().slice(0, 32) : "");

export async function code(db, body, now) {
  if (!isHex(body.key, 32)) return null;
  const code = random(16);
  await db.batch([db.prepare("INSERT INTO proofs (code, key, until) VALUES (?1, ?2, ?3)").bind(code, body.key, now + MINUTES)]);
  return { code };
}

/// Only an admin gets this signature from a repeater, and it says for what it is.
async function isProven({ key, code, signature }) {
  const text = new Uint8Array([...new TextEncoder().encode(PURPOSE), ...bytes(key), ...bytes(code)]);
  try {
    const known = await crypto.subtle.importKey("raw", bytes(key), "Ed25519", false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", known, bytes(signature), text);
  } catch {
    return false;
  }
}

export async function join(db, body, now) {
  if (!isHex(body.key, 32) || !isHex(body.code, 16) || !isHex(body.signature, 64)) return null;
  // Good once, also if the signature is wrong
  const known = await one(db, db.prepare("DELETE FROM proofs WHERE code = ?1 RETURNING key, until").bind(body.code));
  if (known?.key !== body.key || known.until < now || !(await isProven(body))) return null;
  const token = random(32);
  const name = plain(body.name) || body.key.slice(0, 8);
  const [{ results }] = await db.batch([
    db
      .prepare("INSERT INTO stations (id, key, name, created) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (key) DO UPDATE SET name = ?3 RETURNING id, listed")
      .bind(random(10), body.key, name, now),
    db.prepare("INSERT INTO keepers (token, station, created) SELECT ?1, id, ?3 FROM stations WHERE key = ?2").bind(await hash(token), body.key, now),
    // An app that was deleted never says so. The newest 20 are enough for all admins
    db.prepare("DELETE FROM keepers WHERE station = (SELECT id FROM stations WHERE key = ?1) AND token NOT IN (SELECT token FROM keepers WHERE station = (SELECT id FROM stations WHERE key = ?1) ORDER BY token = ?2 DESC, created DESC LIMIT 20)").bind(body.key, await hash(token)),
  ]);
  return { page: results[0].id, token, listed: results[0].listed === 1 };
}

async function station(db, token) {
  if (!isHex(token, 32)) return null;
  return (await one(db, db.prepare("SELECT station FROM keepers WHERE token = ?1").bind(await hash(token))))?.station ?? null;
}

/// Undefined without the right token, and false if the page is gone.
const stranger = async (db, body) => (isHex(body.page, 10) && !(await one(db, db.prepare("SELECT id FROM stations WHERE id = ?1").bind(body.page))) ? false : undefined);

/// Null for anything that isn't what a repeater writes.
export async function add(db, token, body, now) {
  const id = await station(db, token);
  if (!id) return await stranger(db, body);
  // An app that mixes up two repeaters must not delete anything from one of them
  if (body.page !== undefined && body.page !== id) return null;
  const { size, records } = body;
  if (!Number.isInteger(size) || size < SIZE || size > LARGEST_SIZE || typeof records !== "string") return null;
  let all;
  try {
    all = Uint8Array.from(atob(records), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  if (all.length === 0 || all.length % size !== 0 || all.length / size > MOST) return null;
  const last = Math.floor(now / 3600) - EPOCH;
  const todo = [];
  for (let at = 0; at < all.length; at += size) {
    const record = all.subarray(at, at + size);
    const hour = record[0] | (record[1] << 8);
    const minutes = record[2];
    if (minutes > 60) return null;
    // From a clock that was wrong. The app needn't send it again
    if (hour > last) continue;
    todo.push(
      db
        .prepare(
          // After a power cut the same hour can come twice. The one with more minutes counts, and then the later one
          `INSERT INTO station_hours AS h (station, hour, minutes, record) VALUES (?1, ?2, ?3, ?4)
           ON CONFLICT (station, hour) DO UPDATE SET minutes = ?3, record = ?4 WHERE ?3 >= h.minutes`,
        )
        .bind(id, hour, minutes, btoa(String.fromCharCode(...record))),
    );
  }
  if (todo.length) await db.batch(todo);
  // The app compares this with what it has sent, before the repeater may delete anything
  const known = await one(db, db.prepare("SELECT listed FROM stations WHERE id = ?1").bind(id));
  return { hours: todo.length, records: all.length / size, listed: known?.listed === 1 };
}

/// On the map, or only for who has the address. What one admin chooses is so for all of them, and an app
/// that only knows a new name or place leaves it as it is.
export async function listing(db, token, body) {
  const id = await station(db, token);
  if (!id) return await stranger(db, body);
  if (body.page !== undefined && body.page !== id) return null;
  const { listed = null, lat = null, lon = null } = body;
  const within = (n, most) => typeof n === "number" && Math.abs(n) <= most;
  if ((listed !== null && typeof listed !== "boolean") || (lat === null) !== (lon === null) || (lat !== null && !(within(lat, 90) && within(lon, 180)))) return null;
  // A repeater without a place says 0, 0. Off the map, its place is nobody's business
  const placed = lat !== null && (lat !== 0 || lon !== 0);
  const short = (n) => (placed ? Math.round(n * 1e5) / 1e5 : null);
  // Repeaters get new names too. Without one, the old one stays
  const done = await one(
    db,
    db
      .prepare(
        `UPDATE stations SET listed = COALESCE(?2, listed), name = COALESCE(NULLIF(?5, ''), name),
           lat = CASE COALESCE(?2, listed) WHEN 1 THEN ?3 END, lon = CASE COALESCE(?2, listed) WHEN 1 THEN ?4 END
         WHERE id = ?1 RETURNING listed`,
      )
      .bind(id, listed === null ? null : Number(listed), short(lat), short(lon), plain(body.name)),
  );
  return done ? { listed: done.listed === 1 } : false;
}

/// For the map: those that are listed and whose page shows something when it opens, which is a whole
/// hour of the last 30 days. The oldest first, so that inventing repeaters pushes nobody out.
export const LISTED = `SELECT page, id, name, lat, lon, hour FROM
  (SELECT s.id AS page, substr(s.key, 1, 16) AS id, s.name, s.lat, s.lon, s.created, ${EPOCH} + (SELECT MAX(h.hour) FROM station_hours h WHERE h.station = s.id AND h.hour < ?1 - ${EPOCH}) AS hour
   FROM stations s WHERE s.listed = 1 AND s.key NOT IN (SELECT key FROM unwanted))
  WHERE hour >= ?1 - 30 * 24 ORDER BY created, page LIMIT 2000`;

/// Every hour, also for repeaters that nobody collects from any more.
export async function forget(db, now) {
  await db.batch([
    db.prepare("DELETE FROM station_hours WHERE hour < ?1").bind(Math.floor(now / 3600) - EPOCH - KEEP_HOURS),
    db.prepare("DELETE FROM proofs WHERE until < ?1").bind(now),
  ]);
}

/// This app doesn't send any more, or the repeater goes with everything.
export async function leave(db, token, body) {
  const id = await station(db, token);
  if (!id) return undefined;
  const gone = body.all === true;
  await db.batch(
    gone
      ? [
          db.prepare("DELETE FROM station_hours WHERE station = ?1").bind(id),
          db.prepare("DELETE FROM keepers WHERE station = ?1").bind(id),
          db.prepare("DELETE FROM stations WHERE id = ?1").bind(id),
        ]
      : [db.prepare("DELETE FROM keepers WHERE token = ?1").bind(await hash(token))],
  );
  return {};
}

/// The numbers of one record, without those that the repeater didn't know.
export function read(record) {
  const all = Uint8Array.from(atob(record), (c) => c.charCodeAt(0));
  const d = new DataView(all.buffer);
  const two = (at) => d.getUint16(at, true);
  const known = (value, none) => (value === none ? null : value);
  return {
    hour: (two(0) + EPOCH) * 3600,
    minutes: all[2],
    restarts: all[3],
    battery: [known(two(4), 0), known(two(6), 0)],
    chip: [known(d.getInt8(8), -128), known(d.getInt8(9), -128)],
    noise: all[10] === 0 ? null : -all[10],
    air: [two(11), two(13)],
    received: [two(15), two(17)],
    sent: [two(19), two(21)],
    errors: two(23),
    duplicates: two(25),
    neighbours: all[27],
    repeaters: all[28],
    clients: all[29],
    adverts: two(30),
    channel: two(32),
    private: two(34),
    posts: two(36),
  };
}

export async function show(db, page, days, now) {
  if (!isHex(page, 10)) return null;
  // The hour that is still running comes when it's over
  const until = Math.floor(now / 3600) - EPOCH;
  const from = until - Math.min(Math.max(Number(days) || 30, 1), 366) * 24;
  const [{ results: known }, { results: hours }] = await db.batch([
    db.prepare("SELECT name, listed FROM stations WHERE id = ?1").bind(page),
    db.prepare("SELECT record FROM station_hours WHERE station = ?1 AND hour >= ?2 AND hour < ?3 ORDER BY hour").bind(page, from, until),
  ]);
  return known.length ? { name: known[0].name, listed: known[0].listed === 1, until: (until + EPOCH) * 3600, hours: hours.map((h) => read(h.record)) } : null;
}
