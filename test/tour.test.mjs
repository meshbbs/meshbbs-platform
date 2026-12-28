// The tour of the demo: the real board says what the captions promise.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Disk } from "../public/board.js";
import { Sim, VirtualClock, prepare } from "../public/sim.js";
import { TOUR } from "../public/tour.js";

test("the tour works out", () => {
  const module = new WebAssembly.Module(readFileSync(new URL("../public/nanobbs.wasm", import.meta.url)));
  const disk = new Disk();
  const people = prepare(module, disk, 1_800_000_000);
  const clock = new VirtualClock();
  let ahead = 0;
  let promises = 0;
  const inside = new Set();
  const sim = new Sim({ module, disk, clock, unix: () => 1_800_000_000 + ahead + Math.floor(clock.now() / 1000), people: Object.values(people) });
  for (const { says, does } of TOUR) {
    for (const [act, a, b, promise] of does) {
      if (act === "wait") clock.run(a);
      else if (act === "later") ahead += a * 3600;
      else if (act === "range") people[a].inRange = b;
      else if (act === "power") a ? sim.power() : sim.cut();
      else if (act === "open") {
        assert.ok(sim.board && people[a].inRange, says);
        inside.add(a);
      } else if (act === "say") {
        assert.ok(sim.board && people[a].inRange && inside.has(a), says);
        const before = people[a].messages.length;
        sim.say(people[a], b);
        clock.run(15_000);
        const heard = people[a].messages.slice(before).filter((m) => !m.mine).map((m) => m.text).join("");
        assert.ok(heard, `${b}: no answer`);
        if (promise) assert.match(heard, promise, says);
        if (promise) promises++;
      } else assert.fail(act);
    }
  }
  assert.ok(promises >= 4);
  assert.ok(sim.board && people.bob.inRange && people.alice.inRange, "everything is on when it's the visitor's turn");
});
