// What repeaters counted: with a real database, real signatures and the samples of the firmware.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import worker from "../server/worker.js";
import * as hours from "../server/hours.js";
import { view } from "../server/map.js";
const { EPOCH, read } = hours;
import { database } from "./database.mjs";

const NOW = Math.floor(Date.now() / 1000);
const HOUR = Math.floor(NOW / 3600) - EPOCH;

function repeater() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ type: "spki", format: "der" }).subarray(-32);
  return { key: raw.toString("hex"), sign: (code, purpose = "MeshBBS owner 1\0") => sign(null, Buffer.concat([Buffer.from(purpose), raw, Buffer.from(code, "hex")]), privateKey).toString("hex") };
}

function record(hour, { minutes = 60, battery = [4010, 4080], chip = [-3, 12], noise = 105, packets = 300, size = 38 } = {}) {
  const b = Buffer.alloc(size);
  b.writeUInt16LE(hour, 0);
  [b[2], b[3]] = [minutes, 1];
  b.writeUInt16LE(battery[0], 4);
  b.writeUInt16LE(battery[1], 6);
  b.writeInt8(chip[0], 8);
  b.writeInt8(chip[1], 9);
  b[10] = noise;
  [61, 120, packets, 7, 200, 9, 3, 88].forEach((n, i) => b.writeUInt16LE(n, 11 + 2 * i));
  [b[27], b[28], b[29]] = [4, 11, 23];
  [5, 6, 7, 8].forEach((n, i) => b.writeUInt16LE(n, 30 + 2 * i));
  return b;
}

const site = (limit = true) => {
  const env = { DB: database(), HOURS: { limit: async () => ({ success: limit }) } };
  const call = async (path, body, token) => {
    const r = await worker.fetch(new Request("https://meshbbs.org/api/hours/" + path, body === undefined ? {} : { method: "POST", body: JSON.stringify(body), headers: token ? { Authorization: "Bearer " + token } : {} }), env);
    const text = await r.text();
    return { status: r.status, ...(r.headers.get("Content-Type").includes("json") ? JSON.parse(text) : { text }) };
  };
  return { env, call };
};

async function joined(s, r = repeater(), name = "Mill Hill") {
  const { code } = await s.call("code", { key: r.key });
  const { page, token } = await s.call("join", { key: r.key, name, code, signature: r.sign(code) });
  return { page, token, r };
}

const send = (s, token, records, size = 38) => s.call("add", { size, records: Buffer.concat(records).toString("base64") }, token);

test("an admin joins, sends hours, and anybody with the address sees them", async () => {
  const s = site();
  const { page, token } = await joined(s);
  assert.match(page, /^[0-9a-f]{20}$/);
  assert.deepEqual(await send(s, token, [record(HOUR - 2), record(HOUR - 1, { battery: [0, 0], chip: [-128, -128], noise: 0 })]), { status: 200, hours: 2, records: 2, listed: false });
  const { name, hours } = await s.call(page);
  assert.equal(name, "Mill Hill");
  assert.deepEqual(hours[0], {
    hour: (HOUR - 2 + EPOCH) * 3600, minutes: 60, restarts: 1, battery: [4010, 4080], chip: [-3, 12], noise: -105, air: [61, 120], received: [300, 7], sent: [200, 9],
    errors: 3, duplicates: 88, neighbours: 4, repeaters: 11, clients: 23, adverts: 5, channel: 6, private: 7, posts: 8,
  });
  // Unknown isn't zero
  assert.deepEqual([hours[1].battery, hours[1].chip, hours[1].noise], [[null, null], [null, null], null]);
  // Neither the key nor the secret is on the page, and the secret isn't even kept
  const all = JSON.stringify(s.env.DB.raw.prepare("SELECT * FROM keepers").all());
  assert.ok(!all.includes(token));
});

test("only whoever has the repeater's signature gets in", async () => {
  const s = site();
  const [r, other] = [repeater(), repeater()];
  const fresh = async () => (await s.call("code", { key: r.key })).code;
  const tries = [
    async (code) => ({ key: r.key, code, signature: other.sign(code) }),
    async (code) => ({ key: r.key, code, signature: r.sign(code, "Something else 1") }),
    async (code) => ({ key: r.key, code, signature: r.sign(await fresh()) }),
    async (code) => ({ key: other.key, code, signature: other.sign(code) }),
    async () => ({ key: r.key, code: "00".repeat(16), signature: r.sign("00".repeat(16)) }),
    async (code) => ({ key: r.key, code, signature: "zz" }),
  ];
  for (const t of tries) assert.equal((await s.call("join", await t(await fresh()))).status, 400);
  // Good once
  const code = await fresh();
  const right = { key: r.key, name: "x", code, signature: r.sign(code) };
  assert.equal((await s.call("join", right)).status, 200);
  assert.equal((await s.call("join", right)).status, 400);
  // And not for long
  const late = await fresh();
  s.env.DB.raw.exec("UPDATE proofs SET until = 5");
  assert.equal((await s.call("join", { key: r.key, code: late, signature: r.sign(late) })).status, 400);
});

test("the same hour twice: the one with more minutes, or the later one", async () => {
  const s = site();
  const { page, token } = await joined(s);
  const packets = async () => (await s.call(page)).hours.map((h) => [h.minutes, h.received[0]]);
  await send(s, token, [record(HOUR - 1, { minutes: 50, packets: 1 })]);
  await send(s, token, [record(HOUR - 1, { minutes: 20, packets: 2 })]);
  assert.deepEqual(await packets(), [[50, 1]]);
  await send(s, token, [record(HOUR - 1, { minutes: 50, packets: 3 })]);
  assert.deepEqual(await packets(), [[50, 3]]);
  await send(s, token, [record(HOUR - 1, { minutes: 60, packets: 4 })]);
  assert.deepEqual(await packets(), [[60, 4]]);
});

test("two admins have the same page, and each can stop", async () => {
  const s = site();
  const a = await joined(s);
  const b = await joined(s, a.r, "Mill Hill 2");
  assert.equal(a.page, b.page);
  assert.notEqual(a.token, b.token);
  assert.equal((await s.call(a.page)).name, "Mill Hill 2");
  assert.equal((await s.call("leave", {}, a.token)).status, 200);
  assert.equal((await send(s, a.token, [record(HOUR - 1)])).status, 401);
  assert.equal((await send(s, b.token, [record(HOUR - 1)])).hours, 1);
  // Everything about this repeater
  assert.equal((await s.call("leave", { all: true }, b.token)).status, 200);
  assert.equal((await s.call(a.page)).status, 404);
  for (const t of ["stations", "keepers", "station_hours"]) assert.equal(s.env.DB.raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0, t);
});

test("what isn't from a repeater, and a clock that was ahead", async () => {
  const s = site();
  const { page, token } = await joined(s);
  for (const body of [{}, { size: 38, records: "" }, { size: 38, records: "%%" }, { size: 37, records: record(HOUR).toString("base64") }, { size: 38, records: record(HOUR).subarray(1).toString("base64") }, { size: 38, records: record(HOUR - 1, { minutes: 61 }).toString("base64") }, { size: 38, records: 7 }]) assert.equal((await s.call("add", body, token)).status, 400, JSON.stringify(body));
  for (const t of [undefined, "x", "00".repeat(32)]) assert.equal((await send(s, t, [record(HOUR - 1)])).status, 401);
  const some = await send(s, token, [record(HOUR + 2), record(HOUR - 1)]);
  assert.deepEqual([some.hours, some.records], [1, 2]);
  assert.equal((await s.call(page)).hours.length, 1);
  // A later version with more in it
  assert.equal((await send(s, token, [record(HOUR - 3, { size: 44 }), record(HOUR - 2, { size: 44 })], 44)).hours, 2);
  assert.equal((await s.call(page)).hours.length, 3);
  assert.equal((await site(false).call("code", { key: "ab".repeat(32) })).status, 429);
});

test("30 days at once, and only as many as somebody wants to see", async () => {
  const s = site();
  const { page, token } = await joined(s);
  const all = Array.from({ length: 720 }, (_, i) => record(HOUR - 720 + i));
  assert.equal((await send(s, token, all)).hours, 720);
  assert.equal((await s.call(page)).hours.length, 720);
  assert.equal((await s.call(page + "?days=2")).hours.length, 48);
});

test("after two years nothing is left, also if nobody sends any more", async () => {
  const s = site();
  const { page, token } = await joined(s);
  await send(s, token, [record(HOUR - 1)]);
  await hours.forget(s.env.DB, NOW + 731 * 86400);
  assert.equal((await s.call(page)).hours.length, 1);
  await s.call("code", { key: "ab".repeat(32) });
  await hours.forget(s.env.DB, NOW + 733 * 86400);
  assert.equal((await s.call(page)).hours.length, 0);
  assert.equal(s.env.DB.raw.prepare("SELECT COUNT(*) AS n FROM proofs").get().n, 0);
});

test("a page's address isn't in the log", async (t) => {
  const s = site();
  const { page } = await joined(s);
  const log = t.mock.method(console, "error", () => {});
  s.env.DB.batch = async () => { throw new Error("no database"); };
  assert.equal((await s.call(page)).status, 503);
  assert.ok(!JSON.stringify(log.mock.calls.map((c) => c.arguments)).includes(page));
});

test("an hour shows when it's over, and the page says until when", async () => {
  const s = site();
  const { page, token } = await joined(s);
  await send(s, token, [record(HOUR - 1), record(HOUR)]);
  const shown = await s.call(page);
  assert.equal(shown.until, (HOUR + EPOCH) * 3600);
  assert.deepEqual(shown.hours.map((h) => h.hour), [(HOUR - 1 + EPOCH) * 3600]);
});

test("a page that is gone, and an app that isn't known any more", async () => {
  const s = site();
  const a = await joined(s);
  // 20 others who joined later than anybody can, so only the newest one is there because it's the newest
  for (let i = 0; i < 20; i++) s.env.DB.raw.prepare("INSERT INTO keepers (token, station, created) VALUES (?, ?, ?)").run("x" + i, a.page, NOW + 1000);
  const b = await joined(s, a.r);
  assert.equal(s.env.DB.raw.prepare("SELECT COUNT(*) AS n FROM keepers").get().n, 20);
  const body = { page: a.page, size: 38, records: record(HOUR - 1).toString("base64") };
  assert.equal((await s.call("add", body, b.token)).records, 1);
  assert.equal((await s.call("add", body, a.token)).status, 401);
  await s.call("leave", { all: true }, b.token);
  assert.equal((await s.call("add", body, a.token)).status, 410);
});

test("hours of one repeater don't end up with another one", async () => {
  const s = site();
  const [a, b] = [await joined(s), await joined(s)];
  assert.equal((await s.call("add", { page: b.page, size: 38, records: record(HOUR - 1).toString("base64") }, a.token)).status, 400);
  assert.deepEqual([(await s.call(a.page)).hours, (await s.call(b.page)).hours], [[], []]);
});

test("a month of the largest records", async () => {
  const s = site();
  const { token } = await joined(s);
  const all = Array.from({ length: 800 }, (_, i) => record(HOUR - 800 + i, { size: 96 }));
  assert.equal((await send(s, token, all, 96)).records, 800);
  assert.equal((await send(s, token, [...all, all[0]], 96)).status, 400);
});

test("a name without tricks", async () => {
  const s = site();
  assert.equal((await s.call((await joined(s, repeater(), "‮evil\n" + "x".repeat(50))).page)).name.length, 32);
  const r = repeater();
  assert.equal((await s.call((await joined(s, r, 5)).page)).name, r.key.slice(0, 8));
  assert.equal(read(record(5).toString("base64")).hour, (EPOCH + 5) * 3600);
});

test("unlisted until an admin makes it public, and then it's on the map", async () => {
  const s = site();
  const a = await joined(s);
  const { token } = a;
  const shown = async () => (await view(s.env.DB, NOW)).stations;
  const set = (body, t = token) => s.call("listing", body, t);
  const here = { listed: true, lat: 50.0614312, lon: 19.937 };
  await send(s, token, [record(HOUR - 3), record(HOUR - 2)]);
  assert.equal((await s.call(a.page)).listed, false);
  assert.deepEqual(await shown(), []);
  assert.deepEqual(await set({ page: a.page, ...here }), { status: 200, listed: true });
  assert.deepEqual(await shown(), [{ page: a.page, id: a.r.key.slice(0, 16), name: "Mill Hill", lat: 50.06143, lon: 19.937, hour: HOUR - 2 + EPOCH }].map((x) => ({ __proto__: null, ...x })));
  assert.equal((await s.call(a.page)).listed, true);
  // Another admin sees what is set, and joining doesn't change it
  const { code } = await s.call("code", { key: a.r.key });
  const b = await s.call("join", { key: a.r.key, name: "Mill Hill 2", code, signature: a.r.sign(code) });
  assert.deepEqual([b.page, b.listed, (await shown())[0].name], [a.page, true, "Mill Hill 2"]);
  // Without a place it's only in the list
  for (const nowhere of [{}, { lat: 0, lon: 0 }, { lat: null, lon: null }]) {
    await set({ listed: true, ...nowhere });
    assert.deepEqual((await shown()).map((x) => [x.lat, x.lon]), [[null, null]]);
  }
  // A repeater with a new name, and an app that says none, or nothing that is one
  for (const name of ["Wieża\n", undefined, "", 5, " "]) {
    await set({ ...here, name });
    assert.equal((await shown())[0].name, "Wieża");
  }
  // An app that only knows a new name or place changes nothing else, whatever it thinks is set
  assert.deepEqual(await set({ page: a.page, name: "Hill", lat: 1, lon: 2 }, b.token), { status: 200, listed: true });
  assert.deepEqual((await shown()).map((x) => [x.name, x.lat, x.lon]), [["Hill", 1, 2]]);
  assert.equal((await send(s, b.token, [record(HOUR - 2)])).listed, true);
  // Off the map, its place is gone, and the page stays
  assert.deepEqual(await set({ ...here, listed: false }, b.token), { status: 200, listed: false });
  assert.deepEqual(await shown(), []);
  assert.deepEqual({ ...s.env.DB.raw.prepare("SELECT listed, lat, lon FROM stations").get() }, { listed: 0, lat: null, lon: null });
  assert.equal((await s.call(a.page)).hours.length, 2);
  assert.deepEqual(await set({ name: "Hill 2", lat: 1, lon: 2 }), { status: 200, listed: false });
  assert.deepEqual({ ...s.env.DB.raw.prepare("SELECT name, listed, lat, lon FROM stations").get() }, { name: "Hill 2", listed: 0, lat: null, lon: null });
  assert.equal((await send(s, token, [record(HOUR - 2)])).listed, false);
  await set(here);
  assert.equal((await shown()).length, 1);
  await s.call("leave", { all: true }, token);
  assert.deepEqual(await shown(), []);
  assert.equal((await set({ page: a.page, ...here })).status, 410);
});

test("only its admins put a repeater on the map, and only where there are places", async () => {
  const s = site();
  const [a, b] = [await joined(s), await joined(s)];
  await send(s, a.token, [record(HOUR - 1)]);
  const set = (body, t = a.token) => s.call("listing", body, t);
  for (const t of ["", "ab".repeat(32), "x"]) assert.equal((await set({ page: a.page, listed: true }, t)).status, 401);
  for (const body of [
    { listed: 1 }, { lat: 5 }, { lat: 95, lon: 5 }, { listed: "true" }, { listed: true, lat: 50 }, { listed: true, lon: 19 }, { listed: true, lat: 91, lon: 0 }, { listed: true, lat: 0, lon: -181 },
    { listed: true, lat: "50", lon: "19" }, { listed: true, lat: [50], lon: [19] }, { page: b.page, listed: true }, { page: "x", listed: true },
  ]) {
    assert.equal((await set(body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual((await view(s.env.DB, NOW)).stations, []);
});

test("what the site's owner doesn't want stays off the map, also after joining again", async () => {
  const s = site();
  const a = await joined(s);
  s.env.DB.raw.exec("INSERT INTO unwanted SELECT key FROM stations");
  await s.call("leave", { all: true }, a.token);
  const b = await joined(s, a.r);
  await send(s, b.token, [record(HOUR - 1)]);
  assert.equal((await s.call("listing", { listed: true }, b.token)).listed, true);
  assert.deepEqual((await view(s.env.DB, NOW)).stations, []);
  assert.equal((await s.call(b.page)).hours.length, 1);
});

test("on the map as long as something comes", async () => {
  const s = site();
  const { token } = await joined(s);
  await s.call("listing", { listed: true }, token);
  const shown = async (later) => (await view(s.env.DB, NOW + later * 86400)).stations.length;
  assert.equal(await shown(0), 0);
  // Like its page, which shows an hour when it's over, and 30 days when it opens
  await send(s, token, [record(HOUR)]);
  assert.equal(await shown(0), 0);
  await send(s, token, [record(HOUR - 1)]);
  assert.deepEqual([await shown(0), await shown(29), await shown(30.1)], [1, 1, 0]);
});

test("as many as the map can take, and the front door knows the way", async () => {
  const s = site();
  const add = s.env.DB.raw.prepare("INSERT INTO stations (id, key, name, created, listed) VALUES (?, ?, ?, ?, 1)");
  const one = s.env.DB.raw.prepare("INSERT INTO station_hours (station, hour, minutes, record) VALUES (?, ?, 60, '')");
  for (let i = 0; i < 2001; i++) {
    const id = i.toString(16).padStart(20, "0");
    add.run(id, id.padStart(64, "0"), i === 2000 ? "A new one" : "x", i);
    one.run(id, HOUR - 1);
  }
  const all = (await view(s.env.DB, NOW)).stations;
  assert.deepEqual([all.length, all.some((x) => x.name === "A new one")], [2000, false]);
  const r = await worker.fetch(new Request("https://meshbbs.org/api/map"), { ...s.env, ALERTS_FROM: "" });
  assert.equal((await r.json()).stations.length, 2000);
  assert.equal((await worker.fetch(new Request("https://meshbbs.org/api/hours/listing"), s.env)).status, 404);
});
