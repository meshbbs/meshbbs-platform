// Fills a local copy with an invented mesh: node tools/demo.mjs http://127.0.0.1:8787
const url = process.argv[2] ?? "http://127.0.0.1:8787";
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) throw new Error("only for a local copy");
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const places = [
  ["Water tower", 50.0412, 19.9721], ["Castle hill", 50.0547, 19.8936], ["North ridge", 50.1387, 19.9264], ["Old mill", 50.0129, 20.0563],
  ["Salt mine", 49.9834, 20.0541], ["Observatory", 50.0543, 19.8265], ["Steelworks", 50.0801, 20.0902], ["Quarry", 50.0327, 19.9023],
  ["Forest lodge", 50.0881, 19.7834], ["South pass", 49.8793, 19.9102], ["Church spire", 50.0617, 19.9391], ["Ferry", 50.0288, 20.1689],
  ["Reservoir", 49.9102, 20.0731], ["Airfield", 50.0777, 19.7848], ["Cellar", null, null],
].map(([name, lat, lon], i) => ({ id: ((i * 17 + 0x21) % 256).toString(16).padStart(2, "0") + "f0e1d2c3b4a596", name, lat, lon, busy: random() ** 2 + 0.05 }));
const near = (a, b) => a.lat && b.lat && Math.hypot(a.lat - b.lat, (a.lon - b.lon) * 0.64) < 0.09;
const links = places.flatMap((a) => places.filter((b) => a !== b && near(a, b)).map((b) => [a, b, a.busy * b.busy * (0.5 + random())]));
const now = Math.floor(Date.now() / 3600_000);
for (const [n, name] of ["Mill Hill", "Station Road", "Lake House"].entries()) {
  const ears = 0.6 + random() * 0.4;
  let text = `MicroBBS 0.2.0\nid ${String(n + 1).repeat(32)}\nname ${name}\narea ${n < 2 ? "Kraków" : "Myślenice"}, Poland\n`;
  for (const p of places) text += `repeater ${p.id} ${p.lat ? `${p.lat.toFixed(5)} ${p.lon.toFixed(5)}` : "- -"} ${p.name}\n`;
  const head = text;
  for (let h = now - 24; h < now; h++) {
    const day = 0.35 + 0.65 * Math.max(0, Math.sin((((h + 1) % 24) - 6) / 24 * 2 * Math.PI)) + random() * 0.15;
    const packets = Math.round(900 * day * ears);
    const hops = [0.1, 0.24, 0.31, 0.22, 0.13].map((s) => Math.round(packets * 0.3 * s));
    text += `hour ${h} ${n === 2 && h % 24 === 5 ? 0 : 60} ${packets} ${hops.reduce((a, b) => a + b)} ${hops.join("/")} ${-118 + n} ${(day * 4).toFixed(1)}\n`;
    for (const p of places) if (p.name !== "South pass" || h < now - 20) text += `heard ${p.id} ${Math.round(p.busy * 260 * day * ears)}\n`;
    for (const [a, b, s] of links) if ((a.name !== "South pass" && b.name !== "South pass") || h < now - 20) { const c = Math.round(s * 200 * day * ears); if (c) text += `link ${a.id} ${b.id} ${c}\n`; }
  }
  for (const body of [text + ".\n", head + ".\n", head + ".\n"]) {
    const r = await fetch(url + "/api/report", { method: "POST", body });
    console.log(name, r.status, (await r.text()).trim(), body.length, "bytes");
  }
}
