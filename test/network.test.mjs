// The network page's server with a real SQLite database, a made-up mesh and a clock.
import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../server/worker.js";
import { view } from "../server/map.js";
import { parse, save } from "../server/report.js";
import { ask, check, choose } from "../server/alerts.js";
import { database } from "./database.mjs";

const START = 500_000;
const [A, B, C] = ["a309090909090909", "2f09090909090909", "7709090909090909"];
const BOARD = "ab".repeat(16);

const NAMES = `repeater ${A} 50.06143 19.93700 Kopiec\nrepeater ${B} 50.10000 20.01000 Wieża 2\nrepeater ${C} - - Piwnica\n`;
const hour = (at, { minutes = 60, packets = 800, heard = { [A]: 120, [B]: 90 }, links = [[A, B, 88]] } = {}) =>
  `hour ${at} ${minutes} ${packets} 210 100/80/60/40/20 -117 3.1\n` +
  Object.entries(heard).map(([k, n]) => `heard ${k} ${n}\n`).join("") +
  links.map((l) => `link ${l.join(" ")}\n`).join("");
const report = (hours, { id = BOARD, name = "Mill Hill", area = "Kraków, Poland", names = NAMES } = {}) =>
  `MicroBBS 0.2.0\nid ${id}\nname ${name}\narea ${area}\n${names}${hours}.\n`;

/// Sends one report for each hour from..to-1.
async function hours(db, from, to, options, board) {
  for (let h = from; h < to; h++) await save(db, parse(report(hour(h, options), board)), (h + 1) * 3600 + 300);
}

const at = (h) => h * 3600 + 1200;

test("links, busiest repeaters and health, and nothing about people", async () => {
  const db = database();
  await hours(db, START, START + 5);
  const m = await view(db, at(START + 5));
  assert.deepEqual(m.repeaters, [
    { id: A, name: "Kopiec", lat: 50.06143, lon: 19.937, packets: 600, hour: START + 4, silent: false, areas: ["Kraków, Poland"] },
    { id: B, name: "Wieża 2", lat: 50.1, lon: 20.01, packets: 450, hour: START + 4, silent: false, areas: ["Kraków, Poland"] },
  ]);
  assert.deepEqual(m.links, [[A, B, 440]]);
  const [a] = m.areas;
  assert.deepEqual([a.name, a.boards, a.noise, a.air, a.hops], ["Kraków, Poland", ["Mill Hill"], -117, 3.1, [500, 400, 300, 200, 100]]);
  assert.deepEqual(a.packets.slice(-6), [null, 800, 800, 800, 800, 800]);
  assert.ok(!JSON.stringify(db.raw.prepare("SELECT * FROM boards").all()).includes(BOARD), "the secret is not stored");
});

test("a packet heard by two boards counts once, and most boards decide where a repeater is", async () => {
  const db = database();
  await hours(db, START, START + 3);
  await hours(db, START, START + 3, { heard: { [A]: 200 }, links: [[A, B, 10]] }, { id: "cd".repeat(16), name: "Two", area: "KRAKÓW, Poland" });
  const wrong = NAMES.replace("50.06143 19.93700 Kopiec", "0.10000 0.10000 Hacked");
  await hours(db, START, START + 3, {}, { id: "ef".repeat(16), name: "Three", names: wrong });
  const m = await view(db, at(START + 3));
  assert.deepEqual(m.repeaters.find((r) => r.id === A).packets, 600);
  assert.deepEqual([m.repeaters[0].name, m.repeaters[0].lat], ["Kopiec", 50.06143]);
  assert.deepEqual(m.links, [[A, B, 264]]);
  assert.deepEqual(m.areas.map((a) => a.boards.length), [3]);
});

test("the same hour never counts twice, and clocks that are wrong don't count", async () => {
  const db = database();
  const now = at(START + 3);
  const three = parse(report(hour(START) + hour(START + 1) + hour(START + 2)));
  for (let i = 0; i < 3; i++) await save(db, three, now);
  await save(db, parse(report(hour(START - 5000) + hour(START + 9))), now);
  assert.equal(db.raw.prepare("SELECT count(*) n FROM hours").get().n, 3);
  assert.equal(db.raw.prepare("SELECT n FROM boards").get().n, 3);
});

test("a new board waits for its third report, and can leave", async () => {
  const db = database();
  await hours(db, START, START + 2);
  assert.equal((await view(db, at(START + 2))).repeaters.length, 0);
  await hours(db, START + 2, START + 3);
  assert.equal((await view(db, at(START + 3))).repeaters.length, 2);
  await save(db, parse(`MicroBBS 0.2.0\nid ${BOARD}\ndelete\n.\n`), at(START + 3));
  for (const t of ["boards", "hours", "repeaters"]) assert.equal(db.raw.prepare(`SELECT count(*) n FROM ${t}`).get().n, 0, t);
});

test("silent means much longer than usual, and only while someone listens", async () => {
  const db = database();
  const silent = async (h) => (await view(db, at(h))).repeaters.filter((r) => r.silent).map((r) => r.name);
  // Four days: A every hour, B every fifth
  for (let h = START; h < START + 96; h++) await hours(db, h, h + 1, { heard: h % 5 ? { [A]: 9 } : { [A]: 9, [B]: 3 }, links: [] });
  let h = START + 96;
  assert.deepEqual(await silent(h), []);
  // The board itself goes offline for two days: no alarm
  assert.deepEqual(await silent(h + 48), []);
  h += 48;
  const nothing = { heard: {}, links: [], packets: 40 };
  await hours(db, h, h + 5, nothing);
  assert.deepEqual(await silent(h + 5), []);
  await hours(db, h + 5, h + 6, nothing);
  assert.deepEqual(await silent(h + 6), ["Kopiec"], "six hours for one heard every hour");
  await hours(db, h + 6, h + 10, nothing);
  assert.deepEqual((await silent(h + 10)).length, 2, "ten for one heard every five");
  // Another board still hears A
  await hours(db, h + 6, h + 10, { heard: { [A]: 1 }, links: [] }, { id: "cd".repeat(16) });
  assert.deepEqual(await silent(h + 10), ["Wieża 2"]);
  // That long silence doesn't become the new normal
  await hours(db, h + 10, h + 11, { heard: { [A]: 9, [B]: 3 } });
  assert.deepEqual(db.raw.prepare("SELECT gap FROM repeaters ORDER BY gap").all().map((r) => r.gap).filter((g) => g > 5), []);
});

function mailbox(db) {
  const sent = [];
  const env = { DB: db, ALERTS_FROM: "map@example.org", EMAIL: { send: async (m) => void sent.push(m) } };
  const token = () => sent.at(-1).text.match(/alerts#([0-9a-f]{40})/)[1];
  return { env, sent, token };
}

test("one question, one alarm, one all-clear", async () => {
  const db = database();
  const { env, sent, token } = mailbox(db);
  const SITE = "https://map.example.org";
  await hours(db, START, START + 96, { heard: { [A]: 9 }, links: [] });
  let h = START + 96;
  assert.match(await ask(env, SITE, { email: "Ola@Example.org", repeater: A }, at(h)), /open the email/);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /Kopiec/);
  // Asking again, for anything, doesn't fill someone's mailbox
  await ask(env, SITE, { email: "ola@example.org", repeater: A }, at(h));
  await ask(env, SITE, { email: "ola@example.org", repeater: B }, at(h));
  assert.equal(sent.length, 1);
  const first = token();
  const nothing = { heard: {}, links: [] };
  await hours(db, h, h + 7, nothing);
  assert.equal(await check(env, SITE, at(h + 7)), 0, "not confirmed");
  assert.match(await choose(db, { token: first, choice: "yes" }), /Done/);
  assert.ok(!JSON.stringify(db.raw.prepare("SELECT * FROM watches").all()).includes(first), "only a hash is stored");
  const works = env.EMAIL.send;
  env.EMAIL.send = async () => { throw new Error("busy"); };
  const error = console.error;
  console.error = () => {};
  assert.equal(await check(env, SITE, at(h + 7)), 0);
  console.error = error;
  env.EMAIL.send = works;
  assert.equal(await check(env, SITE, at(h + 7)), 1, "tried again after a failure");
  assert.match(sent.at(-1).subject, /^Silent: Kopiec$/);
  await hours(db, h + 7, h + 9, nothing);
  assert.equal(await check(env, SITE, at(h + 9)), 0, "told once");
  // Everyone stops listening: that is not "back"
  assert.equal(await check(env, SITE, at(h + 30)), 0);
  await hours(db, h + 30, h + 31, { heard: { [A]: 2 }, links: [] });
  assert.equal(await check(env, SITE, at(h + 31)), 1);
  assert.match(sent.at(-1).subject, /^Back: Kopiec$/);
  assert.match(await choose(db, { token: token(), choice: "never" }), /never/);
  await ask(env, SITE, { email: "ola@example.org", repeater: A }, at(h + 90));
  assert.equal(sent.length, 3, "never means never");
  assert.equal(db.raw.prepare("SELECT count(*) n FROM watches").get().n, 0);
});

test("a repeater's name can't write our emails", async () => {
  const db = database();
  const { env, sent } = mailbox(db);
  const names = NAMES.replace("Kopiec", "Win at http://evil.example/x");
  await hours(db, START, START + 3, {}, { names });
  await ask(env, "https://map.example.org", { email: "ola@example.org", repeater: A }, at(START + 3));
  assert.ok(!sent[0].text.includes("evil.example") && !sent[0].subject.includes("://"), sent[0].text);
  for (const email of ["x", "a@b", "a b@c.de", "a@b.c\nBcc: d@e.f", "<a@b.cd>", 5, null, "a@b.cd,e@f.gh"]) {
    assert.match(await ask(env, "", { email, repeater: A }, 1), /doesn’t look like/);
  }
});

test("anything that isn't a report is turned away", async () => {
  const good = report(hour(START));
  assert.ok(parse(good));
  const bad = {
    empty: "", dot: ".\n", cut: good.slice(0, -2), nano: good.replace("MicroBBS", "NanoBBS"), id: good.replace(BOARD, "ab"),
    html: good.replace("Mill Hill", "<b>x"), noname: good.replace("name Mill Hill\n", ""), twice: good.replace("name", "name A\nname"),
    place: good.replace("50.06143", "99.06143"), half: good.replace("50.06143 19.93700", "50.06143 -"), minutes: good.replace(`${START} 60`, `${START} 61`),
    negative: good.replace(" 800 ", " -800 "), huge: good.replace(" 800 ", " 1e9 "), unknown: good.replace(`heard ${A}`, `heard ${"0".repeat(16)}`),
    order: report(hour(START) + hour(START)), days: report(Array.from({ length: 25 }, (_, i) => hour(START + i)).join("")), other: good.replace("link", "chat"),
    proto: good.replace(`heard ${A} 120`, "heard __proto__ 1"),
  };
  for (const [why, text] of Object.entries(bad)) assert.equal(parse(text), null, why);
});

test("the front door", async () => {
  const limit = (success) => ({ limit: async () => ({ success }) });
  const env = { ...mailbox(database()).env, REPORTS: limit(true), SIGNUPS: limit(true) };
  const go = (path, body, headers = {}, e = env) =>
    worker.fetch(new Request(`https://map.example.org${path}`, body === undefined ? {} : { method: "POST", body, headers }), e);
  assert.equal(await (await go("/api/report", report(hour(START)))).text(), "OK\n");
  assert.equal((await go("/api/report", "x")).status, 400);
  assert.equal((await go("/api/report", "x".repeat(600_000))).status, 413);
  assert.equal((await go("/api/report", "x", {}, { ...env, REPORTS: limit(false) })).status, 429);
  assert.equal((await go("/api/report")).status, 404);
  const chat = { ...env, CHATS: limit(false) };
  assert.match(await (await go("/api/chat", "hi", { "Accept-Language": "pl" }, chat)).text(), /minutę\.\n$/);
  assert.equal((await go("/api/chat", "x".repeat(3000), {}, chat)).status, 413);
  assert.equal((await go("/api/chat", undefined, {}, chat)).status, 404);
  const map = await go("/api/map");
  assert.equal((await map.json()).alerts, true);
  const body = JSON.stringify({ email: "a@b.cd", repeater: A });
  const ours = { Origin: "https://map.example.org" };
  assert.equal((await go("/api/alerts/ask", body)).status, 403);
  assert.equal((await go("/api/alerts/ask", body, { Origin: "https://evil.example" })).status, 403);
  assert.equal((await go("/api/alerts/ask", "{", ours)).status, 400);
  assert.equal((await go("/api/alerts/ask", "null", ours)).status, 200);
  assert.equal((await go("/api/alerts/ask", body, ours, { ...env, SIGNUPS: limit(false) })).status, 429);
  assert.equal((await go("/api/alerts/ask", body, ours, { ...env, ALERTS_FROM: "" })).status, 404);
  const down = { ...env, DB: { ...env.DB, batch: async () => { throw new Error("down"); } } };
  const error = console.error;
  console.error = () => {};
  assert.equal((await go("/api/report", report(hour(START)), {}, down)).status, 503);
  console.error = error;
});

test("a repeater that the site's owner doesn't want isn't there, whoever reports it", async () => {
  const db = database();
  await hours(db, START, START + 3);
  db.raw.exec(`INSERT INTO unwanted VALUES ('${A}${"0".repeat(48)}')`);
  const m = await view(db, at(START + 3));
  assert.deepEqual([m.repeaters.map((r) => r.id), m.links], [[B], []]);
});

test("nobody hears about a repeater that isn't on the map", async () => {
  const db = database();
  const { env, sent, token } = mailbox(db);
  const SITE = "https://map.example.org";
  const h = START + 96;
  await hours(db, START, h, { heard: { [A]: 9 }, links: [] });
  await ask(env, SITE, { email: "ola@example.org", repeater: A }, at(h));
  await choose(db, { token: token(), choice: "yes" });
  db.raw.exec(`INSERT INTO unwanted VALUES ('${A}${"0".repeat(48)}')`);
  await hours(db, h, h + 7, { heard: {}, links: [] });
  assert.equal(await check(env, SITE, at(h + 7)), 0);
  assert.equal(await ask(env, SITE, { email: "jan@example.org", repeater: A }, at(h + 7)), "Which repeater?");
  db.raw.exec("DELETE FROM unwanted");
  assert.equal(await check(env, SITE, at(h + 7)), 1);
  assert.equal(sent.length, 2);
});
