// The animation on the front page shows what the real board would answer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Disk } from "../public/board.js";
import { Sim, VirtualClock, person } from "../public/sim.js";
import { STEPS } from "../public/story.js";

const file = (name) => readFileSync(new URL(`../public/${name}`, import.meta.url));

test("the board really says that", () => {
  const people = { olive: person(1, "Olive", { owner: true }), gus: person(2, "Gus") };
  const clock = new VirtualClock();
  const sim = new Sim({
    module: new WebAssembly.Module(file("nanobbs.wasm")), disk: new Disk(), clock, people: Object.values(people),
    unix: () => 1_800_000_000 + Math.floor(clock.now() / 1000),
  });
  let kept = 0, answers = 0;
  for (const step of STEPS) {
    clock.run(Math.max(0, (step.hour - 8) * 3_600_000 - clock.now()));
    for (const [act, ...rest] of step.does) {
      if (act === "say") {
        const [who, text] = rest;
        people[who].messages.length = 0;
        sim.say(people[who], text);
        clock.run(60_000);
        if (text.startsWith("E ")) kept++;
      } else if (act === "hear") {
        const heard = people[rest[0]].messages.filter((m) => !m.mine).map((m) => m.text.trim()).join("\n");
        assert.equal(heard, rest[1], `at ${step.hour}`);
        answers++;
      } else if (act === "kept") assert.equal(rest[0], kept);
      else if (act === "power") rest[0] ? sim.power() : sim.cut();
    }
  }
  assert.equal(answers, 7);
});

test("every scene is on the page", () => {
  const day = /<ol class="day">([^]*?)<\/ol>/.exec(file("index.html").toString())[1];
  const times = [...day.matchAll(/<time>(\d+):(\d+)<\/time>/g)].map(([, h, m]) => Number(h) + Number(m) / 60);
  assert.deepEqual(times.map((t) => t.toFixed(1)), STEPS.map((s) => (s.hour % 24).toFixed(1)));
});
