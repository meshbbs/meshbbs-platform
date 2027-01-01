// An invented repeater with a month of hours, to try the page: node tools/demo-hours.mjs http://127.0.0.1:8787
// With 30 public after it, it's on the map too.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { generateKeyPairSync, sign } from "node:crypto";
import { EPOCH } from "../server/hours.js";

const site = process.argv[2] ?? "http://127.0.0.1:8787";
const days = Number(process.argv[3] ?? 30);
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const key = publicKey.export({ type: "spki", format: "der" }).subarray(-32);

async function post(what, body, token) {
  const r = await fetch(`${site}/api/hours/${what}`, { method: "POST", body: JSON.stringify(body), headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!r.ok) throw new Error(`${what}: ${r.status} ${await r.text()}`);
  return await r.json();
}

const { code } = await post("code", { key: key.toString("hex") });
const signature = sign(null, Buffer.concat([Buffer.from("MeshBBS owner 1\0"), key, Buffer.from(code, "hex")]), privateKey).toString("hex");
const { page, token } = await post("join", { key: key.toString("hex"), name: "Water tower (example)", code, signature });

const now = Math.floor(Date.now() / 3600_000) - EPOCH;
const dice = (n) => Math.random() * n;
let charge = 3950;
const records = [];
for (let hour = Math.max(0, now - days * 24); hour < now; hour++) {
  const time = hour % 24;
  const sun = Math.max(0, Math.sin(((time - 7) / 9) * Math.PI)) * (Math.sin(Math.floor(hour / 24) * 1.7) * 0.4 + 0.6);
  charge = Math.min(4180, Math.max(3600, charge - 6 + sun * 40));
  const busy = 0.3 + Math.max(0, Math.sin(((time - 6) / 17) * Math.PI));
  // Once it was off for most of a day
  if (hour > now - 200 && hour < now - 184) continue;
  const b = Buffer.alloc(38);
  const cold = -4 + 6 * Math.sin((hour / 24 / 9) * Math.PI) + sun * 14;
  b.writeUInt16LE(hour, 0);
  b[2] = hour === now - 184 ? 22 : 60;
  b[3] = hour === now - 184 ? 1 : 0;
  b.writeUInt16LE(Math.round(charge - 15 - dice(10)), 4);
  b.writeUInt16LE(Math.round(charge + dice(10)), 6);
  b.writeInt8(Math.round(cold - 1), 8);
  b.writeInt8(Math.round(cold + 2), 9);
  b[10] = Math.round(104 + dice(4));
  const packets = Math.round(busy * (260 + dice(120)));
  [packets * 0.42, packets * 0.95, packets, packets * 0.06, packets * 0.7, packets * 0.05, dice(9), packets * 0.5].forEach((n, i) => b.writeUInt16LE(Math.round(n), 11 + 2 * i));
  [b[27], b[28], b[29]] = [4 + Math.round(dice(3)), 12, Math.round(18 + 9 * busy)];
  [busy * 8, busy * (14 + dice(20)), busy * (5 + dice(9)), busy * 2].forEach((n, i) => b.writeUInt16LE(Math.round(n), 30 + 2 * i));
  records.push(b);
}
for (let at = 0; at < records.length; at += 700) await post("add", { size: 38, records: Buffer.concat(records.slice(at, at + 700)).toString("base64") }, token);
if (process.argv[4] === "public") await post("listing", { page, listed: true, lat: 50.0266, lon: 19.9838 }, token);
console.log(`${records.length} hours: ${site}/hours?r=${page}`);
