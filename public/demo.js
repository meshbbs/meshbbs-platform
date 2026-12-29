// See it in action: the real board, two phones, and what is on the air.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Disk } from "./board.js";
import { RealClock, Sim, prepare } from "./sim.js";
import { SPEED, TOUR, reading } from "./tour.js";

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
const STATES = { sending: "Sending", delivered: "Delivered ✓", lost: "Failed" };
const BOARD = "Hill board";

let compiling;
let sim;
let people;
let ahead = 0; // seconds the tour has jumped
let turn = 0; // whoever holds the latest number may go on

// What is on the air, as a waterfall shows it

const ROWS = ["board", "alice", "bob", "mesh"];
const NAMES = { board: "MeshBBS", alice: "Alice", bob: "Bob", mesh: "Repeaters" };
const COLORS = { board: "#ffd21f", alice: "#e2a9f3", bob: "#74dccb", mesh: "#fff" };
const SECONDS = 12;
const label = (t) => (t.what === "receipt" || t.what === "welcome" ? "✓" : t.from === "board" && t.to ? `to ${t.to.name}` : t.what);
const trouble = (row) => (row === "board" && !sim.board ? "no power" : people[row] && !people[row].inRange ? "out of range" : "");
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
  const now = sim.clock.now();
  const left = 92;
  const row = h / ROWS.length;
  const x = (t) => w - ((now - t) / 1000 / SECONDS) * (w - left);
  while (bursts.length && x(bursts[0].at + bursts[0].ms) < left) bursts.shift();
  c.textBaseline = "middle";
  ROWS.forEach((name, i) => {
    const wrong = trouble(name);
    c.fillStyle = COLORS[name];
    c.font = "700 16px Text, sans-serif";
    c.fillText(NAMES[name], 0, row * (i + 0.5) - (wrong ? 9 : 0));
    c.font = "400 14px Text, sans-serif";
    c.fillStyle = "#fff";
    if (wrong) c.fillText(wrong, 0, row * (i + 0.5) + 10);
    c.fillStyle = "#565c62";
    if (i) c.fillRect(0, Math.round(row * i), w, 1);
  });
  c.save();
  c.beginPath();
  c.rect(left, 0, w - left, h);
  c.clip();
  c.lineWidth = 2;
  const labelled = {};
  for (const b of bursts) {
    const top = row * ROWS.indexOf(b.row) + 21;
    const high = row - 29;
    const wide = Math.max(6, high / 9);
    const from = x(b.at);
    const to = Math.min(w, x(b.at + b.ms));
    c.strokeStyle = c.fillStyle = COLORS[b.row];
    // No room for it next to the one before, on a narrow screen
    if (from > (labelled[b.row] ?? -Infinity)) {
      c.fillText(b.label, from, top - 10);
      labelled[b.row] = from + c.measureText(b.label).width + 4;
    }
    c.save();
    c.beginPath();
    c.rect(from, top, to - from, high);
    c.clip();
    c.beginPath();
    for (let i = 0, at = from; at < to; i++, at += wide) {
      const s = i < 4 ? 0 : b.symbols[i % b.symbols.length];
      c.moveTo(at, top + high * (1 - s));
      c.lineTo(at + wide * (1 - s), top);
      if (s) {
        c.moveTo(at + wide * (1 - s), top + high);
        c.lineTo(at + wide, top + high * (1 - s));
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
  if (sim) draw();
}

// The app: a list of contacts, a room to log in to, and the room itself
const screen = (who, name) => ($(`.phone[data-who=${who}] .app`).dataset.screen = name);
const inside = { bob: false, alice: false };

async function join(who) {
  const mine = sim;
  const button = $(`.phone[data-who=${who}] .login > button`);
  screen(who, "login");
  button.disabled = true;
  button.textContent = "Logging in…";
  const ok = await mine.login(people[who]);
  if (sim !== mine) return false;
  button.disabled = false;
  button.textContent = ok ? "Log in" : "No answer. Try again";
  inside[who] = ok;
  if (ok) screen(who, "talk");
  return ok;
}
const ago = (secs) => (secs < 120 ? "now" : secs < 7200 ? `${Math.round(secs / 60)} min ago` : `${Math.round(secs / 3600)} hours ago`);
function avatar(who) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "avatar");
  svg.setAttribute("aria-hidden", "true");
  svg.append(document.createElementNS(svg.namespaceURI, "use"));
  svg.firstChild.setAttribute("href", `#${who}`);
  return svg;
}
function write(input, text) {
  input.value = text;
  $("small", input.form).textContent = `${text.length}/150`;
}

async function start() {
  const compiled = await compiling;
  sim?.cut();
  bursts.length = 0;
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
    $(".chat", phone).replaceChildren();
    const input = $("input[name]", phone);
    write(input, "");
    range(who, true);
    inside[who] = false;
    screen(who, "list");
    Object.assign($(".login > button", phone), { disabled: false, textContent: "Log in" });
    const mine = (then) => (e) => {
      e?.preventDefault();
      stop();
      then();
    };
    const say = async (text) => {
      if (text.trim() && (inside[who] || (await join(who)))) sim.say(person, text.trim());
    };
    $(".write", phone).onsubmit = mine(() => {
      const { value } = input;
      write(input, "");
      say(value);
    });
    input.onfocus = stop;
    input.oninput = () => write(input, input.value);
    $("button.contact", phone).onclick = mine(() => screen(who, inside[who] ? "talk" : "login"));
    $(".login", phone).onsubmit = mine(() => join(who));
    for (const b of phone.querySelectorAll(".back")) b.onclick = mine(() => screen(who, "list"));
    for (const b of phone.querySelectorAll("[data-say]")) b.onclick = mine(() => say(b.dataset.say));
    $("label input", phone).onchange = (e) => {
      const { checked } = e.target;
      stop();
      range(who, checked);
    };
  }
  const on = {
    message(who, m) {
      const chat = chats.get(who);
      if (!chat) return;
      m.row = make("li", { className: m.mine ? "mine" : "" });
      if (!m.mine) {
        const from = m.from?.name.toLowerCase() ?? "";
        const name = make("b", { textContent: m.from?.name ?? BOARD, className: from });
        if (from in inside) name.prepend(avatar(from));
        m.row.append(name);
      }
      m.row.append(make("span", { textContent: m.text.trimEnd() }));
      if (m.from) m.row.append(make("small", { textContent: ago(unix() - m.at) }));
      if (m.mine) m.row.append(make("small", { textContent: STATES[m.state] }));
      chat.append(m.row);
      chat.scrollTop = chat.scrollHeight;
    },
    state(who, m) {
      if (!m.row) return;
      $("small", m.row).textContent = STATES[m.state];
      m.row.classList.toggle("lost", m.state === "lost");
    },
    air(t) {
      const who = t.from?.name ? t.from.name.toLowerCase() : t.from;
      bursts.push({ label: label(t), row: ROWS.includes(who) ? who : "mesh", at: sim.clock.now(), ms: t.ms, symbols: Array.from({ length: 11 }, () => 0.1 + Math.random() * 0.8) });
      keepDrawing();
    },
    power(isOn) {
      // The radio forgets who was logged in
      if (!isOn) inside.bob = inside.alice = false;
      if (sim) draw();
    },
  };
  sim = new Sim({ module: compiled, disk, clock: new RealClock(), unix, people: Object.values(people), on: (kind, ...a) => on[kind](...a) });
}

// The tour

function step(n) {
  $("#count").textContent = `${n + 1} of ${TOUR.length}`;
  $("#step").textContent = TOUR[n].says;
}

// The visitor takes over, and the caption no longer fits what they see
function stop() {
  $("#count").textContent = $("#step").textContent = "";
  if (stage.classList.contains("playing")) end();
}

function end() {
  turn++;
  sim.clock.speed = 1;
  stage.classList.remove("playing");
  // It may have stopped halfway through something
  for (const who of ["bob", "alice"]) range(who, true);
  if (!sim.board) sim.power();
  for (const input of stage.querySelectorAll("input[name]")) if (input !== document.activeElement) write(input, "");
  $("#play").textContent = "Play it again";
}

const acts = {
  wait: pause,
  later: (_, hours) => void (ahead += hours * 3600),
  range(_, who, on) {
    show(who);
    range(who, on);
    return pause(300);
  },
  async open(mine, who) {
    show(who);
    const app = $(`.phone[data-who=${who}] .app`);
    for (const [name, target, look] of [["list", "button.contact", 450], ["login", ".login > button", 450]]) {
      screen(who, name);
      await pause(look);
      if (turn !== mine) return;
      $(target, app).classList.add("press");
      await pause(150);
      $(target, app).classList.remove("press");
      if (turn !== mine) return;
    }
    await join(who);
  },
  async get(mine, who, from, what) {
    const got = () => people[who].messages.some((m) => !m.mine && (m.from?.name ?? null) === from && what.test(m.text));
    show(who);
    for (let i = 0; i < 300 && !got() && turn === mine; i++) await pause(50);
    await pause(500);
  },
  // The same without looking at their phone
  join: (_, who) => join(who),
  mesh: () => sim.advert(0),
  write: (_, who, text) => void sim.say(people[who], text),
  async power(_, on) {
    on ? sim.power() : sim.cut();
  },
  async say(mine, who, text) {
    const person = people[who];
    const input = $(`.phone[data-who=${who}] input[name]`);
    show(who);
    for (let i = 1; i <= text.length && !calm.matches; i++) {
      write(input, text.slice(0, i));
      await pause(12);
      if (turn !== mine) return;
    }
    await pause(150);
    if (turn !== mine) return;
    write(input, "");
    sim.say(person, text);
    const sent = person.messages.at(-1);
    for (let i = 0; i < 300 && sent.state === "sending" && turn === mine; i++) await pause(50);
    await pause(400);
  },
};

async function play() {
  const mine = ++turn;
  stage.classList.add("playing");
  $("#play").textContent = "Stop the tour";
  await start();
  sim.clock.speed = SPEED;
  for (const [n, { says, does }] of TOUR.entries()) {
    if (turn !== mine) return;
    step(n);
    const read = pause(reading(says));
    await pause(300);
    for (const [act, ...rest] of does) {
      if (turn !== mine) return;
      await (act === "wait" ? pause(...rest) : acts[act](mine, ...rest));
    }
    await read;
  }
  if (turn === mine) end();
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
  for (const b of stage.querySelectorAll("[data-show]")) b.onclick = () => show(b.dataset.show);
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
