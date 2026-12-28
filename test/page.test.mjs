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
  for (const old of ["install", "radio", "dfu", "setup", "pi", "bluetooth", "update", "commands", "join", "plugins", "chatbot"]) assert.ok(moved.some((m) => m[1] === old), old);
  assert.ok(ids["index.html"].includes("try") && ids["index.html"].includes("sizes"));
});

test("pages keep to the site's own security rules", () => {
  for (const page of pages) assert.ok(!/ style="|<script>|<style| on[a-z]+="/.test(read(page)), page);
});

test("MeshCore waits as long as we say", () => {
  // examples/companion_radio/MyMesh.cpp: calcFloodTimeoutMillisFor and
  // calcDirectTimeoutMillisFor, here with one repeater in between
  const packet = (letters) => airtime(6 + Math.ceil((5 + letters) / 16) * 16);
  const direct = (letters) => (500 + (6 * packet(letters) + 250) * 2) / 1000;
  const flood = (letters) => (500 + 16 * packet(letters)) / 1000;
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const html = read("index.html");
  for (const n of [10, 60, 160]) {
    const [, wait, end] = new RegExp(`<th scope="row">${n} letters[^<]*</th><td>([^<]*)</td><td>([^<]*)<`).exec(html);
    assert.equal(end, clock(4 * direct(n) + 4 * flood(n)), `${n} letters`);
    const [low, high = low] = wait.match(/\d+/g).map(Number);
    assert.ok(Math.abs(direct(n) - low) <= 0.6 && Math.abs(flood(n) - high) <= 0.6, `${n} letters: ${direct(n)} to ${flood(n)}`);
  }
  // The drawing at the top, with the message that is in it
  const message = /<div class="wait"[^>]*>.*?<p>([^<]*)</.exec(html)[1];
  const drawn = [.../<ol class="tries"[^]*?<\/ol>/.exec(html)[0].matchAll(/<time>([\d:]+)</g)].map((m) => m[1]);
  const at = [0];
  for (let i = 0; i < 8; i++) at.push(at[i] + (i < 4 ? direct(message.length) : flood(message.length)));
  assert.equal(drawn.length, 9);
  drawn.forEach((d, i) => assert.ok(Math.abs(Number(d.split(":")[0]) * 60 + Number(d.split(":")[1]) - at[i]) < 1, `${d} is ${at[i]}`));
});
