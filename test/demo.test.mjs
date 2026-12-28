// The demo without a browser: the real board, hours in a second.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Disk } from "../public/board.js";
import { Sim, VirtualClock, airtime, prepare } from "../public/sim.js";

const wasm = readFileSync(new URL("../public/nanobbs.wasm", import.meta.url));
const module = new WebAssembly.Module(wasm);

function world() {
  const disk = new Disk();
  const people = prepare(module, disk, 1_800_000_000);
  for (const p of Object.values(people)) p.messages.length = 0;
  const clock = new VirtualClock();
  const seen = [];
  const sim = new Sim({
    module,
    disk,
    clock,
    unix: () => 1_800_000_000 + Math.floor(clock.now() / 1000),
    people: Object.values(people),
    on: (kind, t) => kind === "air" && seen.push(t),
  });
  const ask = (who, text) => {
    const before = people[who].messages.length;
    sim.say(people[who], text);
    clock.run(20_000);
    return people[who].messages.slice(before).filter((m) => !m.mine).map((m) => m.text).join("");
  };
  /** Opens the room. Returns what comes, as "who: what". */
  const open = async (who) => {
    const before = people[who].messages.length;
    const inside = sim.login(people[who]);
    clock.run(40_000);
    assert.equal(await inside, !!sim.board && people[who].inRange);
    return people[who].messages.slice(before).map((m) => `${m.from?.name ?? "Board"}: ${m.text}`);
  };
  return { sim, clock, people, ask, open, seen, disk };
}

test("the program can't crash and needs nothing but a disk", () => {
  assert.deepEqual(WebAssembly.Module.imports(module).map((i) => i.name).sort(), ["bbs_disk_read", "bbs_disk_write"]);
});

test("visitors get what they missed, and can answer", async () => {
  const w = world();
  assert.deepEqual(await w.open("bob"), ["Kuba: The water tower repeater is back!"]);
  assert.ok(Math.abs(w.people.bob.messages.at(-1).at - (1_800_000_000 - 202 * 60)) < 300, "with the time it was written");
  assert.deepEqual(await w.open("alice"), ["Kuba: The water tower repeater is back!"]);
  assert.equal(w.ask("bob", "Finally!"), "");
  assert.deepEqual([w.people.alice.messages.at(-1).text, w.people.alice.messages.at(-1).from], ["Finally!", w.people.bob]);
  assert.equal(w.ask("bob", "M alice I will"), "Kept for alice.");
  assert.match(w.people.alice.messages.at(-1).text, /^Private: I will\nTo answer: M bob/);
  assert.match(w.ask("bob", "R"), /alice \dh: Welcome!.*\n.*kuba \dh: The water tower.*\n.*Finally!/s);
  assert.equal(w.ask("alice", "P"), "Waiting: kasia");
  assert.equal(w.ask("alice", "V kasia"), "Done.");
  assert.match(w.ask("bob", "K"), /3 Repeaters/);
});

test("nothing is lost when the power goes, and time does not go backwards", async () => {
  const w = world();
  await w.open("bob");
  w.ask("bob", "before the storm");
  w.sim.cut();
  assert.deepEqual(await w.open("alice"), []);
  assert.equal(w.ask("alice", "N"), "");
  assert.equal(w.people.alice.messages.at(-1).state, "lost", "nobody confirms a message to a radio without power");
  w.clock.run(60_000);
  w.sim.power();
  w.clock.run(20_000);
  assert.equal(w.ask("alice", "N"), "");
  assert.equal(w.people.alice.messages.at(-1).state, "lost", "the radio forgot that she was logged in");
  assert.ok((await w.open("alice")).includes("Bob: before the storm"));
  assert.equal(w.ask("alice", "N"), "Nothing new.");
  assert.equal(w.people.alice.messages.findLast((m) => m.mine).state, "delivered");
});

test("a message only counts as read once it arrives", async () => {
  const w = world();
  w.sim.login(w.people.bob);
  w.clock.run(1_500);
  w.people.bob.inRange = false;
  w.clock.run(120_000);
  assert.equal(w.people.bob.messages.length, 0);
  assert.ok(w.seen.filter((t) => t.from === "board" && t.what === "message").length <= 4, "and then it gives up");
  w.people.bob.inRange = true;
  assert.deepEqual(await w.open("bob"), ["Kuba: The water tower repeater is back!"]);
});

test("the network report shows repeaters", async () => {
  const w = world();
  await w.open("bob");
  for (let i = 0; i < 9; i++) {
    w.sim.advert(i % 3);
    w.clock.run(5_000);
  }
  assert.match(w.ask("bob", "MESH"), /RX 15, adverts 9\nHops 0:3 1:3 2:3 3:0 4\+:0\nHubs A3 66% 2F 33%/);
});

test("silent unless spoken to", () => {
  const w = world();
  w.clock.run(3_600_000);
  assert.equal(w.seen.length, 0);
});

test("airtime is realistic", () => {
  assert.ok(airtime(170) > 1200 && airtime(170) < 1800, String(airtime(170)));
});
