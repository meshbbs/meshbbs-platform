// See it in action: the real board, two phones, and what is on the air.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Disk } from "./board.js";
import { RealClock, Sim, prepare } from "./sim.js";
import { TOUR } from "./tour.js";

const $ = (s, within = document) => within.querySelector(s);
const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// Links from before installing and commands had pages of their own
const MOVED = {
  install: "install", prepare: "install", radio: "install#xiao", dfu: "install#dfu", setup: "install#setup", pi: "install#pi", bluetooth: "install#bluetooth",
  xiao: "install#xiao", update: "install#update", commands: "manual", join: "manual#join", plugins: "manual#plugins", chatbot: "manual#chatbot",
};
const moved = MOVED[location.hash.slice(1)];
if (moved) location.replace(`/${moved}`);

// The strip at the top, once, when somebody can see it
if (!calm.matches) {
  new IntersectionObserver((seen, me) => {
    if (!seen.some((s) => s.isIntersecting)) return;
    me.disconnect();
    $("#strip").classList.add("run");
  }, { threshold: 0.2 }).observe($("#strip"));
}

const stage = $("#stage");
const CHIPS = { bob: ["M", "N", "K", "E Hello everyone!", "H"], alice: ["M", "N", "P", "V kasia", "H"] };
const HINTS = {
  bob: "Bob is a member of the board. M opens his mail, and N shows what’s new.",
  alice: "Alice runs the board. M opens her mail, and E writes.",
};
const STATES = { sending: "Sending", delivered: "Delivered", lost: "Not delivered" };

let compiling;
let sim;
let people;
let ahead = 0; // seconds the tour has jumped
let turn = 0; // whoever holds the latest number may go on

// What is on the air, as a waterfall shows it

const ROWS = ["bob", "board", "alice", "mesh"];
const NAMES = { bob: "Bob", board: "The board", alice: "Alice", mesh: "Repeaters" };
const SECONDS = 20;
const bursts = [];
let drawing = false;

function draw() {
  const canvas = $("#air");
  const scale = devicePixelRatio || 1;
  const [w, h] = [canvas.clientWidth, canvas.clientHeight];
  if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) Object.assign(canvas, { width: w * scale, height: h * scale });
  const c = canvas.getContext("2d");
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, w, h);
  const now = performance.now();
  const left = 84;
  const row = h / ROWS.length;
  const x = (t) => w - ((now - t) / 1000 / SECONDS) * (w - left);
  while (bursts.length && x(bursts[0].at + bursts[0].ms) < left) bursts.shift();
  c.font = "600 15px Text, sans-serif";
  c.textBaseline = "middle";
  ROWS.forEach((name, i) => {
    c.fillStyle = "#c9ced3";
    c.fillText(NAMES[name], 0, row * (i + 0.5));
    if (i) c.fillRect(0, Math.round(row * i), w, 0.5);
  });
  c.save();
  c.beginPath();
  c.rect(left, 0, w - left, h);
  c.clip();
  c.lineWidth = 2;
  for (const b of bursts) {
    const top = row * ROWS.indexOf(b.row) + 6;
    const high = row - 12;
    const from = x(b.at);
    const to = Math.min(w, x(b.at + b.ms));
    c.strokeStyle = b.row === "board" ? "#ffd21f" : "#fff";
    c.save();
    c.beginPath();
    c.rect(from, top, to - from, high);
    c.clip();
    c.beginPath();
    for (let i = 0, at = from; at < to; i++, at += 7) {
      const s = i < 4 ? 0 : b.symbols[i % b.symbols.length];
      c.moveTo(at, top + high * (1 - s));
      c.lineTo(at + 7 * (1 - s), top);
      if (s) {
        c.moveTo(at + 7 * (1 - s), top + high);
        c.lineTo(at + 7, top + high * (1 - s));
      }
    }
    c.stroke();
    c.restore();
  }
  c.restore();
}
function keepDrawing() {
  if (drawing) return;
  drawing = true;
  const next = () => {
    draw();
    if (!bursts.length) return void (drawing = false);
    calm.matches ? setTimeout(next, 1000) : requestAnimationFrame(next);
  };
  next();
}

// The phones

function show(who) {
  stage.dataset.on = who;
  for (const b of stage.querySelectorAll("[data-show]")) b.ariaPressed = b.dataset.show === who;
}

function range(who, on) {
  people[who].inRange = on;
  const phone = $(`.phone[data-who=${who}]`);
  phone.classList.toggle("away", !on);
  $("label input", phone).checked = on;
}

async function start() {
  const compiled = await compiling;
  sim?.cut();
  ahead = 0;
  const unix = () => Math.floor(Date.now() / 1000) + ahead;
  const disk = new Disk();
  people = prepare(compiled, disk, unix());
  const chats = new Map();
  for (const who of ["bob", "alice"]) {
    const person = people[who];
    const phone = $(`.phone[data-who=${who}]`);
    person.messages.length = 0;
    chats.set(person, $(".chat", phone));
    $(".chat", phone).replaceChildren(make("li", { className: "hint", textContent: HINTS[who] }));
    $("form", phone).reset();
    range(who, true);
    const say = (text) => {
      stop();
      step(TOUR.length - 1);
      if (text.trim()) sim.say(person, text.trim());
    };
    $("form", phone).onsubmit = (e) => {
      e.preventDefault();
      const { value } = e.target.text;
      e.target.reset();
      say(value);
    };
    $("input[name]", phone).onfocus = stop;
    $("label input", phone).onchange = (e) => {
      const { checked } = e.target;
      stop();
      range(who, checked);
    };
    $(".chips", phone).replaceChildren(...CHIPS[who].map((c) => make("button", { type: "button", textContent: c, onclick: () => say(c) })));
  }
  const on = {
    message(who, m) {
      const chat = chats.get(who);
      if (!chat) return;
      m.row = make("li", { className: m.mine ? "mine" : "", textContent: m.text.trimEnd() });
      if (m.mine) m.row.append(make("small", { textContent: STATES[m.state] }));
      chat.append(m.row);
      chat.scrollTop = chat.scrollHeight;
    },
    state(who, m) {
      if (m.row) $("small", m.row).textContent = STATES[m.state];
    },
    air(t) {
      const who = t.from?.name ? t.from.name.toLowerCase() : t.from;
      bursts.push({ row: ROWS.includes(who) ? who : "mesh", at: performance.now(), ms: t.ms, symbols: Array.from({ length: 11 }, () => 0.1 + Math.random() * 0.8) });
      keepDrawing();
    },
    power(isOn) {
      $("#power").textContent = isOn ? "Pull the plug" : "Plug it back in";
    },
  };
  sim = new Sim({ module: compiled, disk, clock: new RealClock(), unix, people: Object.values(people), on: (kind, ...a) => on[kind](...a) });
}

// The tour

function step(n) {
  const last = n === TOUR.length - 1;
  $("#count").textContent = last ? "" : `${n + 1} of ${TOUR.length - 1}`;
  $("#step").textContent = TOUR[n].says;
}

function stop() {
  if (!stage.classList.contains("playing")) return;
  turn++;
  stage.classList.remove("playing");
  step(TOUR.length - 1);
  // It may have stopped halfway through something
  for (const who of ["bob", "alice"]) range(who, true);
  if (!sim.board) sim.power();
  for (const f of stage.querySelectorAll("form")) if (!f.contains(document.activeElement)) f.reset();
  $("#play").textContent = "Play it again";
}

const acts = {
  wait: pause,
  later: (_, hours) => void (ahead += hours * 3600),
  range(_, who, on) {
    show(who);
    range(who, on);
    return pause(900);
  },
  async power(_, on) {
    on ? sim.power() : sim.cut();
  },
  async say(mine, who, text) {
    const person = people[who];
    const input = $(`.phone[data-who=${who}] input[name]`);
    show(who);
    for (let i = 1; i <= text.length && !calm.matches; i++) {
      input.value = text.slice(0, i);
      await pause(text.length > 6 ? 28 : 160);
      if (turn !== mine) return;
    }
    await pause(250);
    if (turn !== mine) return;
    input.value = "";
    const before = person.messages.length;
    const answered = () => person.messages.slice(before).find((m) => !m.mine);
    sim.say(person, text);
    for (let i = 0; i < 100 && !answered() && turn === mine; i++) await pause(150);
    await pause(900 + (answered()?.text.length ?? 0) * 22);
  },
};

async function play() {
  const mine = ++turn;
  stage.classList.add("playing");
  $("#play").textContent = "Stop the tour";
  await start();
  for (const [n, { does }] of TOUR.entries()) {
    if (turn !== mine) return;
    step(n);
    await pause(1100);
    for (const [act, ...rest] of does) {
      if (turn !== mine) return;
      await (act === "wait" ? pause(...rest) : acts[act](mine, ...rest));
    }
  }
  if (turn === mine) stop();
}

try {
  compiling = WebAssembly.compileStreaming(fetch("/nanobbs.wasm"));
  await start();
  step(0);
  show("alice");
  range("bob", false);
  draw();
  addEventListener("resize", draw);
  document.fonts?.ready.then(draw);
  $("#play").onclick = () => (stage.classList.contains("playing") ? stop() : play());
  $("#power").onclick = () => {
    const cut = !!sim.board;
    stop();
    step(TOUR.length - 1);
    if (cut !== !sim.board) cut ? sim.cut() : sim.power();
  };
  $("#again").onclick = async () => {
    stop();
    await start();
    step(TOUR.length - 1);
  };
  for (const b of stage.querySelectorAll("[data-show]")) b.onclick = () => show(b.dataset.show);
  setInterval(() => ($("#used").textContent = `${sim.used().toFixed(1)} s`), 500);
  // Repeaters announce themselves now and then, while someone is watching
  setInterval(() => !document.hidden && sim.board && sim.advert(), 17_000);
  if (!calm.matches) {
    new IntersectionObserver((seen, me) => {
      if (!seen.some((s) => s.isIntersecting)) return;
      me.disconnect();
      if (turn === 0) play();
    }, { threshold: 0.45 }).observe(stage);
  }
} catch (e) {
  console.error(e);
  stage.hidden = true;
  $("#broken").hidden = false;
}
