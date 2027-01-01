// The pages themselves: nothing they point at is missing, and what they claim about
// MeshCore is what its formulas say.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { airtime } from "../public/sim.js";

const files = new URL("../public/", import.meta.url);
const read = (name) => readFileSync(new URL(name, files), "utf8");
const pages = readdirSync(files).filter((f) => f.endsWith(".html"));
const ids = Object.fromEntries(pages.map((p) => [p, [...read(p).matchAll(/ id="([^"]+)"/g)].map((m) => m[1])]));

test("every link leads somewhere", () => {
  let links = 0;
  for (const page of pages) {
    assert.equal(new Set(ids[page]).size, ids[page].length, `an id is used twice in ${page}`);
    for (const [, l] of read(page).matchAll(/(?:href|src)="([^"]+)"/g)) {
      links++;
      if (l.startsWith("https://")) continue;
      const [path, id] = l.split("#");
      const file = path === "" ? page : path === "/" ? "index.html" : existsSync(new URL(`.${path}.html`, files)) ? `${path.slice(1)}.html` : path.slice(1);
      assert.ok(path === "" || path.startsWith("/"), `${l} in ${page} depends on where it is`);
      assert.ok(existsSync(new URL(file, files)), `${l} in ${page}`);
      if (id) assert.ok(ids[file].includes(id), `${l} in ${page}`);
    }
  }
  assert.ok(links > 100);
});

test("links to the old front page still arrive", () => {
  const moved = [.../const MOVED = \{([^]*?)\};/.exec(read("demo.js"))[1].matchAll(/(\w+): "(\w+)(?:#(\w+))?"/g)];
  assert.ok(moved.length >= 13);
  for (const [, from, page, id] of moved) {
    assert.ok(!ids["index.html"].includes(from), from);
    if (id) assert.ok(ids[`${page}.html`].includes(id), from);
  }
  for (const old of ["install", "radio", "dfu", "setup", "pi", "bluetooth", "update", "commands", "join", "plugins", "chatbot", "radios", "sizes", "micro", "nano", "mini"]) assert.ok(moved.some((m) => m[1] === old), old);
  for (const here of ["try", "versions", "why", "promise", "help"]) assert.ok(ids["index.html"].includes(here), here);
});

test("pages keep to the site's own security rules", () => {
  for (const page of pages) assert.ok(!/ style="|<script>|<style| on[a-z]+="/.test(read(page)), page);
});

test("every button on the front page shows something, and one of them is on", () => {
  const groups = read("index.html").split(" data-picks>").slice(1).map((g) => g.split("\n</section>")[0]);
  assert.equal(groups.length, 2);
  for (const g of groups) {
    const buttons = [...g.matchAll(/data-pick="(\w+)" aria-pressed="(\w+)"/g)];
    const parts = [...g.matchAll(/data-for="(\w+)"( hidden)?/g)];
    assert.deepEqual(buttons.map((b) => b[1]), parts.map((p) => p[1]));
    assert.deepEqual(buttons.map((b) => b[2] === "true"), parts.map((p) => !p[2]));
    assert.equal(parts.filter((p) => !p[2]).length, 1);
  }
});

test("photos don't say where they were taken", () => {
  for (const f of readdirSync(new URL("photo/", files))) {
    assert.ok(f.endsWith(".webp"), f);
    const photo = readFileSync(new URL(`photo/${f}`, files));
    for (let at = 12; at < photo.length; at += 8 + photo.readUInt32LE(at + 4) + (photo.readUInt32LE(at + 4) % 2)) assert.ok(!["EXIF", "XMP "].includes(photo.toString("latin1", at, at + 4)), f);
  }
});

test("MeshCore waits as long as we say", () => {
  // examples/companion_radio/MyMesh.cpp: calcFloodTimeoutMillisFor and
  // calcDirectTimeoutMillisFor, here with one repeater in between
  const packet = (letters) => airtime(6 + Math.ceil((5 + letters) / 16) * 16);
  const direct = (letters) => (500 + (6 * packet(letters) + 250) * 2) / 1000;
  const flood = (letters) => (500 + 16 * packet(letters)) / 1000;
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const html = read("numbers.html");
  for (const n of [10, 60, 160]) {
    const [, wait, end] = new RegExp(`<th scope="row">${n} letters[^<]*</th><td>([^<]*)</td><td>([^<]*)<`).exec(html);
    assert.equal(end, clock(4 * direct(n) + 4 * flood(n)), `${n} letters`);
    const [low, high = low] = wait.match(/\d+/g).map(Number);
    assert.ok(Math.abs(direct(n) - low) <= 0.6 && Math.abs(flood(n) - high) <= 0.6, `${n} letters: ${direct(n)} to ${flood(n)}`);
  }
  // The strip, with the message that is in it
  const message = /<div class="wait"[^>]*>.*?<p>([^<]*)</.exec(html)[1];
  const drawn = [.../<ol class="tries"[^]*?<\/ol>/.exec(html)[0].matchAll(/<time>([\d:]+)</g)].map((m) => m[1]);
  const at = [0];
  for (let i = 0; i < 8; i++) at.push(at[i] + (i < 4 ? direct(message.length) : flood(message.length)));
  assert.equal(drawn.length, 9);
  drawn.forEach((d, i) => assert.ok(Math.abs(Number(d.split(":")[0]) * 60 + Number(d.split(":")[1]) - at[i]) < 1, `${d} is ${at[i]}`));
});

test("no stranger's name on the map is read as HTML", () => {
  // Leaflet does that with every string
  const map = read("map.js");
  const tips = [...map.matchAll(/\.bind(?:Tooltip|Popup)\((.{6})/g)].map((m) => m[1]);
  assert.deepEqual(tips, ["label(", "label("]);
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(map + read("hours.js") + read("alerts.js")));
});
