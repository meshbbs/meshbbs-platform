// A day and a night of a board, as a small play. What the board says in it is
// what the real program answers: test/story.test.mjs checks.
// SPDX-License-Identifier: AGPL-3.0-or-later

// hour: since midnight of the first day. sun, moon: how far across the sky.
export const STEPS = [
  { hour: 8, sun: 0.18, does: [["screen", "off"], ["wait", 900], ["screen", "on"]] },
  { hour: 8.1, sun: 0.2, does: [["say", "olive", "REGISTER olive"], ["hear", "olive", "Welcome, sysop. H = help"]] },
  {
    hour: 13, sun: 0.47,
    does: [
      ["say", "gus", "REGISTER gus"], ["air", "gus"], ["hear", "gus", "Welcome! An aide must approve you first."],
      ["say", "olive", "V gus"], ["hear", "olive", "Done."],
    ],
  },
  { hour: 21, sun: 0.93, does: [["say", "gus", "E Anyone up for the hill on Sunday?"], ["air", "gus"], ["kept", 1], ["hear", "gus", "Posted #1"], ["wait", 700], ["lamp", "gus", false]] },
  { hour: 27, moon: 0.6, does: [["lamp", "olive", false], ["power", false], ["wait", 2200], ["power", true]] },
  {
    hour: 30, sun: 0.07,
    does: [
      ["lamp", "olive", true], ["say", "olive", "N"], ["hear", "olive", "#1 gus 9h: Anyone up for the hill on Sunday?"],
      ["say", "olive", "E Yes! I'll bring soup."], ["kept", 2], ["hear", "olive", "Posted #2"],
    ],
  },
  { hour: 30.5, sun: 0.1, does: [["lamp", "gus", true], ["say", "gus", "N"], ["air", "gus"], ["hear", "gus", "#2 olive 29m: Yes! I'll bring soup."]] },
];

const PLACES = { olive: [9, 70], hill: [50, 24], gus: [91, 70] };
const SCREENS = { off: "BBS: OFF\n\ntoggle: press Enter", on: "BBS: ON\nMeshBBS 4F2A\nadmin: 482913", dark: "" };

function start(story) {
  const $ = (s) => story.querySelector(s);
  const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
  const scene = $(".scene");
  const steps = [...story.querySelectorAll(".day li")];
  const play = $(".play");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let turn = 0; // whoever holds the latest number may go on
  let at = 0;
  let playing = false;

  const pause = (ms) => new Promise((done) => setTimeout(done, ms));

  // One hop at a time, over the repeater on the hill
  async function travel(way) {
    const rings = make("i", { className: "rings" });
    const dot = make("i", { className: "packet" });
    scene.append(rings, dot);
    for (let i = 0; i + 1 < way.length; i++) {
      const [from, to] = [PLACES[way[i]], PLACES[way[i + 1]]].map(([x, y]) => ({ left: `${x}%`, top: `${y}%` }));
      Object.assign(rings.style, from);
      rings.animate([{ transform: "scale(0.2)", opacity: 1 }, { transform: "scale(1)", opacity: 0 }], 650);
      await dot.animate([from, to], { duration: 650, easing: "ease-in-out", fill: "forwards" }).finished;
    }
    rings.remove();
    dot.remove();
  }

  // fast: only the result matters, because the story moved past it
  const acts = {
    wait: (fast, ms) => fast || pause(ms),
    screen: (fast, what) => void ($(".screen").textContent = SCREENS[what]),
    lamp: (fast, who, on) => void $(`.house.${who}`).classList.toggle("dark", !on),
    power(fast, on) {
      $(".radio").classList.toggle("dead", !on);
      acts.screen(fast, on ? "on" : "dark");
    },
    kept(fast, n) {
      const cards = $(".cards");
      while (cards.children.length > n) cards.lastChild.remove();
      while (cards.children.length < n) cards.append(make("i"));
      $(".count").textContent = n === 0 ? "No messages yet" : n === 1 ? "1 message kept" : `${n} messages kept`;
    },
    async say(fast, who, text) {
      const row = make("li", { className: "mine" });
      $(`.said.${who}`).append(row);
      if (fast || calm.matches) return void (row.textContent = text);
      for (let i = 1; i <= text.length && row.isConnected; i++) {
        row.textContent = text.slice(0, i);
        await pause(text.length > 12 ? 32 : 60);
      }
      await pause(350);
    },
    async hear(fast, who, text) {
      const mine = turn;
      // Olive and the board share a radio. Everybody else has to be reached.
      if (!fast && !calm.matches) await (who === "olive" ? pause(450) : travel(["olive", "hill", who]));
      // Somebody moved the story on while this was on its way
      if (turn !== mine) return;
      $(`.said.${who}`).append(make("li", { textContent: text }));
      if (!fast) await pause(900);
    },
    air: (fast, who) => (fast || calm.matches ? undefined : travel([who, "hill", "olive"])),
  };

  function sky({ sun, moon }) {
    const night = moon !== undefined;
    const was = scene.dataset.sky;
    scene.dataset.sky = night ? "night" : sun > 0.85 || sun < 0.12 ? "dusk" : "day";
    const body = $(night ? ".moon" : ".sun");
    if ((was === "night") !== night) {
      // It rises, and doesn't come back the way it went
      body.classList.add("still");
      body.style.setProperty("--x", -0.1);
      void body.offsetWidth;
      body.classList.remove("still");
      $(night ? ".sun" : ".moon").style.setProperty("--x", 1.12);
    }
    body.style.setProperty("--x", night ? moon : sun);
  }

  function clear() {
    for (const list of story.querySelectorAll(".said")) list.replaceChildren();
    for (const old of scene.querySelectorAll(".packet, .rings")) old.remove();
    for (const who of ["olive", "gus"]) acts.lamp(true, who, true);
    acts.power(true, true);
    acts.screen(true, "off");
    acts.kept(true, 0);
  }

  async function show(n) {
    const mine = ++turn;
    at = n;
    clear();
    for (const s of STEPS.slice(0, n)) for (const [act, ...rest] of s.does) acts[act](true, ...rest);
    steps.forEach((li, i) => {
      li.classList.toggle("now", i === n);
      li.firstElementChild.ariaCurrent = i === n ? "step" : null;
    });
    sky(STEPS[n]);
    for (const [act, ...rest] of STEPS[n].does) {
      await acts[act](false, ...rest);
      if (turn !== mine) return;
    }
    if (!playing) return;
    await pause(2600);
    if (turn !== mine || !playing) return;
    if (n + 1 < STEPS.length) return show(n + 1);
    run(false);
  }

  function run(on) {
    playing = on;
    play.textContent = on ? "Pause" : at === STEPS.length - 1 ? "Play again" : "Play";
  }

  play.onclick = () => {
    if (playing) return run(false);
    const next = at === STEPS.length - 1 ? 0 : at;
    run(true);
    show(next);
  };
  steps.forEach((li, i) => (li.firstElementChild.onclick = () => (show(i), run(false))));

  story.classList.add("live");
  run(false);
  if (calm.matches) return void show(0);
  clear();
  sky(STEPS[0]);
  steps[0].classList.add("now");
  // It starts when somebody can see it, and once is enough
  new IntersectionObserver((seen, me) => {
    if (!seen.some((s) => s.isIntersecting)) return;
    me.disconnect();
    if (turn > 0) return;
    run(true);
    show(0);
  }, { threshold: 0.6 }).observe(scene);
}

if (typeof document !== "undefined") start(document.querySelector("#story"));
