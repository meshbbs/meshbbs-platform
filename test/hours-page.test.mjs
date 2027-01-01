// What the page draws from the hours.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHARTS, digits, parts, points as grouped, step, ticks, twice, written } from "../public/hours.js";

const hour = (n, more = {}) => ({ hour: n * 3600, minutes: 60, restarts: 0, battery: [4000, 4100], chip: [-3, 12], noise: -105, air: [36, 720], received: [300, 7], sent: [200, 10], errors: 0, duplicates: 0, neighbours: 4, repeaters: 11, clients: 23, adverts: 5, channel: 6, private: 2, posts: 0, ...more });
const points = (hours, chart, width, zone = () => 0) => grouped(hours, chart, width, zone);
const chart = (id) => CHARTS.find((c) => c.id === id);

test("one point for each hour, and what isn't known isn't there", () => {
  const all = [hour(480), hour(481, { battery: [null, null] }), hour(482)];
  assert.deepEqual(points(all, chart("battery"), 1), [{ at: 480 * 3600, until: 481 * 3600, low: 4, high: 4.1, value: 4.05 }, { at: 482 * 3600, until: 483 * 3600, low: 4, high: 4.1, value: 4.05 }]);
  assert.deepEqual(points(all, chart("sending"), 1).map((p) => p.value), [1, 1, 1]);
  assert.equal(parts(points(all, chart("battery"), 1), 1).length, 2);
  assert.equal(parts(points(all, chart("sending"), 1), 1).length, 1);
});

test("half an hour counts as half an hour", () => {
  const all = [hour(480, { minutes: 30, air: [18, 0], channel: 3, private: 0 }), hour(481, { minutes: 0, air: [0, 0] })];
  assert.deepEqual(points(all, chart("sending"), 1).map((p) => p.value), [1]);
  assert.deepEqual(points(all, chart("messages"), 1).map((p) => p.value), [6]);
  assert.deepEqual(points(all, chart("messages"), 6).map((p) => p.value), [6]);
});

test("an hour is an hour, also in India and when the clocks change", () => {
  const change = Date.UTC(2026, 9, 25, 1) / 1000;
  const night = [-2, -1, 0, 1].map((n) => hour(change / 3600 + n));
  for (const zone of [(at) => (at < change ? 7200 : 3600), () => 5.5 * 3600]) {
    const all = points(night, chart("clients"), 1, zone);
    assert.deepEqual(all.map((p) => p.at), night.map((h) => h.hour));
    assert.equal(parts(all, 1).length, 1);
  }
});

test("several hours together: people are never added up", () => {
  const all = [0, 1, 2, 3, 4, 5].map((n) => hour(480 + n, { clients: 10 + n, battery: [4000 - n * 10, 4100], channel: n, private: 0 }));
  assert.deepEqual(points(all, chart("clients"), 6).map((p) => p.value), [15]);
  const [b] = points(all, chart("battery"), 6);
  assert.deepEqual([b.low, b.high], [3.95, 4.1]);
  assert.deepEqual(points(all, chart("messages"), 6).map((p) => p.value), [2.5]);
  assert.deepEqual([2, 7, 30, 366].map(step), [1, 1, 6, 24]);
});

test("no half repeaters", () => {
  for (const high of [0, 1, 2, 3, 7, 8, 30, 199]) {
    const all = ticks(0, high, true, true);
    assert.ok(all.every(Number.isInteger) && all.length <= 6 && all.at(-1) >= high, `${high}: ${all}`);
  }
});

test("round numbers at the side, and everything fits between them", () => {
  for (const [low, high, zero] of [[3.9, 4.12], [-3, 12], [0, 0, true], [0, 0.4, true], [0, 1234, true], [-106, -106], [4.05, 4.05], [0, 100, true]]) {
    const all = ticks(low, high, zero);
    assert.ok(all.length >= 3 && all.length <= 6, `${low} ${high}: ${all}`);
    assert.ok(all[0] <= low && all.at(-1) >= high, `${low} ${high}: ${all}`);
    if (zero) assert.equal(all[0], 0);
  }
});

test("a day is a day where somebody looks at it", () => {
  // July 14, 09:00 in Los Angeles is 16:00 in Greenwich, and its day began at 07:00 there
  const summer = Date.UTC(2026, 6, 14, 16) / 3600_000;
  assert.deepEqual(points([hour(summer)], chart("clients"), 24, () => -7 * 3600).map((p) => p.at), [Date.UTC(2026, 6, 14, 7) / 1000]);
  // Warsaw in October: the night with an hour more is one day, without a gap to the next
  const change = Date.UTC(2026, 9, 25, 1) / 1000;
  const warsaw = (at) => (at < change ? 7200 : 3600);
  const all = points(Array.from({ length: 72 }, (_, n) => hour(Date.UTC(2026, 9, 23, 22) / 3600_000 + n)), chart("clients"), 24, warsaw);
  assert.deepEqual(all.map((p) => new Date(p.at * 1000).toISOString().slice(0, 13)), ["2026-10-23T22", "2026-10-24T22", "2026-10-25T23"]);
  assert.equal(parts(all, 24).length, 1);
});

test("numbers at the side that can be told apart", () => {
  for (const [all, n] of [[[4, 4.002, 4.004], 3], [[0, 0.25, 0.5], 2], [[0, 5, 10], 0], [[3.4, 3.6], 1]]) assert.equal(digits(all), n);
});

test("a little isn't nothing", () => {
  assert.deepEqual([written(0, 1), written(0.0417, 1), written(0.3, 0), written(0.6, 0), written(-3, 0), written(1234.5, 1)], ["0.0", "under 0.1", "under 1", "1", "-3", "1,234.5"]);
});

test("a part of a day ends when the next one begins", () => {
  // Warsaw has a night with an hour less and one with an hour more, and Santiago a day without midnight
  for (const [day, change, before, after, hours] of [
    [Date.UTC(2026, 2, 28, 23), Date.UTC(2026, 2, 29, 1), 1, 2, [5, 6, 6, 6]],
    [Date.UTC(2026, 9, 24, 22), Date.UTC(2026, 9, 25, 1), 2, 1, [7, 6, 6, 6]],
    [Date.UTC(2026, 8, 5, 22), Date.UTC(2026, 8, 6, 4), -4, -3, [6, 5, 6, 6]],
    // Havana has midnight twice
    [Date.UTC(2026, 9, 31, 22), Date.UTC(2026, 10, 1, 5), -4, -5, [6, 7, 6, 6]],
  ]) {
    const zone = (at) => 3600 * (at * 1000 < change ? before : after);
    const all = points(Array.from({ length: hours.reduce((a, b) => a + b) }, (_, n) => hour(day / 3600_000 + n)), chart("clients"), 6, zone);
    assert.deepEqual(all.map((p) => (p.until - p.at) / 3600), hours);
    for (let i = 1; i < all.length; i++) assert.equal(all[i].at, all[i - 1].until);
  }
});

test("the same hour twice", { skip: process.env.TZ !== "Europe/Warsaw" && "only with TZ=Europe/Warsaw" }, () => {
  const night = Date.parse("2026-10-25T00:00:00+02:00") / 1000;
  assert.deepEqual([0, 1, 2, 3, 4].map((h) => twice(night + h * 3600)), [false, false, true, true, false]);
});
