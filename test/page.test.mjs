// The page itself: nothing it points at is missing.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const files = new URL("../public/", import.meta.url);
const html = readFileSync(new URL("index.html", files), "utf8");
const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);

test("every link on the page leads somewhere", () => {
  const links = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(links.length > 20);
  for (const l of links) {
    if (l.startsWith("#")) assert.ok(ids.includes(l.slice(1)), l);
    else if (!l.startsWith("https://")) assert.ok(existsSync(new URL(l === "/map" ? "map.html" : l, files)), l);
  }
  assert.equal(new Set(ids).size, ids.length, "an id is used twice");
});

test("pages keep to the site's own security rules", () => {
  for (const page of ["index.html", "map.html", "alerts.html"]) {
    assert.ok(!/ style="|<script>|<style| on[a-z]+="/.test(readFileSync(new URL(page, files), "utf8")), page);
  }
});
