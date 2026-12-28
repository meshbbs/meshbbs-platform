// The tour of the demo: the real board says what the captions promise.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Disk } from "../public/board.js";
import { Sim, VirtualClock, prepare } from "../public/sim.js";
import { TOUR, reading } from "../public/tour.js";

test("the tour works out", async () => {
  const module = new WebAssembly.Module(readFileSync(new URL("../public/nanobbs.wasm", import.meta.url)));
  const disk = new Disk();
  const people = prepare(module, disk, 1_800_000_000);
  const clock = new VirtualClock();
  let ahead = 0;
  let promises = 0;
  const inside = new Set();
  const sim = new Sim({ module, disk, clock, unix: () => 1_800_000_000 + ahead + Math.floor(clock.now() / 1000), people: Object.values(people) });
  for (const { says, does } of TOUR) {
    const before = { alice: people.alice.messages.length, bob: people.bob.messages.length };
    for (const [act, a, b, what] of does) {
      if (act === "wait") clock.run(a);
      else if (act === "mesh") sim.advert(0);
      else if (act === "later") ahead += a * 3600;
      else if (act === "range") people[a].inRange = b;
      else if (act === "power") a ? sim.power() : (sim.cut(), inside.clear());
      else if (act === "open" || act === "join") {
        assert.ok(sim.board && people[a].inRange, says);
        const ok = sim.login(people[a]);
        clock.run(15_000);
        assert.ok(await ok, says);
        inside.add(a);
      } else if (act === "get") {
        clock.run(15_000);
        const got = people[a].messages.slice(before[a]).some((m) => !m.mine && (m.from?.name ?? null) === b && what.test(m.text));
        assert.ok(got, `${says}: ${JSON.stringify(people[a].messages.slice(before[a]).map((m) => m.text))}`);
        promises++;
      } else if (act === "say" || act === "write") {
        assert.ok(sim.board && people[a].inRange && inside.has(a), says);
        sim.say(people[a], b);
        const sent = people[a].messages.at(-1);
        clock.run(15_000);
        assert.equal(sent.state, "delivered", b);
      } else assert.fail(act);
    }
  }
  assert.ok(promises >= 4);
  assert.ok(TOUR.slice(0, -1).reduce((sum, t) => sum + reading(t.says), 0) < 24_000, "half a minute at most, and radio takes time too");
  assert.ok(sim.board && people.bob.inRange && people.alice.inRange, "everything is on when it's the visitor's turn");
});
